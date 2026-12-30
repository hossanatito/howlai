import { expect, it } from "vitest";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { newBorrowedId } from "../borrowed";
import { sweep as sweepStore, sweepLeftovers } from "./sweep";

const NOW = 10 * 60 * 60 * 1_000;

/** A folder with files, by the time each was last changed. */
function folder(files: Record<string, number>, busy: string[] = []) {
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
  return { store, removed };
}

async function sweep(files: Record<string, number>, keep: string[], busy: string[] = []) {
  const { store, removed } = folder(files, busy);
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

it("removes borrowed recordings that a closed tab left behind, and nothing of anybody's own", async () => {
  const [left, arriving, open] = [newBorrowedId(), newBorrowedId(), newBorrowedId()];
  const files = { own: 0, [left]: NOW - 11_000, [arriving]: NOW - 9_000, [open]: 0 };
  const folders = [folder(files, [open]), folder({ own: 0, [left]: 0 })];
  await sweepLeftovers(
    folders.map(({ store }) => store),
    NOW,
  );
  expect(folders.map(({ removed }) => removed)).toEqual([[left], [left]]);
});

it("does not mind a browser without storage when it looks for leftovers", async () => {
  const { store } = folder({});
  store.list = () => Promise.reject(new Error("There is no storage."));
  const other = folder({ [newBorrowedId()]: 0 });
  await sweepLeftovers([store, other.store], NOW);
  expect(other.removed).toHaveLength(1);
});
