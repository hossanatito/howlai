import type { SongKey } from "../pitch/melody";
import type { HeldNotes } from "./held-notes";

const NOTES = 12;
/** A minor key has the notes of the major key this many semitones higher. */
const RELATIVE_MAJOR = 3;

const SURE = 0.65;
/** Drums can look like a key by chance. Then hardly anything holds its pitch, or nothing is in tune. */
const MIN_HELD_SHARE = 0.25;
const MIN_TUNING_SURENESS = 0.035;

interface Profile {
  readonly start: number;
  /** What each note says for the key, from its root up: in the middle of the sound, and in the bass. */
  readonly middle: readonly number[];
  readonly bass: readonly number[];
}

/**
 * Learned from the keys that experts gave 312 songs: GiantSteps+ EDM Key Dataset, CC BY-SA 4.0,
 * doi 10.5281/zenodo.4153506.
 */
// prettier-ignore
const PROFILES: Record<SongKey["scale"], Profile> = {
  major: {
    start: -0.95,
    middle: [2.15, -2.26, 0.55, -1.26, 2.26, -0.29, -1.11, 2.84, -1.25, -0.14, -1.59, 0.1],
    bass: [0.75, -0.02, -0.24, -0.42, -0.05, 0.09, -0.21, 0.28, -0.03, -0.01, -0.3, 0.15],
  },
  minor: {
    start: 0.95,
    middle: [2.54, -2.19, 0.61, 1.2, -0.14, -0.36, -1.13, 2.65, -0.67, -1.92, 0.74, -1.32],
    bass: [0.7, -0.26, -0.19, 0.26, -0.21, -0.25, -0.11, 0.32, 0, -0.31, 0.13, -0.06],
  },
};

export interface HeardKey {
  readonly key: SongKey;
  /** How likely its notes are the right ones, from 0 to 1. Its name is a little less certain. */
  readonly sureness: number;
  readonly isSure: boolean;
}

/** Finds the key that goes best with these notes. */
export function findKey(notes: HeldNotes): HeardKey {
  const candidates = Array.from({ length: NOTES }, (_, root) =>
    (["major", "minor"] as const).map((scale) => ({
      key: { root, scale },
      score: scoreOf({ root, scale }, notes),
    })),
  ).flat();
  const best = candidates.reduce((a, b) => (b.score > a.score ? b : a));
  const chanceOf = ({ score }: { score: number }) => Math.exp(score - best.score);
  const all = candidates.reduce((sum, candidate) => sum + chanceOf(candidate), 0);
  const same = candidates
    .filter(({ key }) => hasSameNotes(key, best.key))
    .reduce((sum, candidate) => sum + chanceOf(candidate), 0);
  const sureness = same / all;
  const isMusic = notes.heldShare > MIN_HELD_SHARE && notes.tuningSureness > MIN_TUNING_SURENESS;
  return { key: best.key, sureness, isSure: isMusic && sureness > SURE };
}

/** Whether two keys have the same notes, like C major and A minor. For tuning they are the same. */
export function hasSameNotes(a: SongKey, b: SongKey): boolean {
  return majorRoot(a) === majorRoot(b);
}

function majorRoot({ root, scale }: SongKey): number {
  return scale === "major" ? root : (root + RELATIVE_MAJOR) % NOTES;
}

/** Every note counts by how much more there is of it than if all twelve were equal. */
function scoreOf({ root, scale }: SongKey, { middle, bass }: HeldNotes): number {
  const profile = PROFILES[scale];
  let score = profile.start;
  for (let step = 0; step < NOTES; step++) {
    const note = (root + step) % NOTES;
    score += profile.middle[step] * (NOTES * middle[note] - 1);
    score += profile.bass[step] * (NOTES * bass[note] - 1);
  }
  return score;
}
