/** A number from -1 to 1 that looks random, but is always the same for the same index. */
export function randomAt(index: number): number {
  let bits = Math.imul(index ^ (index >>> 16), 0x45d9f3b);
  bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
  bits ^= bits >>> 16;
  return bits / 2 ** 31;
}
