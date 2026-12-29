/** What to multiply samples by to make them this much louder, or quieter if it is negative. */
export function toGain(decibels: number): number {
  return 10 ** (decibels / 20);
}
