import { beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITER_LATENCY_FRAMES } from "../../core/level/limiter";
import { createResampler } from "../../core/resampler";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { loudest, noise } from "../../testing/signals";
import { use } from "../../testing/test-modules";
import { InstantPort } from "../../testing/worklet-harness";
import type { PlayerChunk } from "../player-protocol";
import type { AudioAsset, RenderSession, StartPreviewParams } from "../protocol";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { PreviewHost } from "./preview-stream";
import { VoiceLibrary } from "./voice-library";

/** Quiet enough for the limiter to leave it alone. */
const vocal = noise(48_000, 0.3);
const mix = {
  vocalOffsetFrames: 0,
  beatGainDb: 0,
  beatMuted: false,
  duckDb: 0,
  vocalTrimDb: 0,
  vocalTone: null,
};

let host: PreviewHost;
let voices: VoiceLibrary;
let session: RenderSession;
let asset: AudioAsset;
let port: InstantPort;

beforeEach(async () => {
  const store = new MemoryAudioStore();
  asset = await writeAsset(store, "vocal", "vocal", (writer) => {
    writer.write([vocal], vocal.length, 48_000);
    return Promise.resolve();
  });
  const pool = new AssetPool(store);
  voices = new VoiceLibrary(pool, new MemoryAudioStore());
  host = new PreviewHost({ pool, voices });
  // At its standard loudness, so it comes out as it went in.
  session = { vocal: { ...asset, loudness: -16 }, beat: null, mix, modules: [] };
  port = new InstantPort();
});

const start = (options: Partial<StartPreviewParams> = {}) =>
  host.start({
    session,
    mode: "mix",
    fromFrame: 0,
    toFrame: null,
    hearsOriginal: false,
    sampleRate: 48_000,
    leadSeconds: 0.1,
    port: port as unknown as MessagePort,
    ...options,
  });

const chunks = (from = port) => from.sent as PlayerChunk[];
const received = (from = port) =>
  Float32Array.from(chunks(from).flatMap(({ channels }) => [...channels[0]]));

/** Plays to the end, always reporting everything received so far as played. */
function playThrough() {
  while (!chunks().at(-1)?.last) port.deliver({ type: "played", position: received().length });
}

