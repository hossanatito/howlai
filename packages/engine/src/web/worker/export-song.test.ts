import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TONE_HZ } from "../../core/tone/voice-tone";
import { createWavHeader, WAV_HEADER_BYTES } from "../../core/wav";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { studyVoice } from "../../core/voice/study";
import { drain } from "../../testing/drain";
import { loudnessOf } from "../../testing/loudness-of";
import { decodePcm24 } from "../../testing/pcm24";
import { loudest, noise } from "../../testing/signals";
import { sing } from "../../testing/singer";
import { arraySource } from "../../testing/sources";
import { encodedAudio, installStandInAac } from "../../testing/stand-in-aac";
import { installStandInMp3Worker } from "../../testing/stand-in-mp3-worker";
import { use } from "../../testing/test-modules";
import type { ExportFormat, ExportMode, RenderSession } from "../protocol";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { exportSong } from "./export-song";
import { VoiceLibrary } from "./voice-library";

/** Values a 24-bit file can hold exactly. */
const pcm24 = (frames: number, scale = 0.5) =>
  Float32Array.from({ length: frames }, (_, i) =>
    Math.fround(Math.round(Math.sin(i * 0.05) * scale * 2 ** 23) / 2 ** 23),
  );

const pcm24Noise = (frames: number, scale: number, seed: number) =>
  noise(frames, scale, seed).map((value) => Math.round(value * 2 ** 23) / 2 ** 23);

const tone = pcm24(50_001);
const mix = {
  vocalOffsetFrames: 0,
  beatGainDb: 0,
  beatMuted: false,
  duckDb: 0,
  vocalTrimDb: 0,
  vocalTone: null,
};

interface Changes extends Partial<RenderSession> {
  mode?: ExportMode;
  format?: ExportFormat;
}

interface SetUp {
  vocal?: Float32Array;
  beat?: Float32Array;
  exportCapacity?: number;
}

async function setUp({ vocal = tone, beat, exportCapacity }: SetUp = {}) {
  const store = new MemoryAudioStore();
  const add = (id: "vocal" | "beat", samples: Float32Array) =>
    writeAsset(store, id, id, (writer) => {
      writer.write([samples], samples.length, 48_000);
      return Promise.resolve();
    });
  const session: RenderSession = {
    vocal: await add("vocal", vocal),
    beat: beat ? await add("beat", beat) : null,
    mix,
    modules: [],
  };
  const exports = new MemoryAudioStore(exportCapacity);
  const context = { signal: new AbortController().signal, onProgress: vi.fn() };
  const pool = new AssetPool(store);
  const voices = new VoiceLibrary(pool, new MemoryAudioStore());
  return { deps: { pool, voices, exports }, voices, session, exports, context };
}

function markAsRecent(store: MemoryAudioStore, recentId: string) {
  store.list = () => {
    const modifiedAt = (id: string) => (id === recentId ? Date.now() - 1_000 : 0);
    return Promise.resolve(
      [...store.files.keys()].map((id) => ({ id, modifiedAt: modifiedAt(id) })),
    );
  };
}

