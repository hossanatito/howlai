import { SAMPLE_RATE } from "../constants";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { chooseNotes, toNote, type SongKey } from "./melody";
import { ownPitch } from "./own-pitch";
import { heldRuns, slowMovement, steadyHops } from "./slow-movement";

const HOPS_PER_SECOND = SAMPLE_RATE / VOICE_HOP_FRAMES;
/** Anything shorter is no note, but a voice on its way. */
const MIN_NOTE_HOPS = 0.1 * HOPS_PER_SECOND;
/** A voice that moves more than this in 100 ms, in semitones, slides. */
const HELD = 0.15;
/** Nobody can tell whether a note was right that was held for less. */
const MIN_HELD_HOPS = 0.3 * HOPS_PER_SECOND;
/** How far a whole note may be off, in cents. */
const MOST_CENTS = 28;
/** Notes often begin and end a little off, so for a part it takes more. */
const MOST_CENTS_IN_PART = 40;
/** The start and the end of a note are a third of it, but no longer than this. */
const MOST_HOPS_IN_PART = 0.4 * HOPS_PER_SECOND;
/** Whoever holds a note this far off meant the next semitone, in the key or not. */
const NEXT_NOTE = 0.75;
/** Beside the note itself it takes more, as a voice can sag nearly that far when its breath ends. */
const NEXT_NOTE_BESIDE_IT = 0.87;
/** Someone who sings holds at least two fifths of the time. Speech reaches a sixth. */
const MIN_HELD_SHARE = 0.2;

/** The work before the notes are judged takes about this much of the time. */
const OWN_PITCH_SHARE = 0.4;
const NOTES_SHARE = 0.8;

/** What a voice is compared with. */
export interface PitchReference {
  readonly key: SongKey | null;
  /** How far its notes are from concert pitch. */
  readonly cents: number;
  /** Whether that is only where the singer begins, as nothing else sets the pitch. */
  readonly isOwn: boolean;
}

/** Where a voice was off its note. All frames are counted from the start of the vocal. */
export interface Miss {
  readonly startFrame: number;
  readonly endFrame: number;
  /** Below 0 is flat. */
  readonly cents: number;
  readonly where: "all" | "start" | "end";
}

export interface SungNote {
  readonly startFrame: number;
  readonly endFrame: number;
  /** As a MIDI number. */
  readonly note: number;
  readonly miss: Miss | null;
}

/** A vocal, seen from the notes it was compared with. */
export interface Singing {
  /** Where the voice is at every hop, as a MIDI number with a fraction. 0 is a rest. */
  readonly line: Float32Array;
  readonly notes: readonly SungNote[];
  /** Whether enough of it is held to say anything. Rap and speech slide all the time. */
  readonly hasHeldNotes: boolean;
}

/**
 * Finds the notes of a vocal, from its pitch in every hop, and where they were missed. Short notes,
 * slides and vibrato never count as missed. Yields progress from 0 to 1.
 */
export function* studySinging(
  pitch: Float32Array,
  { key, cents, isOwn }: PitchReference,
): Generator<number, Singing, void> {
  const offsets = isOwn ? yield* inPart(OWN_PITCH_SHARE, ownPitch(pitch, cents / 100)) : null;
  yield OWN_PITCH_SHARE;
  const seen = pitch.map((hz, hop) => hz * 2 ** (-(offsets?.[hop] ?? cents / 100) / 12));
  const line = seen.map((hz) => (hz > 0 ? toNote(hz) : 0));
  yield OWN_PITCH_SHARE;
  const nearest = chooseNotes(seen, key);
  yield NOTES_SHARE;
  const aboveNearest = slowMovement(seen, nearest);
  yield NOTES_SHARE;
  const melody = withOtherNotes(nearest, aboveNearest);
  yield NOTES_SHARE;
  const slow = slowMovement(seen, melody);
  yield NOTES_SHARE;

  const notes: SungNote[] = [];
  let [heldHops, sungHops] = [0, 0];
  for (const run of heldRuns(melody)) {
    const [start, end] = run;
    sungHops += end - start;
    if (end - start < MIN_NOTE_HOPS) continue;
    const held = steadyHops(slow, run, HELD);
    const isJudged = held.length >= MIN_HELD_HOPS;
    if (isJudged) heldHops += held.length;
    notes.push({
      startFrame: start * VOICE_HOP_FRAMES,
      endFrame: end * VOICE_HOP_FRAMES,
      note: melody[start],
      miss: isJudged ? findMiss(slow, held) : null,
    });
  }
  yield 1;
  return { line, notes, hasHeldNotes: heldHops > 0 && heldHops >= MIN_HELD_SHARE * sungHops };
}