describe("PreviewHost", () => {
  it("has the lead ready when it resolves, and not much more", async () => {
    await start();
    expect(received().length).toBeGreaterThanOrEqual(4_800);
    expect(received().length).toBeLessThan(4_800 + 2_048);
  });

  it("renders further only as audio is played", async () => {
    await start();
    const before = received().length;
    port.deliver({ type: "played", position: 0 });
    expect(received()).toHaveLength(before);
    port.deliver({ type: "played", position: 3_000 });
    expect(received().length).toBeGreaterThanOrEqual(7_800);
    expect(received().length).toBeLessThan(7_800 + 2_048);
  });

  it("delivers the whole song once, in order, and marks the end", async () => {
    await start();
    playThrough();
    expect(received()).toEqual(vocal);
    expect(chunks().filter(({ last }) => last)).toHaveLength(1);
    let position = 0;
    for (const chunk of chunks()) {
      expect(chunk.position).toBe(position);
      position += chunk.channels[0].length;
    }
  });

  it("plays the vocal at its standard loudness", async () => {
    await start({ session: { ...session, vocal: { ...asset, loudness: -10 } } });
    expect(received()[1_000]).toBeCloseTo(vocal[1_000] * 10 ** (-6 / 20), 6);
  });

  it("starts anywhere in the song", async () => {
    await start({ fromFrame: 40_000 });
    playThrough();
    expect(received()).toEqual(vocal.slice(40_000));
  });

  it.each([10_000, 11_000, 47_999])(
    "ends at frame %d when asked to, without a click",
    async (to) => {
      await start({ fromFrame: 1_000, toFrame: to });
      playThrough();
      expect(received()).toHaveLength(to - 1_000);
      const fadeStart = to - 960;
      expect(received().slice(0, -960)).toEqual(vocal.slice(1_000, fadeStart));
      const fade = received().slice(-960);
      fade.forEach((value, i) => {
        expect(value).toBeCloseTo((vocal[fadeStart + i] * (959 - i)) / 960, 6);
      });
      expect(chunks().filter(({ last }) => last)).toHaveLength(1);
    },
  );

  it.each([48_000, 90_000])("plays to the end of the song if that comes before %d", async (to) => {
    await start({ fromFrame: 1_000, toFrame: to });
    playThrough();
    expect(received()).toEqual(vocal.slice(1_000));
  });

  it("ends straight away when started past the end", async () => {
    await start({ fromFrame: 60_000 });
    expect(chunks()).toMatchObject([{ last: true }]);
  });

  it("converts to the rate the device plays at", async () => {
    await start({ sampleRate: 44_100 });
    playThrough();
    const resampler = createResampler({ fromRate: 48_000, toRate: 44_100, channels: 1 });
    const parts = [resampler.process([vocal], vocal.length), resampler.flush()];
    expect(received()).toEqual(Float32Array.from(parts.flatMap(([channel]) => [...channel])));
  });

  it("applies level changes to what has not been rendered yet", async () => {
    session = { ...session, vocal: null, beat: { ...asset, loudness: -18 } };
    await start({ mode: "beat" });
    const before = received().length;
    expect(
      host.update({ mix: { ...mix, beatMuted: true }, modules: [], hearsOriginal: false }),
    ).toBe(true);
    playThrough();
    expect(received().slice(0, before)).toEqual(vocal.slice(0, before));
    expect(
      received()
        .slice(before + LIMITER_LATENCY_FRAMES + 480)
        .every((value) => value === 0),
    ).toBe(true);
  });

  it("starts with the original when asked to, and goes back to the effects", async () => {
    const quieter = { ...mix, vocalTrimDb: -6 };
    session = { ...session, mix: quieter };
    await start({ hearsOriginal: true });
    const before = received().length;
    expect(host.update({ mix: quieter, modules: [], hearsOriginal: false })).toBe(true);
    playThrough();
    expect(received().slice(0, 4_800)).toEqual(vocal.slice(0, 4_800));
    const after = before + LIMITER_LATENCY_FRAMES + 480;
    const loudnessOf = (signal: Float32Array) => loudest(signal.subarray(after));
    expect(loudnessOf(received()) / loudnessOf(vocal)).toBeCloseTo(0.5, 2);
  });

  it("goes on as it was when a change asks for a restart", async () => {
    await start();
    const louder = { ...mix, vocalTrimDb: 6 };
    expect(host.update({ mix: louder, modules: [use("saturation")], hearsOriginal: false })).toBe(
      false,
    );
    playThrough();
    expect(received()).toEqual(vocal);
  });

  it("knows the voice even while a voice effect is off, so it can be switched on", async () => {
    const prepare = vi.spyOn(voices, "prepare");
    session = { ...session, modules: [use("pitch", {}, true)] };
    await start();
    expect(prepare).toHaveBeenCalledOnce();
  });

  it.each([
    ["no voice effect is used", { mode: "mix", modules: [] }],
    ["only the beat plays", { mode: "beat", modules: [use("pitch")] }],
  ] as const)("does not wait for a study when %s", async (_, { mode, modules }) => {
    const prepare = vi.spyOn(voices, "prepare");
    await start({ mode, session: { ...session, beat: asset, modules } });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("says when nothing is playing to update", () => {
    expect(host.update({ mix, modules: [], hearsOriginal: false })).toBe(false);
  });

  it("gives up on a start that a newer one overtook", async () => {
    const newer = new InstantPort();
    const first = start();
    const second = start({ port: newer as unknown as MessagePort });
    await expect(first).rejects.toMatchObject({ code: "cancelled" });
    await second;
    expect(chunks()).toHaveLength(0);
    expect(received(newer).length).toBeGreaterThan(0);
  });

  it("goes on with a preview until the player has the next one and lets go", async () => {
    await start();
    const next = new InstantPort();
    await start({ port: next as unknown as MessagePort });
    port.deliver({ type: "played", position: 3_000 });
    expect(received().length).toBeGreaterThanOrEqual(7_800);
    port.deliver({ type: "stop" });
    expect(port.closed).toBe(true);
    expect(received(next).length).toBeGreaterThan(0);
    expect(host.update({ mix, modules: [], hearsOriginal: false })).toBe(true);
  });

  it("stocks up on the old preview before it gets the next one ready", async () => {
    await start();
    const next = start({ port: new InstantPort() as unknown as MessagePort });
    // Half a second, however long the next one takes from here.
    expect(received().length).toBeGreaterThanOrEqual(24_000);
    expect(received().length).toBeLessThan(24_000 + 2_048);
    await next;
    port.deliver({ type: "played", position: 10_000 });
    expect(received().length).toBeGreaterThanOrEqual(34_000);
  });

  it("does not apply a change to the old preview while the next one is on its way", async () => {
    await start();
    const next = start({ port: new InstantPort() as unknown as MessagePort });
    expect(host.update({ mix, modules: [], hearsOriginal: false })).toBe(false);
    await next;
  });

  it("keeps the one that is heard while others come and go", async () => {
    await start();
    for (let i = 0; i < 10; i++) {
      const next = new InstantPort();
      await start({ port: next as unknown as MessagePort });
      next.deliver({ type: "stop" });
    }
    expect(port.closed).toBe(false);
  });

  it("closes a preview that the player forgot about", async () => {
    await start();
    for (let i = 0; i < 3; i++) await start({ port: new InstantPort() as unknown as MessagePort });
    expect(port.closed).toBe(true);
  });

  it("stops rendering once the player stops", async () => {
    await start();
    const before = received().length;
    port.deliver({ type: "stop" });
    port.deliver({ type: "played", position: 10_000 });
    expect(received()).toHaveLength(before);
    expect(port.closed).toBe(true);
    expect(host.update({ mix, modules: [], hearsOriginal: false })).toBe(false);
  });
});
