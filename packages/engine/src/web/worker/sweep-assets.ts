import type { AudioStore } from "./audio-store";

const HOUR_MS = 60 * 60 * 1_000;

/** Removes files no project uses. Recent ones may belong to an import that is still under way. */
export async function sweepAssets(
  store: AudioStore,
  keep: readonly string[],
  now = Date.now(),
): Promise<void> {
  const abandoned = (await store.list()).filter(
    ({ id, modifiedAt }) => !keep.includes(id) && now - modifiedAt > HOUR_MS,
  );
  // A file that is open in another tab cannot be removed. The next sweep will get it.
  await Promise.allSettled(abandoned.map(({ id }) => store.remove(id)));
}
