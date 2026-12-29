/** What an echo can be set to. */
const SHORTEST_MS = 20;
export const LONGEST_MS = 1_000;

export interface NoteLength {
  readonly name: string;
  /** A quarter note is one beat. */
  readonly beats: number;
  readonly isTriplet: boolean;
}

const STRAIGHT = [1, 2, 4, 8, 16, 32];
const DOTTED = [4, 8, 16];
const TRIPLETS = [4, 8, 16];

/** All that an echo can last, from long to short. */
export const NOTE_LENGTHS: readonly NoteLength[] = [
  ...STRAIGHT.map((part) => ({ name: `1/${part}`, beats: 4 / part, isTriplet: false })),
  ...DOTTED.map((part) => ({ name: `1/${part} dotted`, beats: 6 / part, isTriplet: false })),
  ...TRIPLETS.map((part) => ({ name: `1/${part} triplet`, beats: 8 / 3 / part, isTriplet: true })),
];

/** The straight or dotted note that comes closest to a time. */
export function nearestNote(milliseconds: number, tempo: number): string {
  const distance = ({ beats }: NoteLength) =>
    Math.abs(Math.log(lasting(beats, tempo) / milliseconds));
  return NOTE_LENGTHS.filter(({ beats, isTriplet }) => {
    const time = lasting(beats, tempo);
    return !isTriplet && time >= SHORTEST_MS && time <= LONGEST_MS;
  }).reduce((best, note) => (distance(note) < distance(best) ? note : best)).name;
}

/** How long a note lasts. One that is too long for an echo is halved until it fits. */
export function noteMilliseconds(name: string, tempo: number): number {
  const note = NOTE_LENGTHS.find((length) => length.name === name) ?? NOTE_LENGTHS[2];
  let time = lasting(note.beats, tempo);
  while (time > LONGEST_MS) time /= 2;
  return time;
}

function lasting(beats: number, tempo: number): number {
  return (beats * 60_000) / tempo;
}
