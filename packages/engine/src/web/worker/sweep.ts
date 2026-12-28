import type { AudioStore } from "./audio-store";

interface SweepOptions {
  readonly keep?: readonly string[];
  /** Newer files stay, because something may still be using them. */
  readonly olderThanMs: number;
}

/** Removes files that nothing needs any more. */
export async function sweep(
  store: AudioStore,
  { keep = [], olderThanMs }: SweepOptions,
  now = Date.now(),
): Promise<void> {
  const abandoned = (await store.list()).filter(
    ({ id, modifiedAt }) => !keep.includes(id) && now - modifiedAt >= olderThanMs,
  );
  // A file that is open in another tab cannot be removed. The next sweep will get it.
  await Promise.allSettled(abandoned.map(({ id }) => store.remove(id)));
}
