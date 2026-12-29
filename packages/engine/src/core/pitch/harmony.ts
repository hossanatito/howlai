import { SCALES, type SongKey } from "./melody";

const OCTAVE = 12;
const FIFTH = 7;

/** How many notes of the key an interval goes up or down. */
const STEPS = {
  off: 0,
  "octave below": -7,
  "sixth below": -5,
  "fourth below": -3,
  "third below": -2,
  "third above": 2,
  "fifth above": 4,
  "sixth above": 5,
  "octave above": 7,
} as const;

export type Interval = keyof typeof STEPS;
export const INTERVALS = Object.keys(STEPS) as Interval[];

/**
 * The notes of a second voice that sings along with a melody; 0 where nothing is sung. In a key its
 * distance changes from note to note, so that it never leaves the key. Without one, only a fifth above
 * and an octave below are safe with every chord.
 */
export function harmonyNotes(
  notes: Uint8Array,
  interval: Interval,
  key: SongKey | null,
): Uint8Array {
  return notes.map((note) => (note === 0 ? 0 : note + distanceFrom(note, STEPS[interval], key)));
}

function distanceFrom(note: number, steps: number, key: SongKey | null): number {
  const isOctave = Math.abs(steps) === SCALES.major.length;
  if (isOctave || !key) return steps > 0 && !isOctave ? FIFTH : Math.sign(steps) * OCTAVE;
  const scale = SCALES[key.scale];
  const aboveRoot = (note - key.root + OCTAVE) % OCTAVE;
  // For a note that is not in the key, the one below it.
  const step = scale.findLastIndex((semitones) => semitones <= aboveRoot) + steps;
  const octaves = Math.floor(step / scale.length);
  return octaves * OCTAVE + scale[step - octaves * scale.length] - aboveRoot;
}
