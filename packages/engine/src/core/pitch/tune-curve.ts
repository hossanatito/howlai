import { SAMPLE_RATE } from "../constants";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { toNote } from "./melody";

const HOP_MS = (1_000 * VOICE_HOP_FRAMES) / SAMPLE_RATE;

export interface TuneOptions {
  /** How long it takes to close 63% of a gap. 0 is at once. */
  readonly speedMs: number;
  /** How much of the way to the note to go, from 0 to 1. */
  readonly amount: number;
  /** Movement to leave in the voice, in semitones at every hop. */
  readonly swing?: Float32Array;
}

/**
 * How many semitones to move the voice at every hop to bring it to its notes. A correction glides
 * from one value to the next, but every sung stretch starts with the right one.
 */
export function tuneCurve(
  pitch: Float32Array,
  notes: Uint8Array,
  { speedMs, amount, swing }: TuneOptions,
): Float32Array {
  const keep = speedMs > 0 ? Math.exp(-HOP_MS / speedMs) : 0;
  const curve = new Float32Array(pitch.length);
  let shift: number | null = null;
  for (let hop = 0; hop < pitch.length; hop++) {
    if (pitch[hop] === 0) {
      shift = null;
      continue;
    }
    const sung = toNote(pitch[hop]) - (swing?.[hop] ?? 0);
    const wanted = (notes[hop] - sung) * amount;
    shift = shift === null ? wanted : wanted + (shift - wanted) * keep;
    curve[hop] = shift;
  }
  return curve;
}
