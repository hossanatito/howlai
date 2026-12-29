import { sungRuns } from "../voice/pitch-path";

/** The key of a song. A `root` of 0 is C and 11 is B. Minor is natural minor. */
export interface SongKey {
  readonly root: number;
  readonly scale: "major" | "minor";
}

// prettier-ignore
export const KEY_NAMES: readonly string[] =
  ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

/** For people: a black key has two names, and a singer may know either. */
// prettier-ignore
export const KEY_LABELS: readonly string[] = [
  "C", "C♯ / D♭", "D", "D♯ / E♭", "E", "F", "F♯ / G♭", "G", "G♯ / A♭", "A", "A♯ / B♭", "B",
];

/** Semitones above the root. */
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

export const ALL_KEYS: readonly SongKey[] = KEY_NAMES.flatMap((_, root) =>
  (["major", "minor"] as const).map((scale) => ({ root, scale })),
);

/** A minor key has the notes of the major key this many semitones higher. */
const RELATIVE_MAJOR = 3;

/**
 * What a change of note costs, against 1 for every semitone and hop that a note is off. It keeps
 * vibrato on one note, and still lets runs through with notes of 60 ms, two semitones apart.
 */
const CHANGE_PRICE = 9;
/** Notes this far outside what was sung are considered too, as the key may skip the nearest ones. */
const MARGIN = 2;

/** Whether two keys have the same notes, like C major and A minor. For tuning they are the same. */
export function hasSameNotes(a: SongKey, b: SongKey): boolean {
  return majorRoot(a) === majorRoot(b);
}

/** How many notes one key has that the other does not, from 0 to 6. */
export function differentNotes(a: SongKey, b: SongKey): number {
  // Every fifth up changes one note, and twelve of them lead back.
  const fifths = (7 * (majorRoot(a) - majorRoot(b) + 12)) % 12;
  return Math.min(fifths, 12 - fifths);
}

function majorRoot({ root, scale }: SongKey): number {
  return scale === "major" ? root : (root + RELATIVE_MAJOR) % 12;
}

/** The pitch as a MIDI note, with a fraction. 69 is the A at 440 Hz. */
export function toNote(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

/** The other way round. */
export function toHz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

/**
 * Chooses the melody the singer most likely meant, as one MIDI note for every hop; 0 where nothing is
 * sung. It weighs a whole phrase at once: close to what was sung, with few changes of note.
 */
export function chooseNotes(pitch: Float32Array, key: SongKey | null): Uint8Array {
  const chosen = new Uint8Array(pitch.length);
  for (const [start, end] of sungRuns(pitch)) {
    const sung = Float64Array.from(pitch.subarray(start, end), toNote);
    chosen.set(bestMelody(sung, allowedNotes(sung, key)), start);
  }
  return chosen;
}

/** All notes of the key around what was sung, or all notes there are. */
function allowedNotes(sung: Float64Array, key: SongKey | null): number[] {
  const [lowest, highest] = sung.reduce(
    ([low, high], note) => [Math.min(low, note), Math.max(high, note)],
    [Infinity, -Infinity],
  );
  const first = Math.floor(lowest) - MARGIN;
  const last = Math.ceil(highest) + MARGIN;
  const notes = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return key
    ? notes.filter((note) => SCALES[key.scale].includes((note - key.root + 12) % 12))
    : notes;
}

function bestMelody(sung: Float64Array, notes: readonly number[]): Uint8Array {
  /** The lowest cost of any melody so far that ends on each note. */
  const costs = new Float64Array(notes.length);
  /** For every hop and note: the note before it in the cheapest melody that gets there. */
  const cameFrom = new Uint8Array(sung.length * notes.length);
  sung.forEach((note, hop) => {
    const cheapest = lowestOf(costs);
    const costOfChange = costs[cheapest] + CHANGE_PRICE;
    for (let i = 0; i < notes.length; i++) {
      const stays = costs[i] <= costOfChange;
      cameFrom[hop * notes.length + i] = stays ? i : cheapest;
      costs[i] = (stays ? costs[i] : costOfChange) + Math.abs(note - notes[i]);
    }
  });

  const melody = new Uint8Array(sung.length);
  let index = lowestOf(costs);
  for (let hop = sung.length - 1; hop >= 0; hop--) {
    melody[hop] = notes[index];
    index = cameFrom[hop * notes.length + index];
  }
  return melody;
}

/** The place of the lowest value, or of the first one of several. */
function lowestOf(values: Float64Array): number {
  let lowest = 0;
  for (let i = 1; i < values.length; i++) if (values[i] < values[lowest]) lowest = i;
  return lowest;
}
