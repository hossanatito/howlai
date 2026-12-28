import { expect, it } from "vitest";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { sweep as sweepStore } from "./sweep";

const NOW = 10 * 60 * 60 * 1_000;

async function sweep(files: Record<string, number>, keep: string[], busy: string[] = []) {
  const store = new MemoryAudioStore();
  const removed: string[] = [];
  store.list = () =>
    Promise.resolve(Object.entries(files).map(([id, modifiedAt]) => ({ id, modifiedAt })));
  store.remove = (id) => {
    if (busy.includes(id))
      return Promise.reject(new DOMException("", "NoModificationAllowedError"));
    removed.push(id);
    return Promise.resolve();
  };
  await sweepStore(store, { keep, olderThanMs: 60 * 60 * 1_000 }, NOW);
  return removed;
}

it("removes old files that no project uses", async () => {
  expect(await sweep({ used: 0, abandoned: 0 }, ["used"])).toEqual(["abandoned"]);
});

it("leaves recent files, which may still be arriving", async () => {
  expect(await sweep({ importing: NOW - 1_000 }, [])).toEqual([]);
});

it("carries on past a file that is open elsewhere", async () => {
  expect(await sweep({ open: 0, abandoned: 0 }, [], ["open"])).toEqual(["abandoned"]);
});
