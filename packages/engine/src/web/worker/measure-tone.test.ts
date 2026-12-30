import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioBlock } from "../../core/audio";
import { WAV_HEADER_BYTES } from "../../core/wav";
import { measureTone, type VoiceTone } from "../../core/tone/voice-tone";
import { studyVoice } from "../../core/voice/study";
import { drain } from "../../testing/drain";
import { madeBeat } from "../../testing/made-beat";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { decodePcm24 } from "../../testing/pcm24";
import { sing } from "../../testing/singer";
import { arraySource } from "../../testing/sources";
import { use } from "../../testing/test-modules";
import type { RenderSession, TrackKind } from "../protocol";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { exportSong } from "./export-song";
import { hearVoice, measureSound } from "./measure-tone";
import { VoiceLibrary } from "./voice-library";

/** Eight seconds of phrases, with a rest after each. */
const pitch = Float32Array.from({ length: 1_600 }, (_, hop) =>
  hop % 400 < 320 ? 200 * 2 ** (Math.sin(hop / 50) / 6) : 0,
);
const voice = sing(pitch, { breath: 0.002 }).map((value) => value / 4);
const beat = madeBeat("pop", 8, { key: { root: 9, scale: "minor" }, tempo: 100 });

async function setUp() {
  const store = new MemoryAudioStore();
  const openFile = store.open.bind(store);
  let openFiles = 0;
  store.open = async (name) => {
    const file = await openFile(name);
    openFiles++;
    return { ...file, close: () => openFiles-- };
  };
  const add = (id: TrackKind, audio: AudioBlock) =>
    writeAsset(store, id, id, (writer) => {
      writer.write(audio, audio[0].length, 48_000);
      return Promise.resolve();
    });
  const vocal = await add("vocal", [voice]);
  const session: RenderSession = {
    vocal,
    beat: await add("beat", beat),
    mix: {
      vocalOffsetFrames: 12_345,
      beatGainDb: 0,
      beatMuted: false,
      duckDb: 3,
      vocalTrimDb: 2,
      vocalTone: { db: Array.from({ length: 21 }, (_, band) => band - 10), gainDb: 1 },
    },
    modules: [
      use("compressor", { thresholdDb: -30, ratio: 4 }),
      use("eq", { highShelfHz: 3_000, highShelfDb: 9 }),
      use("reverb", { mix: 30 }),
    ],
  };
  const pool = new AssetPool(store);
  const deps = { pool, voices: new VoiceLibrary(pool, new MemoryAudioStore()) };
  const progress: number[] = [];
  const control = new AbortController();
  const context = {
    signal: control.signal,
    onProgress: (value: number) => {
      progress.push(value);
    },
  };
  return { deps, vocal, session, context, control, progress, openFiles: () => openFiles };
}

function expectSameTone(tone: VoiceTone | null, expected: VoiceTone | null, within: number) {
  if (!tone || !expected) throw new Error("Expected singing");
  // How loud the two are does not matter.
  const apart = tone.db.map((db, band) => db - expected.db[band]);
  const sung = apart.filter((_, band) => expected.evidence[band] > 0);
  expect(Math.max(...sung) - Math.min(...sung)).toBeLessThan(within);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the tone of a sound", () => {
  it("is that of the voice in an export without a curve", async () => {
    const { deps, session, context, progress, openFiles } = await setUp();
    const tone = await measureSound(deps, session, context);

    const exports = new MemoryAudioStore();
    const plain = { ...session, beat: null, mix: { ...session.mix, vocalTone: null } };
    const params = { session: plain, mode: "vocal", format: "wav" } as const;
    const id = await exportSong({ ...deps, exports }, params, context);
    const bytes = exports.files.get(id) ?? new Uint8Array();
    const channels = new DataView(bytes.buffer).getUint16(22, true);
    const exported = decodePcm24(bytes.subarray(WAV_HEADER_BYTES), channels);
    const study = drain(studyVoice(arraySource(voice)));
    expectSameTone(tone, drain(measureTone(arraySource(...exported), study)), 0.2);
    expect(progress.length).toBeGreaterThan(20);
    expect(openFiles()).toBe(0);
  });

  it("studies a vocal once, even if its effects do not need that", async () => {
    const { deps, session, context } = await setUp();
    const prepare = vi.spyOn(deps.voices, "prepare");
    const open = vi.spyOn(deps.pool, "open");
    await measureSound(deps, session, context);
    await measureSound(deps, { ...session, modules: [use("pitch")] }, context);
    const results = await Promise.all(prepare.mock.results.map(({ value }) => value as unknown));
    expect(new Set(results).size).toBe(1);
    // Once to study it, and once for each sound.
    expect(open).toHaveBeenCalledTimes(3);
  });

  it("is null without a vocal", async () => {
    const { deps, session, context } = await setUp();
    expect(await measureSound(deps, { ...session, vocal: null }, context)).toBeNull();
  });

  it("can be called off between two steps", async () => {
    const { deps, session, control, openFiles } = await setUp();
    await deps.voices.prepare(session.vocal ?? { id: "", channels: 1, frames: 0 });
    let steps = 0;
    const attempt = measureSound(deps, session, {
      signal: control.signal,
      onProgress: (fraction) => {
        if (fraction > 0.6) {
          steps++;
          control.abort();
        }
      },
    });
    await expect(attempt).rejects.toMatchObject({ name: "AbortError" });
    expect(steps).toBe(1);
    expect(openFiles()).toBe(0);
  });
});

describe("another voice", () => {
  it("is heard as it is", async () => {
    const { deps, vocal, context, openFiles } = await setUp();
    const { tone, isWholeSong } = await hearVoice(deps, vocal, context);
    const source = arraySource(voice);
    expect(tone).toEqual(drain(measureTone(source, drain(studyVoice(source)))));
    expect(isWholeSong).toBe(false);
    expect(openFiles()).toBe(0);
  });

  it("is told from a song", async () => {
    const { deps, session, context } = await setUp();
    if (!session.beat) throw new Error("Expected a beat");
    expect((await hearVoice(deps, session.beat, context)).isWholeSong).toBe(true);
  });
});
