import type { FrameSource } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { STUDY_STEP_FRAMES, VOICE_HOP_FRAMES } from "./analysis";
import { sungRuns } from "./pitch-path";

/** How far a pulse may lie from where the pitch puts it, as a part of a period. */
const REACH = 0.12;
/** What a pulse at the very end of that reach loses against one in the right place. */
const DISTANCE_PRICE = 0.1;
/** A run is followed from its loudest pulse near the start. */
const START_FRAMES = SAMPLE_RATE / 10;

const TAPE_FRAMES = 65_536;
/** More than the longest period and a half, which is as far back as anything looks. */
const MARGIN_FRAMES = 2_048;
/** Digital silence, for sums of squares. */
const SILENCE = 1e-18;

/** The search first takes steps this large, then looks at every frame around the best one. */
const SEARCH_STEP = 4;
/** Marks lie on this many places per frame, so that adding them up leaves no rounding errors. */
const PLACES_PER_FRAME = 65_536;
/** Every second sample is enough to tell pulses apart, and twice as fast. */
const COMPARE_STEP = 2;

/**
 * Marks every pulse of the voice, one per period. Within a sung run each pulse is where the sound is
 * most like the last pulse, so all marks sit at the same point of their period.
 */
export function* findPulses(
  source: FrameSource,
  pitch: Float32Array,
): Generator<number, Float64Array, void> {
  const tape = new Tape(source);
  const pulses = [-VOICE_HOP_FRAMES];
  /** Fills up to a frame with evenly spaced pulses. */
  const restUntil = (frame: number) => {
    let last = pulses[pulses.length - 1];
    while (frame - last > 1.5 * VOICE_HOP_FRAMES) pulses.push((last += VOICE_HOP_FRAMES));
  };

  let reported = 0;
  for (const [firstHop, endHop] of sungRuns(pitch)) {
    const start = (firstHop - 0.5) * VOICE_HOP_FRAMES;
    const end = Math.min(source.frames, (endHop - 0.5) * VOICE_HOP_FRAMES);
    const periodAt = (frame: number) => {
      const hop = Math.round(frame / VOICE_HOP_FRAMES);
      return SAMPLE_RATE / pitch[Math.min(endHop - 1, Math.max(firstHop, hop))];
    };

    const loudest = tape.findLoudest(start, Math.min(end, start + START_FRAMES));
    const earlier: number[] = [];
    for (let at = loudest; at - periodAt(at) >= start;) {
      at = findNeighbour(tape, at, -periodAt(at));
      earlier.push(at);
    }
    const first = earlier.at(-1) ?? loudest;
    restUntil(first);
    pulses.push(...earlier.reverse(), loudest);
    for (let at = loudest; at + periodAt(at) < end;) {
      at = findNeighbour(tape, at, periodAt(at));
      pulses.push(at);
      if (at - reported >= STUDY_STEP_FRAMES) yield (reported = at) / source.frames;
    }
  }
  restUntil(source.frames + 2 * VOICE_HOP_FRAMES);
  yield 1;
  return Float64Array.from(pulses);
}

/**
 * Finds the pulse one period after another, or before it if `period` is negative. Few periods are a
 * whole number of frames, so it is found to a part of a frame. Otherwise the marks would slowly drift
 * away from their point of the period, and the voice would come out at a slightly wrong pitch.
 */
function findNeighbour(tape: Tape, pulse: number, period: number): number {
  const origin = Math.round(pulse);
  const half = Math.round(Math.abs(period) / 2);
  const reach = Math.round(Math.abs(period) * REACH);
  const guess = Math.round(origin + period);
  const { samples, start } = tape.cue(Math.min(origin, guess - reach) - half - 2);
  const likenessAt = (offset: number) =>
    compare(samples, origin - start, guess + offset - start, half);

  let found = 0;
  let best = -Infinity;
  const search = (from: number, to: number, step: number) => {
    for (let offset = from; offset <= to; offset += step) {
      const score = likenessAt(offset) - DISTANCE_PRICE * (offset / reach) ** 2;
      if (score > best) {
        best = score;
        found = offset;
      }
    }
  };
  search(-reach, reach, SEARCH_STEP);
  search(Math.max(-reach, found - SEARCH_STEP + 1), Math.min(reach, found + SEARCH_STEP - 1), 1);
  // The price of the distance can hold the search back one frame short of the peak.
  const before = likenessAt(found - 1);
  const after = likenessAt(found + 1);
  if (Math.max(before, after) > likenessAt(found)) found += after > before ? 1 : -1;
  const between = peakBetween(likenessAt(found - 1), likenessAt(found), likenessAt(found + 1));
  const lag = guess + found + between - origin;
  return pulse + Math.round(lag * PLACES_PER_FRAME) / PLACES_PER_FRAME;
}

/** Where a curve through three neighbouring values peaks, from -0.5 to 0.5 around the middle one. */
function peakBetween(before: number, middle: number, after: number): number {
  const bend = before - 2 * middle + after;
  if (middle < before || middle < after || bend === 0) return 0;
  return (0.5 * (before - after)) / bend;
}

/** How alike the sound around two samples is, from -1 to 1. */
function compare(samples: Float32Array, a: number, b: number, half: number): number {
  let product = 0;
  let energyA = 0;
  let energyB = 0;
  for (let i = -half; i < half; i += COMPARE_STEP) {
    const valueA = samples[a + i];
    const valueB = samples[b + i];
    product += valueA * valueB;
    energyA += valueA * valueA;
    energyB += valueB * valueB;
  }
  return product / Math.sqrt(energyA * energyB + SILENCE);
}

/** Holds a few seconds of a vocal in memory and moves along as it is read. */
class Tape {
  readonly samples = new Float32Array(TAPE_FRAMES);
  /** The frame that the first sample stands for. */
  start = -Infinity;

  constructor(private readonly source: FrameSource) {}

  /** Makes sure that `from`, and at least twice the margin after it, can be read. */
  cue(from: number): this {
    const isLoaded = from >= this.start && from + 2 * MARGIN_FRAMES <= this.start + TAPE_FRAMES;
    if (!isLoaded) this.load(from);
    return this;
  }

  findLoudest(from: number, to: number): number {
    this.load(from);
    let loudest = from;
    for (let frame = from; frame < to; frame++) {
      if (this.levelAt(frame) > this.levelAt(loudest)) loudest = frame;
    }
    return loudest;
  }

  private levelAt(frame: number): number {
    return Math.abs(this.samples[frame - this.start]);
  }

  private load(from: number): void {
    this.start = from - MARGIN_FRAMES;
    this.source.read(this.start, [this.samples], TAPE_FRAMES);
  }
}
