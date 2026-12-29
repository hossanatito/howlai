import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_TAKE_FRAMES } from "../../core/constants";
import { LoudnessMeter } from "../../core/level/loudness";
import { createResampler } from "../../core/resampler";
import { loudnessOf } from "../../testing/loudness-of";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { writeAsset } from "./asset-writer";

const left = noise(5_000, 0.5, 1);
const right = noise(5_000, 0.5, 2);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("writeAsset", () => {
  it("averages a stereo vocal to mono", async () => {
    const store = new MemoryAudioStore();
    const asset = await writeAsset(store, "a", "vocal", (writer) => {
      writer.write([left, right], 5_000, 48_000);
      return Promise.resolve();
    });
    const expected = left.map((value, i) => (value + right[i]) / 2);
    expect(store.samples("a", 1)).toEqual([expected]);
    expect(asset).toMatchObject({ id: "a", channels: 1, frames: 5_000 });
    expect(asset.peaks).toHaveLength(5);
  });

  it("keeps a mono vocal exactly as it is", async () => {
    const store = new MemoryAudioStore();
    await writeAsset(store, "a", "vocal", (writer) => {
      writer.write([left], 5_000, 48_000);
      return Promise.resolve();
    });
    expect(store.samples("a", 1)).toEqual([left]);
  });

  it("puts silence in place of broken samples", async () => {
    const store = new MemoryAudioStore();
    const damaged = left.slice();
    damaged.set([NaN, Infinity, -Infinity], 700);
    const asset = await writeAsset(store, "a", "vocal", (writer) => {
      writer.write([damaged], 5_000, 48_000);
      return Promise.resolve();
    });
    const repaired = left.slice().fill(0, 700, 703);
    expect(store.samples("a", 1)).toEqual([repaired]);
    expect(asset.peaks.every(Number.isFinite)).toBe(true);
  });

  it("spreads a mono beat over both sides, and uses the front pair of a surround one", async () => {
    const store = new MemoryAudioStore();
    await writeAsset(store, "mono", "beat", (writer) => {
      writer.write([left], 5_000, 48_000);
      return Promise.resolve();
    });
    await writeAsset(store, "surround", "beat", (writer) => {
      writer.write([left, right, left, left, left, left], 5_000, 48_000);
      return Promise.resolve();
    });
    expect(store.samples("mono", 2)).toEqual([left, left]);
    expect(store.samples("surround", 2)).toEqual([left, right]);
  });

  it("converts other sample rates to 48 kHz", async () => {
    const store = new MemoryAudioStore();
    const asset = await writeAsset(store, "a", "vocal", (writer) => {
      for (let i = 0; i < 5_000; i += 500) writer.write([left.subarray(i, i + 500)], 500, 44_100);
      return Promise.resolve();
    });
    const resampler = createResampler({ fromRate: 44_100, toRate: 48_000, channels: 1 });
    const expected = [resampler.process([left], 5_000), resampler.flush()].flatMap(([c]) => [...c]);
    expect(store.samples("a", 1)).toEqual([Float32Array.from(expected)]);
    expect(asset.frames).toBe(expected.length);
  });

  it.each([
    ["vocal", 1],
    ["beat", 2],
  ] as const)("measures how loud a %s is", async (kind, channels) => {
    const store = new MemoryAudioStore();
    const input = [noise(100_000, 0.1, 1), noise(100_000, 0.3, 2)];
    const asset = await writeAsset(store, "a", kind, (writer) => {
      writer.write(input, 100_000, 48_000);
      return Promise.resolve();
    });
    expect(asset.loudness).toBe(loudnessOf(store.samples("a", channels)));
  });

  it.each(["add", "finish"] as const)("keeps a take if measuring fails at %s", async (step) => {
    vi.spyOn(LoudnessMeter.prototype, step).mockImplementation(() => {
      throw new Error("Broken");
    });
    const store = new MemoryAudioStore();
    const asset = await writeAsset(store, "a", "vocal", (writer) => {
      writer.write([left], 5_000, 48_000);
      return Promise.resolve();
    });
    expect(asset).toMatchObject({ frames: 5_000, loudness: null });
    expect(store.samples("a", 1)).toEqual([left]);
  });

  it("writes to disk in large pieces, however small the ones coming in", async () => {
    const store = new MemoryAudioStore();
    const file = await store.create("a");
    const write = vi.fn<typeof file.write>((...args) => file.write(...args));
    vi.spyOn(store, "create").mockResolvedValue({ ...file, write });
    const long = noise(100_000);
    const asset = await writeAsset(store, "a", "vocal", (writer) => {
      for (let i = 0; i < 100; i++) {
        writer.write([long.subarray(i * 1_000, (i + 1) * 1_000)], 1_000, 48_000);
      }
      return Promise.resolve();
    });
    expect(write.mock.calls.length).toBeLessThan(10);
    expect(asset.frames).toBe(100_000);
    expect(store.samples("a", 1)).toEqual([long]);
  });

  it("stops at ten minutes", async () => {
    const store = new MemoryAudioStore();
    const minute = new Float32Array(48_000 * 60);
    let minutes = 0;
    const asset = await writeAsset(discard(store), "a", "vocal", (writer) => {
      while (!writer.isFull) {
        writer.write([minute], minute.length, 48_000);
        minutes++;
      }
      writer.write([minute], minute.length, 48_000);
      return Promise.resolve();
    });
    expect(minutes).toBe(10);
    expect(asset.frames).toBe(MAX_TAKE_FRAMES);
  });

  it("leaves nothing behind when it fails", async () => {
    const store = new MemoryAudioStore(4_000);
    const attempt = writeAsset(store, "a", "vocal", (writer) => {
      writer.write([left], 5_000, 48_000);
      return Promise.resolve();
    });
    await expect(attempt).rejects.toMatchObject({ code: "storage-full" });
    expect(store.files.size).toBe(0);
  });

  it("refuses audio with nothing in it", async () => {
    const store = new MemoryAudioStore();
    const attempt = writeAsset(store, "a", "vocal", () => Promise.resolve());
    await expect(attempt).rejects.toMatchObject({ code: "empty-file" });
    expect(store.files.size).toBe(0);
  });

  it("keeps what fitted when the caller handles running out of space", async () => {
    const store = new MemoryAudioStore(60_000 * 4);
    const long = noise(100_000);
    const asset = await writeAsset(store, "a", "vocal", (writer) => {
      expect(() => {
        writer.write([long], 100_000, 48_000);
      }).toThrow(expect.objectContaining({ code: "storage-full" }) as Error);
      return Promise.resolve();
    });
    expect(asset.frames).toBeGreaterThan(40_000);
    expect(store.samples("a", 1)).toEqual([long.slice(0, asset.frames)]);
    expect(asset.peaks).toHaveLength(Math.ceil(asset.frames / 1_024));
  });
});

/** Accepts any amount of audio without keeping it. */
function discard(store: MemoryAudioStore) {
  return {
    create: async (id: string) => {
      const file = await store.create(id);
      return { ...file, write: (buffer: ArrayBufferView) => buffer.byteLength };
    },
    open: (id: string) => store.open(id),
    remove: (id: string) => store.remove(id),
    list: () => store.list(),
    freeBytes: () => store.freeBytes(),
  };
}
