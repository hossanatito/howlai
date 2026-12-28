import { FRAMES_PER_PEAK } from "@howlsai/engine";

export interface TrackPeaks {
  readonly peaks: Float32Array;
  /** The frame the track starts on. */
  readonly start: number;
}

/** The loudest level in each of `columns` equal slices of a `length` frames long project. */
export function columnLevels(
  { peaks, start }: TrackPeaks,
  length: number,
  columns: number,
): Float32Array {
  const peaksPerColumn = length / columns / FRAMES_PER_PEAK;
  const offset = start / FRAMES_PER_PEAK;
  return Float32Array.from({ length: columns }, (_, column) => {
    const from = Math.floor(column * peaksPerColumn - offset);
    const to = Math.max(from + 1, Math.floor((column + 1) * peaksPerColumn - offset));
    return peaks.subarray(Math.max(0, from), Math.max(0, to)).reduce(louder, 0);
  });
}

function louder(a: number, b: number): number {
  return Math.max(a, b);
}
