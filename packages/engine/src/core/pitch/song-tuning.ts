import type { Modules } from "../edit-modules";
import { hasSameNotes, KEY_NAMES, type SongKey } from "./melody";
import { NEAREST, pitchEffect } from "./pitch-effect";

/** Further off than this, a beat may just as well be in the key a semitone away. */
const BETWEEN_KEYS_CENTS = 35;
const SEMITONE_CENTS = 100;

/** What a voice is tuned to. */
export interface SongTuning {
  readonly key: SongKey | null;
  /** Whether a person chose the key. */
  readonly isPicked: boolean;
  /** How far the notes of the song are from concert pitch, seen from this key. */
  readonly tuningCents: number;
}

/** Gives the key and the pitch of a song to the effects in a chain that need them. */
export function withSongTuning(
  modules: Modules,
  { key, isPicked, tuningCents }: SongTuning,
): Modules {
  return modules.map((module) => {
    if (module.type !== pitchEffect.type) return module;
    // On a key that was only heard, a robot would leave the note that suits this voice best.
    const given = module.params.robot === true && !isPicked ? null : key;
    const params = given
      ? { root: KEY_NAMES[given.root], scale: given.scale }
      : { root: NEAREST, scale: "major" };
    return { ...module, params: { ...module.params, ...params, tuningCents } };
  });
}

/**
 * How far a beat is off, seen from the key somebody chose. A beat half-way between two notes has two
 * names: 48 cents above A minor is 52 below B♭ minor.
 */
export function tuningFor(
  key: SongKey | null,
  heard: { readonly key: SongKey | null; readonly tuningCents: number },
): number {
  const { tuningCents } = heard;
  if (!key || !heard.key || Math.abs(tuningCents) <= BETWEEN_KEYS_CENTS) return tuningCents;
  const step = Math.sign(tuningCents);
  const neighbour = { ...heard.key, root: (heard.key.root + step + 12) % 12 };
  return hasSameNotes(key, neighbour) ? tuningCents - step * SEMITONE_CENTS : tuningCents;
}
