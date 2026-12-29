import { SAMPLE_RATE } from "../constants";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { ALL_KEYS, chooseNotes, hasSameNotes, toNote, type SongKey } from "./melody";

/** Without a beat, singers land anywhere between two notes. These are tried, in cents. */
const SHIFTS = Array.from({ length: 20 }, (_, i) => 5 * i - 50);
/** A slip further than this from its note, in semitones, counts no more than that. */
const MAX_MISS = 1;

/** How much each note belongs to a key, from its root up. The most sung ones have the most. */
const WEIGHTS: Record<SongKey["scale"], readonly number[]> = {
  major: [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4],
  minor: [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4],
};

const MIN_HOPS = (5 * SAMPLE_RATE) / VOICE_HOP_FRAMES;
/** Fewer notes fit too many keys. Each must have at least this share of the time. */
const MIN_NOTES = 4;
const MIN_SHARE = 0.04;
/** How far the best key has to be ahead of the best one with other notes. */
const CLEAR_LEAD = 0.15;

/** The key of a singer. */
export interface SungKey {
  readonly key: SongKey;
  /** How far the singer is above the notes of this key, from −50 to 50. */
  readonly cents: number;
}

interface Melody {
  /** Hops spent on each of the twelve notes, C first. */
  readonly times: readonly number[];
  readonly hops: number;
  /** How far the notes are from what was sung, in semitones on average. */
  readonly miss: number;
  readonly cents: number;
}

/**
 * Finds the key a voice sings in, from its pitch in every hop. Null when that is not clear. Yields
 * progress from 0 to 1.
 */
export function* findSungKey(pitch: Float32Array): Generator<number, SungKey | null, void> {
  let closest: Melody | null = null;
  for (const [i, cents] of SHIFTS.entries()) {
    const melody = melodyAt(pitch, cents);
    if (!closest || melody.miss < closest.miss) closest = melody;
    yield (i + 1) / SHIFTS.length;
  }
  if (!closest) return null;
  const key = keyOf(closest);
  return key && { key, cents: closest.cents };
}

/** The melody if everything was sung this many cents too high. */
function melodyAt(pitch: Float32Array, cents: number): Melody {
  const shifted = pitch.map((hz) => hz * 2 ** (-cents / 1_200));
  const times = Array<number>(12).fill(0);
  let [hops, missed] = [0, 0];
  chooseNotes(shifted, null).forEach((note, hop) => {
    if (note === 0) return;
    times[note % 12]++;
    hops++;
    missed += Math.min(MAX_MISS, Math.abs(toNote(shifted[hop]) - note));
  });
  return { times, hops, miss: missed / Math.max(1, hops), cents };
}

function keyOf({ times, hops }: Melody): SongKey | null {
  const notes = times.filter((time) => time > MIN_SHARE * hops).length;
  if (hops < MIN_HOPS || notes < MIN_NOTES) return null;
  const fits = ALL_KEYS.map((key) => {
    const weights = times.map((_, note) => WEIGHTS[key.scale][(note - key.root + 12) % 12]);
    return { key, fit: correlation(times, weights) };
  }).sort((a, b) => b.fit - a.fit);
  const [best] = fits;
  const other = fits.find(({ key }) => !hasSameNotes(key, best.key));
  return best.fit - (other?.fit ?? 0) > CLEAR_LEAD ? best.key : null;
}

/** How well two lists go up and down together, from −1 to 1. */
function correlation(a: readonly number[], b: readonly number[]): number {
  const [x, y] = [a, b].map((values) => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.map((value) => value - mean);
  });
  const product = x.reduce((sum, value, i) => sum + value * y[i], 0);
  return product / Math.max(Math.hypot(...x) * Math.hypot(...y), Number.EPSILON);
}
