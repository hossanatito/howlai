import { createBlock, type AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { toGain } from "../decibels";
import { createSincFilter } from "../sinc-filter";
import { SmoothedValue } from "../smoothing";

const DEFAULT_CEILING_DB = -1;
/** The limiter can miss up to 0.3 dB of what happens between samples, so it aims this much lower. */
const MARGIN_DB = 0.4;
const GLIDE_FRAMES = 480;
const LOOK_AHEAD_FRAMES = 240;
const RELEASE_FRAMES = SAMPLE_RATE / 10;

/** Sound is checked at four points per sample. Those in between are made from the samples around. */
const REACH_FRAMES = 24;
const [QUARTER, HALF, THREE_QUARTERS] = [0.25, 0.5, 0.75].map((fraction) =>
  createSincFilter({ fraction, reach: REACH_FRAMES, cutoff: 1, beta: 4 }),
);

/** How much later audio comes out than it went in. */
export const LIMITER_LATENCY_FRAMES = LOOK_AHEAD_FRAMES + REACH_FRAMES;

const HISTORY_FRAMES = 512;
const HISTORY_MASK = HISTORY_FRAMES - 1;
/** Room for the gains of the whole look-ahead. */
const GAINS_MASK = 255;

/**
 * Turns audio down just before it gets too loud, and lets go again slowly. All channels get the same
 * gain, so nothing moves from side to side. Audio that is quiet enough comes out untouched.
 */
export class Limiter {
  /** Holds everything twice in a row, so that any stretch of it can be read without wrapping. */
  private readonly history: AudioBlock;
  private readonly lowest = new SlidingMinimum(LOOK_AHEAD_FRAMES + 1);
  private readonly average = new MovingAverage(LOOK_AHEAD_FRAMES);
  private readonly ceiling: SmoothedValue;
  private lastLoud = -Infinity;
  private released = 1;
  private frame = 0;

  /** The true peak of what comes out stays below the ceiling. */
  constructor(channels: number, ceilingDb = DEFAULT_CEILING_DB) {
    this.history = createBlock(channels, 2 * HISTORY_FRAMES);
    this.ceiling = new SmoothedValue(toGain(ceilingDb - MARGIN_DB), GLIDE_FRAMES);
  }

  setCeiling(decibels: number): void {
    this.ceiling.setTarget(toGain(decibels - MARGIN_DB));
  }

  /** Works in place. What comes out went in `LIMITER_LATENCY_FRAMES` earlier. */
  process(block: AudioBlock, frames: number): void {
    const { history } = this;
    for (let i = 0; i < frames; i++, this.frame++) {
      const now = this.frame & HISTORY_MASK;
      for (let c = 0; c < block.length; c++) {
        history[c][now] = block[c][i];
        history[c][now + HISTORY_FRAMES] = block[c][i];
      }
      const gain = this.nextGain();
      const heard = (this.frame - LIMITER_LATENCY_FRAMES) & HISTORY_MASK;
      for (let c = 0; c < block.length; c++) block[c][i] = history[c][heard] * gain;
    }
  }

  reset(): void {
    for (const channel of this.history) channel.fill(0);
    this.lowest.reset();
    this.average.reset();
    this.ceiling.snap();
    this.lastLoud = -Infinity;
    this.released = 1;
    this.frame = 0;
  }

  private nextGain(): number {
    const ceiling = this.ceiling.next();
    const peak = this.peakAt(this.frame - REACH_FRAMES, ceiling);
    const lowest = this.lowest.next(peak > ceiling ? ceiling / peak : 1);
    this.released += (1 - this.released) / RELEASE_FRAMES;
    this.released = Math.min(this.released, lowest);
    // The average gets there in a straight line, which is gentle enough not to be heard.
    return this.average.next(this.released);
  }

  /**
   * The highest point from a frame up to the next one, in any channel. 0 if it is far below the
   * ceiling.
   */
  private peakAt(frame: number, ceiling: number): number {
    const first = (frame - REACH_FRAMES + 1) & HISTORY_MASK;
    const at = first + REACH_FRAMES - 1;
    // The curve between samples can only be too high if one of those next to it is high as well.
    for (const channel of this.history) {
      if (Math.abs(channel[at + 2]) >= ceiling / 2) this.lastLoud = frame + 2;
    }
    if (this.lastLoud < frame - 1) return 0;
    let peak = 0;
    for (const channel of this.history) {
      peak = Math.max(peak, Math.abs(channel[at]));
      let quarter = 0;
      let half = 0;
      let threeQuarters = 0;
      for (let tap = 0; tap < 2 * REACH_FRAMES; tap++) {
        const around = channel[first + tap];
        quarter += QUARTER[tap] * around;
        half += HALF[tap] * around;
        threeQuarters += THREE_QUARTERS[tap] * around;
      }
      peak = Math.max(peak, Math.abs(quarter), Math.abs(half), Math.abs(threeQuarters));
    }
    return peak;
  }
}

/** The lowest of the last few gains. */
class SlidingMinimum {
  /** Gains that can still become the lowest, each higher than the one before it. */
  private readonly gains = new Float64Array(GAINS_MASK + 1);
  private readonly times = new Float64Array(GAINS_MASK + 1);
  private first = 0;
  private end = 0;
  private time = 0;

  constructor(private readonly length: number) {}

  next(gain: number): number {
    const { gains, times, length } = this;
    if (this.first < this.end && times[this.first & GAINS_MASK] <= this.time - length) this.first++;
    while (this.first < this.end && gains[(this.end - 1) & GAINS_MASK] >= gain) this.end--;
    gains[this.end & GAINS_MASK] = gain;
    times[this.end & GAINS_MASK] = this.time;
    this.end++;
    this.time++;
    return gains[this.first & GAINS_MASK];
  }

  reset(): void {
    this.first = 0;
    this.end = 0;
    this.time = 0;
  }
}

class MovingAverage {
  private readonly values: Float64Array;
  private sum = 0;
  private at = 0;

  constructor(private readonly length: number) {
    this.values = new Float64Array(length);
    this.reset();
  }

  next(value: number): number {
    this.sum += value - this.values[this.at];
    this.values[this.at] = value;
    this.at = this.at + 1 === this.length ? 0 : this.at + 1;
    return this.sum / this.length;
  }

  /** Starts from an average of 1. */
  reset(): void {
    this.values.fill(1);
    this.sum = this.length;
    this.at = 0;
  }
}