/** The notes furthest off for longest, in the order of the song. */
export function worstNotes(notes: readonly SungNote[], count: number): readonly SungNote[] {
  const weight = ({ miss }: SungNote) =>
    miss ? Math.abs(miss.cents) * (miss.endFrame - miss.startFrame) : 0;
  return notes
    .filter(({ miss }) => miss)
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, count)
    .sort((a, b) => a.startFrame - b.startFrame);
}

/** Puts in the notes that were held outside the key, in place of those next to them. */
function withOtherNotes(notes: Uint8Array, slow: Float32Array): Uint8Array {
  const melody = notes.slice();
  // Half-way to the next semitone is where one note ends and the other begins.
  const closest = notes.map((note, hop) => note + Math.round(slow[hop]));
  const runs = [...heldRuns(closest)];
  const isHeldNote = ([start, end]: readonly [number, number], note: number) =>
    closest[start] === note && end - start >= MIN_HELD_HOPS;
  runs.forEach(([start, end], index) => {
    if (end - start < MIN_HELD_HOPS) return;
    const [before, after] = [runs.at(index - 1), runs.at(index + 1)];
    // Whether the note of the key itself is held right before or after this.
    const isBesideNote =
      (before?.[1] === start && isHeldNote(before, notes[start])) ||
      (after?.[0] === end && isHeldNote(after, notes[end - 1]));
    const least = isBesideNote ? NEXT_NOTE_BESIDE_IT : NEXT_NOTE;
    if (middleOf(slow.subarray(start, end)) >= least) melody.fill(closest[start], start, end);
  });
  return melody;
}

/** How far a stretch is from its note, whatever happens on the way there and back. */
function middleOf(slow: Float32Array): number {
  return slow.map(Math.abs).sort()[Math.floor(slow.length / 2)];
}

/** Finds out where a note was off, from the hops where it is held. */
function findMiss(slow: Float32Array, held: readonly number[]): Miss | null {
  const missAt = (where: Miss["where"], hops: readonly number[]): Miss => ({
    startFrame: hops[0] * VOICE_HOP_FRAMES,
    endFrame: (hops[hops.length - 1] + 1) * VOICE_HOP_FRAMES,
    cents: Math.round(100 * meanAt(slow, hops)),
    where,
  });

  const whole = missAt("all", held);
  if (Math.abs(whole.cents) > MOST_CENTS) return whole;
  if (held.length < 2 * MIN_HELD_HOPS) return null;
  const third = Math.round(held.length / 3);
  const hops = Math.min(MOST_HOPS_IN_PART, Math.max(MIN_HELD_HOPS, third));
  const [start, end] = [missAt("start", held.slice(0, hops)), missAt("end", held.slice(-hops))];
  const worse = Math.abs(end.cents) > Math.abs(start.cents) ? end : start;
  return Math.abs(worse.cents) > MOST_CENTS_IN_PART ? worse : null;
}

function meanAt(values: Float32Array, hops: readonly number[]): number {
  return hops.reduce((sum, hop) => sum + values[hop], 0) / hops.length;
}

/** Fits the progress of a first part into the whole. */
function* inPart<T>(share: number, steps: Generator<number, T, void>): Generator<number, T, void> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    yield share * step.value;
  }
}
