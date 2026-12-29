/**
 * The levels of a take without the digital silence before its first sound and after its last. That
 * says nothing about the room it was sung in.
 */
export function trimSilence(levels: Float32Array, silence: number): Float32Array {
  const first = levels.findIndex((level) => level > silence);
  const last = levels.findLastIndex((level) => level > silence);
  return levels.subarray(first, last + 1);
}

/** The value that this share of all values are below. */
export function quantile(values: Float32Array, share: number): number {
  return values.toSorted()[Math.floor(share * (values.length - 1))];
}
