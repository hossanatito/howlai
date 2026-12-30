import { isBorrowed } from "../borrowed";
import type { AudioStore } from "./audio-store";

/** A borrowed file is open while it is used. This covers the moments when it changes hands. */
const HANDOVER_MS = 10_000;

interface SweepOptions {
  readonly keep?: readonly string[];
  /** Leaves all others alone. */
  readonly only?: (id: string) => boolean;
  /** Newer files stay, because something may still be using them. */
  readonly olderThanMs: number;
}

/** Removes files that nothing needs any more. */
export async function sweep(
  store: AudioStore,
  { keep = [], only = () => true, olderThanMs }: SweepOptions,
  now = Date.now(),
): Promise<void> {
  const abandoned = (await store.list()).filter(
    ({ id, modifiedAt }) => only(id) && !keep.includes(id) && now - modifiedAt >= olderThanMs,
  );
  // A file that is open in another tab cannot be removed. The next sweep will get it.
  await Promise.allSettled(abandoned.map(({ id }) => store.remove(id)));
}

/** Removes borrowed files whose tab was closed before it could do so. */
export async function sweepLeftovers(
  stores: readonly AudioStore[],
  now = Date.now(),
): Promise<void> {
  const options = { only: isBorrowed, olderThanMs: HANDOVER_MS };
  await Promise.allSettled(stores.map((store) => sweep(store, options, now)));
}
