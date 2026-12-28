import { describe, expect, it, vi } from "vitest";
import { createWavHeader, WAV_HEADER_BYTES } from "../../core/wav";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { studyVoice } from "../../core/voice/study";
import { drain } from "../../testing/drain";
import { decodePcm24 } from "../../testing/pcm24";
import { sing } from "../../testing/singer";
import { arraySource } from "../../testing/sources";
import { use } from "../../testing/test-modules";
import type { RenderSession } from "../protocol";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { exportWav } from "./export-wav";
import { VoiceLibrary } from "./voice-library";

/** Values a 24-bit file can hold exactly. */
const pcm24 = (frames: number, scale = 0.5) =>
  Float32Array.from({ length: frames }, (_, i) =>
    Math.fround(Math.round(Math.sin(i * 0.05) * scale * 2 ** 23) / 2 ** 23),
  );

const tone = pcm24(50_001);
const mix = { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false };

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

describe("exportWav", () => {
  it("writes a mono WAV that matches the vocal sample for sample", async () => {
    const { deps, session, exports, context } = await setUp();
    const { id, clipped } = await exportWav(deps, { session, mode: "mix" }, context);
    const bytes = exports.files.get(id) ?? new Uint8Array();
    const header = createWavHeader({ sampleRate: 48_000, channels: 1, frames: tone.length });
    expect(bytes.slice(0, WAV_HEADER_BYTES)).toEqual(header);
    expect(bytes).toHaveLength(WAV_HEADER_BYTES + tone.length * 3 + 1);
    expect(decodePcm24(bytes.subarray(WAV_HEADER_BYTES), 1)).toEqual([tone]);
    expect(clipped).toBe(false);
  });

  it("says when the mix is too loud", async () => {
    const { deps, session, exports, context } = await setUp({ beat: pcm24(50_001, 0.9) });
    const result = await exportWav(deps, { session, mode: "mix" }, context);
    expect(result.clipped).toBe(true);
    const audio = (exports.files.get(result.id) ?? new Uint8Array()).subarray(WAV_HEADER_BYTES);
    expect(Math.max(...decodePcm24(audio, 2)[0])).toBeCloseTo(1, 5);
  });

  it("reports progress up to the end", async () => {
    const { deps, session, context } = await setUp();
    await exportWav(deps, { session, mode: "mix" }, context);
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
      const { id } = await exportWav(deps, { session: tuned, mode: "mix" }, context);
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
      const attempt = exportWav(
        deps,
        { session: tuned, mode: "mix" },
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
    const old = await exportWav(deps, { session, mode: "mix" }, context);
    const recent = await exportWav(deps, { session, mode: "mix" }, context);
    exports.files.set(old.id, new Uint8Array(1));
    markAsRecent(exports, recent.id);
    const { id } = await exportWav(deps, { session, mode: "mix" }, context);
    expect([...exports.files.keys()]).toEqual([recent.id, id]);
  });

  it("removes even a recent export when space is short", async () => {
    const { deps, session, exports, context } = await setUp({ exportCapacity: 200_000 });
    const recent = await exportWav(deps, { session, mode: "mix" }, context);
    markAsRecent(exports, recent.id);
    const { id } = await exportWav(deps, { session, mode: "mix" }, context);
    expect([...exports.files.keys()]).toEqual([id]);
  });

  it("removes the unfinished file when cancelled", async () => {
    const { deps, session, exports } = await setUp();
    const controller = new AbortController();
    const context = {
      signal: controller.signal,
      onProgress: () => {
        controller.abort();
      },
    };
    const attempt = exportWav(deps, { session, mode: "mix" }, context);
    await expect(attempt).rejects.toMatchObject({ code: "cancelled" });
    expect(exports.files.size).toBe(0);
  });

  it("refuses to start without enough space", async () => {
    const { deps, session, exports, context } = await setUp({ exportCapacity: 100_000 });
    const attempt = exportWav(deps, { session, mode: "mix" }, context);
    await expect(attempt).rejects.toMatchObject({ code: "storage-full" });
    expect(exports.files.size).toBe(0);
  });
});
