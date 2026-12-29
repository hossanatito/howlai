import { expect, it } from "vitest";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { recoverTake } from "./recover-take";
import { writeAsset } from "./asset-writer";

async function storeWithTake(frames: number) {
  const store = new MemoryAudioStore();
  const asset = await writeAsset(store, "take", "vocal", (writer) => {
    writer.write([noise(frames)], frames, 48_000);
    return Promise.resolve();
  });
  return { store, asset };
}

it("rebuilds the same take from the file alone", async () => {
  const { store, asset } = await storeWithTake(110_000);
  expect(asset.loudness).toBeLessThan(0);
  expect(await recoverTake(store, "take")).toEqual(asset);
});

it("drops a take too short to be worth keeping", async () => {
  const { store } = await storeWithTake(20_000);
  expect(await recoverTake(store, "take")).toBeNull();
  expect(store.files.size).toBe(0);
});

it("returns nothing when no audio was ever written", async () => {
  const store = new MemoryAudioStore();
  store.open = () => Promise.reject(new DOMException("gone", "NotFoundError"));
  expect(await recoverTake(store, "take")).toBeNull();
});
