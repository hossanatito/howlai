import { earWeight } from "../level/ears";
import { TONE_HZ, type VoiceTone } from "./voice-tone";

/** What makes one voice sound like another. */
export interface ToneCurve {
  /** How much louder every band of `TONE_HZ` gets. */
  readonly db: readonly number[];
  /** Keeps the voice as loud as it was. */
  readonly gainDb: number;
}

/** Bands that were sung in for less of the time than this follow their neighbours. */
const MIN_EVIDENCE = 0.1;
/** Two voices never sing the same words, so only what goes on over several bands counts. */
const SMOOTHING_BANDS = 1.25;
const MAX_CHANGE_DB = 9;

/** The way from the tone of one voice to that of another. `amount` is how much of it to go, up to 1. */
export function toneCurve(own: VoiceTone, other: VoiceTone, amount: number): ToneCurve {
  const weights = own.evidence.map((share, band) => {
    const both = Math.min(share, other.evidence[band]);
    return both < MIN_EVIDENCE ? 0 : both;
  });
  const differences = own.db.map((db, band) => other.db[band] - db);
  // One of the two may only be louder.
  const mean = weightedMean(differences, weights);
  const db = TONE_HZ.map((_, band) => {
    const nearby = weights.map(
      (weight, i) => weight * Math.exp(-0.5 * ((band - i) / SMOOTHING_BANDS) ** 2),
    );
    const change = weightedMean(differences, nearby) - mean;
    return amount * Math.min(MAX_CHANGE_DB, Math.max(-MAX_CHANGE_DB, change));
  });
  return { db, gainDb: gainAgainst(own, db) };
}

/** The gain that makes up for what a curve does to the loudness of a voice. */
function gainAgainst({ db, evidence }: VoiceTone, curve: readonly number[]): number {
  const loudness = db.map(
    (level, band) => toPower(level) * evidence[band] * earWeight(TONE_HZ[band]),
  );
  return 10 * Math.log10(1 / (weightedMean(curve.map(toPower), loudness) || 1));
}

/** 0 without any weight. */
function weightedMean(values: readonly number[], weights: readonly number[]): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return total > 0 ? values.reduce((sum, value, i) => sum + value * weights[i], 0) / total : 0;
}

function toPower(db: number): number {
  return 10 ** (db / 10);
}
