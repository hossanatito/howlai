import { SAMPLE_RATE } from "../constants";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { toNote } from "./melody";

/**
 * How many hops two averages reach to either side. The first leaves nothing of 4 and 8 swings a
 * second, the other nothing of 5.4, and together next to nothing of what is between.
 */
const REACHES = [25, 18] as const;
/** Over how many hops to either side a movement is measured. */
const STEADY_REACH = 10;
const HOPS_IN_100_MS = (0.1 * SAMPLE_RATE) / VOICE_HOP_FRAMES;

/**
 * The voice without its vibrato: how far it is above its note at every hop, in semitones. 0 where
 * nobody sings.
 */
export function slowMovement(pitch: Float32Array, notes: Uint8Array): Float32Array {
  const slow = new Float32Array(pitch.length);
  for (const [start, end] of heldRuns(notes)) {
    const above = Float64Array.from(pitch.subarray(start, end), (hz) => toNote(hz) - notes[start]);
    slow.set(smoothed(above), start);
  }
  return slow;
}

/** The first hop of every stretch on one note, and the hop after its last. */
export function* heldRuns(notes: Uint8Array): Generator<readonly [number, number], void, void> {
  for (let start = 0; start < notes.length;) {
    let end = start + 1;
    while (end < notes.length && notes[end] === notes[start]) end++;
    if (notes[start] > 0) yield [start, end];
    start = end;
  }
}

/** Leaves out everything that swings faster than about 3 times a second. */
export function smoothed(values: Float64Array): Float64Array {
  return REACHES.reduce(averaged, values);
}

/** Every value with those around it, or with as many of them as there are. */
function averaged(values: Float64Array, reach: number): Float64Array {
  const sums = new Float64Array(values.length + 1);
  for (let i = 0; i < values.length; i++) sums[i + 1] = sums[i] + values[i];
  return values.map((_, i) => {
    const from = Math.max(0, i - reach);
    const to = Math.min(values.length, i + reach + 1);
    return (sums[to] - sums[from]) / (to - from);
  });
}

/** The hops from `start` to `end` where a slow movement goes less than some semitones in 100 ms. */
export function steadyHops(
  slow: Float32Array | Float64Array,
  [start, end]: readonly [number, number],
  semitonesIn100Ms: number,
): number[] {
  const hops: number[] = [];
  for (let hop = start; hop < end; hop++) {
    const from = Math.max(start, hop - STEADY_REACH);
    const to = Math.min(end - 1, hop + STEADY_REACH);
    const most = (semitonesIn100Ms * (to - from)) / HOPS_IN_100_MS;
    if (Math.abs(slow[to] - slow[from]) < most) hops.push(hop);
  }
  return hops;
}
