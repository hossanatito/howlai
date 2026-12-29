import { SAMPLE_RATE } from "../constants";
import { createTransform, type Transform } from "../voice/fft";
import { ONSET_BANDS, ONSET_RATE } from "./onsets";
import { peakOffset } from "./peak-offset";

const MIN_MOMENTS = 10 * ONSET_RATE;
/** Ranges with less than this have nothing in them. */
const SILENT = 1e-6;
/** Music has at least one range with hits as strong as this. A note that is held has none. */
const WEAKEST_HITS = 0.06;
/** The loudest hits count as much as those at this place among all moments. */
const LOUDEST = 0.99;

const SLOWEST = 60;
const FASTEST = 200;
const TEMPOS = 12_000;
/** How far the best tempo is looked for between two of these. */
const FINE_STEPS = 50;
/** Most songs are around this tempo. The width is in octaves. */
const USUAL = { tempo: 115, width: 0.9 };
/** What repeats in a song with this many beats a second: the beat itself, its parts, and its bars. */
const LAYERS = [
  [1, 1],
  [2, 1],
  [4, 1],
  [8, 0.7],
  [1 / 2, 0.5],
  [1 / 4, 0.5],
] as const;

/** Powers of 4 that hold ten minutes, and a quarter of that. */
const SONG_VALUES = 4 ** 9;
const QUARTER_VALUES = 4 ** 8;
/** A quarter of the song may prefer another tempo within this share. */
const NEARBY = 0.1;
const NEARBY_STEPS = 400;

const SURE_STRENGTH = 0.25;
const SURE_FIT = 0.5;

const PARTS_OF_BEAT = 48;

export interface HeardTempo {
  /** Beats a minute. */
  readonly tempo: number;
  /** How regular the song is. */
  readonly strength: number;
  /** How well the second weakest quarter of the song follows the tempo, from 0 to 1. */
  readonly fit: number;
  readonly isSure: boolean;
}

/** How strongly something repeats, at a number of times a second. */
type Rhythm = (perSecond: number) => number;

/** A job that takes a break now and then, as playback must not wait for all of it. */
type InSteps<Result> = Generator<undefined, Result, void>;

/** Finds the one tempo that fits the whole song. Null if there is nothing to go by. */
export function* findTempo(onsets: Float32Array): InSteps<HeardTempo | null> {
  if (onsets.length < MIN_MOMENTS * ONSET_BANDS) return null;
  const curve = curveOf(yield* rangesOf(onsets));
  if (!curve) return null;
  yield;
  const transform = createTransform(SONG_VALUES);
  yield;
  const rhythm = rhythmOf(curve, SONG_VALUES, transform);
  yield;
  const scoreOf = (tempo: number) =>
    likelihoodOf(tempo) *
    LAYERS.reduce((sum, [times, weight]) => sum + weight * rhythm((times * tempo) / 60), 0);

  const step = (FASTEST / SLOWEST) ** (1 / (TEMPOS - 1));
  const coarse = best(TEMPOS, (i) => SLOWEST * step ** i, scoreOf);
  const from = coarse / step;
  const tempo = best(2 * FINE_STEPS + 1, (i) => from * step ** (i / FINE_STEPS), scoreOf);
  const strength = scoreOf(tempo);
  yield;
  const fit = yield* fitOf(curve, tempo / 60);
  return { tempo, strength, fit, isSure: strength > SURE_STRENGTH && fit > SURE_FIT };
}

/** Where the first beat falls, and how much stronger it is than the moments between beats. */
export function* findFirstBeat(
  onsets: Float32Array,
  tempo: number,
): InSteps<{ readonly frame: number; readonly sureness: number }> {
  const ranges = yield* rangesOf(onsets);
  const moments = onsets.length / ONSET_BANDS;
  const momentsPerBeat = (60 / tempo) * ONSET_RATE;
  const sums = new Float64Array(PARTS_OF_BEAT);
  const counts = new Float64Array(PARTS_OF_BEAT);
  for (let i = 0; i < moments; i++) {
    const part = Math.floor(((i / momentsPerBeat) % 1) * PARTS_OF_BEAT);
    counts[part]++;
    for (const range of ranges) sums[part] += range[i];
  }
  const around = (values: Float64Array, part: number) =>
    [-1, 0, 1].reduce((sum, by) => sum + values[(part + by + PARTS_OF_BEAT) % PARTS_OF_BEAT], 0);
  const strengthOf = (part: number) => around(sums, part) / Math.max(1, around(counts, part));

  const strongest = best(PARTS_OF_BEAT, (part) => part, strengthOf);
  const strength = strengthOf(strongest);
  const between = strengthOf(strongest + PARTS_OF_BEAT / 2);
  const part =
    strongest + 0.5 + peakOffset(strengthOf(strongest - 1), strength, strengthOf(strongest + 1));
  const beatFrames = (60 / tempo) * SAMPLE_RATE;
  return {
    frame: Math.round(((part / PARTS_OF_BEAT + 1) % 1) * beatFrames) % Math.ceil(beatFrames),
    sureness: Math.max(0, 1 - between / Math.max(strength, Number.EPSILON)),
  };
}

