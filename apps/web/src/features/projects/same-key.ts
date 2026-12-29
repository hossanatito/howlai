import type { SongKey } from "@howlsai/engine";

/** Whether two keys have the same name, or neither is known. */
export function isSameKey(a: SongKey | null, b: SongKey | null): boolean {
  return a?.root === b?.root && a?.scale === b?.scale;
}
