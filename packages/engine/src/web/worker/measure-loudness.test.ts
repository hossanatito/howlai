import { expect, it } from "vitest";
import { loudnessOf } from "../../testing/loudness-of";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { measureLoudness } from "./measure-loudness";

it("measures audio that is already stored", async () => {
  const store = new MemoryAudioStore();
  const beat = [noise(110_000, 0.1, 1), noise(110_000, 0.2, 2)];
  const { id, channels, frames } = await writeAsset(store, "beat", "beat", (writer) => {
    writer.write(beat, 110_000, 48_000);
    return Promise.resolve();
  });
  const asset = { id, channels, frames };
  expect(await measureLoudness(new AssetPool(store), asset, new AbortController().signal)).toBe(
    loudnessOf(beat),
  );
});

it("stops when it is called off", async () => {
  const store = new MemoryAudioStore();
  const { id, channels, frames } = await writeAsset(store, "long", "vocal", (writer) => {
    writer.write([noise(480_000)], 480_000, 48_000);
    return Promise.resolve();
  });
  const control = new AbortController();
  const attempt = measureLoudness(new AssetPool(store), { id, channels, frames }, control.signal);
  control.abort();
  await expect(attempt).rejects.toMatchObject({ name: "AbortError" });
});

it("says when the audio is gone", async () => {
  const store = new MemoryAudioStore();
  store.open = () => Promise.reject(new DOMException("gone", "NotFoundError"));
  const asset = { id: "gone", channels: 1, frames: 48_000 } as const;
  const attempt = measureLoudness(new AssetPool(store), asset, new AbortController().signal);
  await expect(attempt).rejects.toMatchObject({ code: "asset-missing" });
});
