import { toGain } from "../decibels";
import { designFilter, filterPower, type FilterCoefficients } from "../sound/filter";
import type { ToneCurve } from "./tone-curve";
import { TONE_HZ } from "./voice-tone";

const BELLS = 14;
const BELL_Q = 2;
const BELL_HZ = Array.from(
  { length: BELLS },
  (_, i) => TONE_HZ[0] * (TONE_HZ[TONE_HZ.length - 1] / TONE_HZ[0]) ** (i / (BELLS - 1)),
);
/** Bells do not quite add up in dB, so what is left over is worked out again. */
const ROUNDS = 4;
/** Keeps neighbours from pulling hard against each other. */
const CALMING = 0.01;
/** Bells of this size stand for all others in the sums. */
const MODEL_DB = 6;

type Matrix = readonly (readonly number[])[];

const design = (gains: readonly number[]) =>
  gains.map((db, i) => designFilter({ shape: "bell", hz: BELL_HZ[i], db, q: BELL_Q }));

const inDb = (filter: FilterCoefficients, hz: number) => 10 * Math.log10(filterPower(filter, hz));

/** By how much each bell of 1 dB moves each band. */
const REACH: Matrix = design(BELL_HZ.map(() => MODEL_DB)).map((bell) =>
  TONE_HZ.map((hz) => inDb(bell, hz) / MODEL_DB),
);
const OVERLAPS: Matrix = REACH.map((a, i) =>
  REACH.map((b, j) => dot(a, b) + (i === j ? CALMING : 0)),
);

/** Filters that put a curve on a voice, without a change if there is none. */
export function curveFilters(curve: ToneCurve | null): readonly FilterCoefficients[] {
  const filters = curve ? toneFilters(curve.db) : [];
  if (!curve || filters.length === 0) return [];
  const [first, ...others] = filters;
  // The first one also changes the level, which costs nothing.
  const gain = toGain(curve.gainDb);
  return [{ ...first, b0: gain * first.b0, b1: gain * first.b1, b2: gain * first.b2 }, ...others];
}

/** Filters that make every band of `TONE_HZ` louder by this much, as closely as they can. */
export function toneFilters(db: readonly number[]): readonly FilterCoefficients[] {
  if (db.every((value) => value === 0)) return [];
  let gains = BELL_HZ.map(() => 0);
  for (let round = 0; round < ROUNDS; round++) {
    const bells = design(gains);
    const missing = db.map((value, band) =>
      bells.reduce((left, bell) => left - inDb(bell, TONE_HZ[band]), value),
    );
    const steps = solve(
      OVERLAPS,
      REACH.map((reach) => dot(reach, missing)),
    );
    gains = gains.map((gain, i) => gain + steps[i]);
  }
  return design(gains);
}

function dot(a: readonly number[], b: readonly number[]): number {
  return a.reduce((sum, value, i) => sum + value * b[i], 0);
}

/** Solves `matrix · x = target`. Its largest numbers are on the diagonal, so no rows have to be swapped. */
function solve(matrix: Matrix, target: readonly number[]): readonly number[] {
  const rows = matrix.map((row, i) => [...row, target[i]]);
  rows.forEach((pivot, i) => {
    rows.forEach((row, j) => {
      if (j === i) return;
      const factor = row[i] / pivot[i];
      pivot.forEach((value, k) => (row[k] -= factor * value));
    });
  });
  return rows.map((row, i) => row[row.length - 1] / row[i]);
}