/**
 * The ranges with something in them, each as strong as the others, without single loud hits. None if
 * there are no hits at all.
 */
function* rangesOf(onsets: Float32Array): InSteps<Float64Array[]> {
  const moments = onsets.length / ONSET_BANDS;
  const all = Array.from({ length: ONSET_BANDS }, (_, range) =>
    Float64Array.from({ length: moments }, (_, i) => onsets[i * ONSET_BANDS + range]),
  );
  const means = all.map(meanOf);
  const ranges: Float64Array[] = [];
  if (!(Math.max(...means) > WEAKEST_HITS)) return ranges;
  for (const [range, values] of all.entries()) {
    yield;
    if (means[range] < SILENT) continue;
    const loudest = values.toSorted()[Math.floor(LOUDEST * (moments - 1))];
    ranges.push(values.map((value) => Math.min(value, loudest) / means[range]));
  }
  return ranges;
}

/** One curve for the whole sound. It swings around 0, and by as much in every song. */
function curveOf(ranges: readonly Float64Array[]): Float64Array | null {
  if (ranges.length === 0) return null;
  const sum = ranges[0].map((_, i) => ranges.reduce((total, range) => total + range[i], 0));
  const curve = withoutTrend(sum);
  const deviation = Math.sqrt(meanOf(curve.map((value) => value * value)));
  return curve.map((value) => value / Math.max(deviation, Number.EPSILON));
}

/** Takes away the mean of the second around each moment. */
function withoutTrend(values: Float64Array): Float64Array {
  const half = ONSET_RATE / 2;
  const sums = new Float64Array(values.length + 1);
  values.forEach((value, i) => {
    sums[i + 1] = sums[i] + value;
  });
  return values.map((value, i) => {
    const from = Math.max(0, i - half);
    const to = Math.min(values.length, i + half);
    return value - (sums[to] - sums[from]) / (to - from);
  });
}

function rhythmOf(curve: Float64Array, size: number, transform: Transform): Rhythm {
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  let weight = 0;
  curve.forEach((value, i) => {
    const fade = Math.sin((Math.PI * i) / (curve.length - 1)) ** 2;
    real[i] = value * fade;
    weight += fade;
  });
  transform(real, imaginary);
  const strengthAt = (bin: number) => Math.hypot(real[bin], imaginary[bin]) / weight;
  return (perSecond) => {
    const place = (perSecond / ONSET_RATE) * size;
    const bin = Math.floor(place);
    return strengthAt(bin) + (strengthAt(bin + 1) - strengthAt(bin)) * (place - bin);
  };
}

/** Whether one grid fits the whole song. An intro or a break without drums may stay out of it. */
function* fitOf(curve: Float64Array, beatsPerSecond: number): InSteps<number> {
  const transform = createTransform(QUARTER_VALUES);
  const length = Math.floor(curve.length / 4);
  const fits: number[] = [];
  for (let quarter = 0; quarter < 4; quarter++) {
    yield;
    const part = curve.subarray(quarter * length, (quarter + 1) * length);
    const rhythm = rhythmOf(part, QUARTER_VALUES, transform);
    fits.push(Math.max(...[1, 2, 4].map((times) => fitAt(rhythm, times * beatsPerSecond))));
  }
  return fits.sort((a, b) => a - b)[1];
}

/** How strong a rhythm is, against the strongest one nearby. */
function fitAt(rhythm: Rhythm, perSecond: number): number {
  const nearby = Array.from({ length: NEARBY_STEPS + 1 }, (_, i) =>
    rhythm(perSecond * (1 + NEARBY * ((2 * i) / NEARBY_STEPS - 1))),
  );
  return rhythm(perSecond) / Math.max(...nearby, Number.EPSILON);
}

function likelihoodOf(tempo: number): number {
  return Math.exp(-0.5 * (Math.log2(tempo / USUAL.tempo) / USUAL.width) ** 2);
}

/** The candidate with the highest score. */
function best(
  count: number,
  candidate: (index: number) => number,
  scoreOf: (candidate: number) => number,
): number {
  let [winner, highest] = [candidate(0), -Infinity];
  for (let i = 0; i < count; i++) {
    const score = scoreOf(candidate(i));
    if (score > highest) [winner, highest] = [candidate(i), score];
  }
  return winner;
}

function meanOf(values: Float64Array): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