beforeEach(() => {
  installStandInMp3Worker();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("exportSong", () => {
  it("writes a mono WAV that matches the vocal sample for sample", async () => {
    const { deps, session, exports, context } = await setUp();
    const id = await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    const bytes = exports.files.get(id) ?? new Uint8Array();
    const header = createWavHeader({ sampleRate: 48_000, channels: 1, frames: tone.length });
    expect(bytes.slice(0, WAV_HEADER_BYTES)).toEqual(header);
    expect(bytes).toHaveLength(WAV_HEADER_BYTES + tone.length * 3 + 1);
    expect(decodePcm24(bytes.subarray(WAV_HEADER_BYTES), 1)).toEqual([tone]);
  });

  describe("loudness", () => {
    const quiet = pcm24Noise(96_000, 0.02, 1);
    const loud = pcm24Noise(96_000, 0.9, 2);
    const switchedOff = use("pitch", {}, true);

    async function exportOf(
      sources: SetUp,
      { mode = "mix", format = "wav", ...changes }: Changes = {},
    ) {
      const { deps, session, exports, context } = await setUp(sources);
      const id = await exportSong(
        deps,
        { session: { ...session, ...changes }, mode, format },
        context,
      );
      if (format === "m4a") return encodedAudio();
      const bytes = exports.files.get(id) ?? new Uint8Array();
      const channels = new DataView(bytes.buffer).getUint16(22, true);
      return decodePcm24(bytes.subarray(WAV_HEADER_BYTES), channels);
    }

    it("is left alone when the original comes out by itself", async () => {
      expect(await exportOf({ vocal: quiet })).toEqual([quiet]);
      expect(await exportOf({ vocal: quiet, beat: loud }, { mode: "vocal" })).toEqual([quiet]);
    });

    it("is evened out in the original as well, if the file is not the exact copy", async () => {
      installStandInAac();
      const [audio] = await exportOf({ vocal: quiet }, { format: "m4a" });
      expect(Math.abs(loudnessOf([audio.slice(0, quiet.length)]) + 16)).toBeLessThan(0.3);
    });

    it.each([0, 2.4])(
      "is evened out in a sound with all of its effects off, with a trim of %s dB",
      async (vocalTrimDb) => {
        const changes = { modules: [switchedOff], mix: { ...mix, vocalTrimDb } };
        const [soft] = await exportOf({ vocal: quiet }, changes);
        expect(Math.abs(loudnessOf([soft]) - vocalTrimDb + 16)).toBeLessThan(0.3);
        const [shouted] = await exportOf({ vocal: loud }, changes);
        expect(loudest(shouted)).toBeLessThan(10 ** (-1 / 20));
      },
    );

    it("is evened out once the original has another tone", async () => {
      const vocalTone = { db: TONE_HZ.map((_, band) => (band < 10 ? 3 : -3)), gainDb: 0 };
      const [soft] = await exportOf({ vocal: quiet }, { mix: { ...mix, vocalTone } });
      expect(loudnessOf([soft])).toBeGreaterThan(-20);
    });

    it("does not change when the last effect that was off is removed", async () => {
      const trimmed = { mix: { ...mix, vocalTrimDb: 2.4 } };
      const off = await exportOf({ vocal: quiet }, { ...trimmed, modules: [switchedOff] });
      expect(await exportOf({ vocal: quiet }, { ...trimmed, modules: [] })).toEqual(off);
    });

    it.each([
      ["a mix", { beat: loud }, {}, -13.9],
      ["a mix with the beat muted", { beat: loud }, { mix: { ...mix, beatMuted: true } }, -16],
      ["a vocal with an effect", {}, { modules: [use("pitch")] }, -16],
      [
        "that vocal without its beat",
        { beat: loud },
        { modules: [use("pitch")], mode: "vocal" },
        -16,
      ],
    ] as const)("is evened out in %s", async (_, sources, changes, expected) => {
      const audio = await exportOf({ vocal: quiet, ...sources }, changes);
      const spoken = audio.map((channel) => channel.slice(0, quiet.length));
      expect(Math.abs(loudnessOf(spoken) - expected)).toBeLessThan(0.3);
    });

    it("goes down for the beat while there is a voice", async () => {
      const beatAlone = async (duckDb: number) => {
        const changes = { mix: { ...mix, duckDb } };
        const [left] = await exportOf({ vocal: quiet, beat: loud }, changes);
        const [voice] = await exportOf(
          { vocal: quiet, beat: loud },
          { mix: { ...mix, beatMuted: true } },
        );
        return loudnessOf([left.map((value, i) => value - voice[i])]);
      };
      expect((await beatAlone(6)) - (await beatAlone(0))).toBeCloseTo(-6, 0);
    });

    it("never goes over the ceiling", async () => {
      const louder = { mix: { ...mix, beatGainDb: 6 }, modules: [] };
      const { deps, session, exports, context } = await setUp({ vocal: loud, beat: loud });
      const tooQuiet = {
        ...session,
        ...louder,
        vocal: session.vocal && { ...session.vocal, loudness: -30 },
      };
      const id = await exportSong(deps, { session: tooQuiet, mode: "mix", format: "wav" }, context);
      const bytes = (exports.files.get(id) ?? new Uint8Array()).subarray(WAV_HEADER_BYTES);
      const peak = loudest(decodePcm24(bytes, 2)[0]);
      expect(peak).toBeGreaterThan(0.6);
      expect(peak).toBeLessThan(10 ** (-1 / 20));
    });
  });

  it("reports progress up to the end", async () => {
    const { deps, session, context } = await setUp();
    await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    const fractions = context.onProgress.mock.calls.map(([fraction]) => fraction as number);
    expect(fractions.length).toBeGreaterThan(2);
    expect(fractions.at(-1)).toBe(1);
  });

  describe("with a voice effect", () => {
    const flat = sing(new Float32Array(400).fill(440 * 2 ** ((60.4 - 69) / 12)));
    const hardTune = [use("pitch", { speedMs: 0 })];

    it("tunes an export that starts before the study is done", async () => {
      const { deps, session, exports, context } = await setUp({ vocal: flat });
      const tuned = { ...session, modules: hardTune };
      const id = await exportSong(deps, { session: tuned, mode: "mix", format: "wav" }, context);
      const bytes = (exports.files.get(id) ?? new Uint8Array()).subarray(WAV_HEADER_BYTES);
      const [audio] = decodePcm24(bytes, 1);
      const { pitch } = drain(studyVoice(arraySource(audio)));
      expect(pitch[200]).toBeCloseTo(261.63, 0);

      const fractions = context.onProgress.mock.calls.map(([fraction]) => fraction as number);
      expect(fractions).toEqual(fractions.toSorted((a, b) => a - b));
      expect(fractions.at(-1)).toBe(1);
    });

    it("can be cancelled while it waits for the study, which goes on", async () => {
      const { deps, voices, session, exports, context } = await setUp({ vocal: flat });
      if (!session.vocal) throw new Error("There is no vocal");
      const control = new AbortController();
      const isStudied = vi.fn();
      const study = voices.prepare(session.vocal, () => {
        control.abort();
      });
      void study.then(isStudied);
      const tuned = { ...session, modules: hardTune };
      const attempt = exportSong(
        deps,
        { session: tuned, mode: "mix", format: "wav" },
        { ...context, signal: control.signal },
      );
      await expect(attempt).rejects.toMatchObject({ code: "cancelled" });
      expect(isStudied).not.toHaveBeenCalled();
      expect(exports.files.size).toBe(0);
      expect((await study).pitch.length).toBeGreaterThan(0);
    });
  });

  it("removes old exports, but not one the browser may still be downloading", async () => {
    const { deps, session, exports, context } = await setUp();
    const old = await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    const recent = await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    exports.files.set(old, new Uint8Array(1));
    markAsRecent(exports, recent);
    const id = await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    expect([...exports.files.keys()]).toEqual([recent, id]);
  });

  it("removes even a recent export when space is short", async () => {
    const { deps, session, exports, context } = await setUp({ exportCapacity: 200_000 });
    const recent = await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    markAsRecent(exports, recent);
    const id = await exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    expect([...exports.files.keys()]).toEqual([id]);
  });

  it.each(["wav", "mp3"] as const)("removes an unfinished %s when cancelled", async (format) => {
    const { deps, session, exports } = await setUp();
    const controller = new AbortController();
    const context = {
      signal: controller.signal,
      onProgress: () => {
        controller.abort();
      },
    };
    const attempt = exportSong(deps, { session, mode: "mix", format }, context);
    await expect(attempt).rejects.toMatchObject({ code: "cancelled" });
    expect(exports.files.size).toBe(0);
  });

  it("leaves nothing behind when cancelled before the MP3 maker has arrived", async () => {
    installStandInMp3Worker("never arrives");
    const { deps, session, exports, context } = await setUp();
    const control = new AbortController();
    const options = { ...context, signal: control.signal };
    const attempt = exportSong(deps, { session, mode: "mix", format: "mp3" }, options);
    await vi.waitFor(() => {
      expect(exports.files.size).toBe(1);
    });
    control.abort();
    await expect(attempt).rejects.toMatchObject({ code: "cancelled" });
    expect(exports.files.size).toBe(0);
  });

  it.each(["wav", "mp3"] as const)("removes a %s when space runs out halfway", async (format) => {
    const { deps, session, exports, context } = await setUp({
      vocal: pcm24(200_000),
      exportCapacity: 100_000,
    });
    exports.freeBytes = () => Promise.resolve(Infinity);
    const attempt = exportSong(deps, { session, mode: "mix", format }, context);
    await expect(attempt).rejects.toMatchObject({ code: "storage-full" });
    expect(context.onProgress).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(exports.files.size).toBe(0);
  });

  it("refuses to start without enough space", async () => {
    const { deps, session, exports, context } = await setUp({ exportCapacity: 100_000 });
    const attempt = exportSong(deps, { session, mode: "mix", format: "wav" }, context);
    await expect(attempt).rejects.toMatchObject({ code: "storage-full" });
    expect(exports.files.size).toBe(0);
  });
});
