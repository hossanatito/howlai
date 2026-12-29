import { expect, it } from "vitest";
import { studyBeat } from "../../core/beat/study-beat";
import { drain } from "../../testing/drain";
import { madeBeat } from "../../testing/made-beat";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { arraySource } from "../../testing/sources";
import type { AssetRef } from "../protocol";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { studyBeatAsset } from "./study-beat-asset";
import { yieldToEvents } from "./yield-to-events";

const beat = madeBeat("pop", 12, { key: { root: 9, scale: "minor" }, tempo: 104 });

async function setUp() {
  const store = new MemoryAudioStore();
  const openFile = store.open.bind(store);
  let openFiles = 0;
  const { id, channels, frames } = await writeAsset(store, "beat", "beat", (writer) => {
    writer.write(beat, beat[0].length, 48_000);
    return Promise.resolve();
  });
  store.open = async (name) => {
    const file = await openFile(name);
    openFiles++;
    return { ...file, close: () => openFiles-- };
  };
  const asset: AssetRef = { id, channels, frames };
  return { asset, pool: new AssetPool(store), openFiles: () => openFiles };
}

it("studies a stored beat, and lets go of it", async () => {
  const { asset, pool, openFiles } = await setUp();
  const progress: number[] = [];
  const context = {
    signal: new AbortController().signal,
    onProgress: (value: number) => progress.push(value),
  };
  expect(await studyBeatAsset(pool, asset, context)).toEqual(
    drain(studyBeat(arraySource(...beat))),
  );
  expect(progress.at(-1)).toBe(1);
  await yieldToEvents();
  expect(openFiles()).toBe(0);
});

it("stops when it is called off, and lets go of the beat", async () => {
  const { asset, pool, openFiles } = await setUp();
  const control = new AbortController();
  let steps = 0;
  const attempt = studyBeatAsset(pool, asset, {
    signal: control.signal,
    onProgress: () => {
      steps++;
      control.abort();
    },
  });
  await expect(attempt).rejects.toMatchObject({ name: "AbortError" });
  expect(steps).toBe(1);
  await yieldToEvents();
  expect(openFiles()).toBe(0);
});

it("lets other work come in between", async () => {
  const { asset, pool } = await setUp();
  let progress = 0;
  const study = studyBeatAsset(pool, asset, {
    signal: new AbortController().signal,
    onProgress: (value) => (progress = value),
  });
  for (let turn = 0; turn < 5; turn++) await yieldToEvents();
  expect(progress).toBeLessThan(0.2);
  await study;
  expect(progress).toBe(1);
});
