/** Together these make a mix of about -14 LUFS, the level that streaming services play at. */
const VOCAL_LUFS = -16;
const BEAT_LUFS = -18;
/** More would mostly bring up the noise of the room. */
export const MAX_BOOST_DB = 24;

/** How much louder each track has to be, in dB. */
export interface TrackLevels {
  readonly vocalDb: number;
  readonly beatDb: number;
}

interface Measured {
  /** In LUFS, or null if there is nothing to hear. */
  readonly loudness: number | null;
}

/** Brings a vocal and a beat to where they sit well together, the beat just under the voice. */
export function chooseLevels(vocal: Measured | null, beat: Measured | null): TrackLevels {
  return { vocalDb: distance(vocal, VOCAL_LUFS), beatDb: distance(beat, BEAT_LUFS) };
}

function distance(track: Measured | null, target: number): number {
  const loudness = track?.loudness ?? target;
  return Math.min(MAX_BOOST_DB, target - loudness);
}
