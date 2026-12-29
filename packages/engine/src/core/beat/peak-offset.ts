/**
 * Where the top of a peak is, from −0.5 to 0.5, given three values next to each other of which the
 * middle one is the highest. A parabola goes through all three.
 */
export function peakOffset(left: number, middle: number, right: number): number {
  const bend = left - 2 * middle + right;
  return bend < 0 ? (left - right) / (2 * bend) : 0;
}
