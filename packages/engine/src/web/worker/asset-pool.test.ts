import { describe, expect, it, vi } from "vitest";
import { createBlock } from "../../core/audio";
import type { FrameSource } from "../../core/renderer";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";

const left = noise(40_000, 0.5, 1);
const right = noise(40_000, 0.5, 2);

async function setUp() {
  const store = new MemoryAudioStore();
  const asset = await writeAsset(store, "beat", "beat", (writer) => {
    writer.write([left, right], left.length, 48_000);
    return Promise.resolve();
  });
  return { store, asset, pool: new AssetPool(store) };
}

function read(source: FrameSource, position: number, frames: number) {
  const block = createBlock(2, frames).map((channel) => channel.fill(9));
  source.read(position, block, frames);
  return block;
}

describe("AssetPool", () => {
  it("reads any part of a stored track", async () => {
    const { pool, asset } = await setUp();
    const { source } = await pool.open(asset);
    expect(source).toMatchObject({ channels: 2, frames: 40_000 });
    for (const position of [0, 511, 16_000, 39_000, 200]) {
      const expected = [left, right].map((channel) => channel.slice(position, position + 1_000));
      expect(read(source, position, 1_000)).toEqual(expected);
    }
  });

  it("is silent outside the track", async () => {
    const { pool, asset } = await setUp();
    const { source } = await pool.open(asset);
    expect(read(source, -500, 100)).toEqual(createBlock(2, 100));
    expect(read(source, 50_000, 100)).toEqual(createBlock(2, 100));
    const [start] = read(source, -10, 30);
    expect(start).toEqual(Float32Array.of(...new Float32Array(10), ...left.slice(0, 20)));
    const [end] = read(source, 39_990, 30);
    expect(end).toEqual(Float32Array.of(...left.slice(39_990), ...new Float32Array(20)));
  });

  it("opens a file once however many use it, and closes it after the last", async () => {
    const { store, pool, asset } = await setUp();
    const file = { ...(await store.open(asset.id)), close: vi.fn() };
    const open = vi.spyOn(store, "open").mockResolvedValue(file);
    const [first, second] = await Promise.all([pool.open(asset), pool.open(asset)]);
    expect(open).toHaveBeenCalledOnce();
    first.release();
    first.release();
    expect(file.close).not.toHaveBeenCalled();
    second.release();
    await Promise.resolve();
    expect(file.close).toHaveBeenCalledOnce();
    await pool.open(asset);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("can try again after a file could not be opened", async () => {
    const { store, pool, asset } = await setUp();
    vi.spyOn(store, "open").mockRejectedValueOnce(
      new DOMException("", "NoModificationAllowedError"),
    );
    await expect(pool.open(asset)).rejects.toMatchObject({ code: "asset-busy" });
    await expect(pool.open(asset)).resolves.toBeDefined();
  });
});
