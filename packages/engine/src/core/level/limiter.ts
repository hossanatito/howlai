import { createBlock, type AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { toGain } from "../decibels";
import { createSincFilter } from "../sinc-filter";

/**
 * -1.4 dB. The limiter can miss up to 0.3 dB of what happens between samples, so this keeps the true
 * peak below -1 dB.
 */
const CEILING = toGain(-1.4);
const LOOK_AHEAD_FRAMES = 240;
const RELEASE_FRAMES = SAMPLE_RATE / 10;

/** Sound is checked at this many points per sample, each made from the samples on both sides. */
const POINTS_PER_SAMPLE = 4;
const REACH_FRAMES = 24;
const POINT_FILTERS = Array.from({ length: POINTS_PER_SAMPLE - 1 }, (_, i) =>
  createSincFilter({
    fraction: (i + 1) / POINTS_PER_SAMPLE,
    reach: REACH_FRAMES,
    cutoff: 1,
    beta: 4,
  }),
);

/** How much later audio comes out than it went in. */
export const LIMITER_LATENCY_FRAMES = LOOK_AHEAD_FRAMES + REACH_FRAMES;

const HISTORY_FRAMES = 512;
const HISTORY_MASK = HISTORY_FRAMES - 1;

/**
 * Turns audio down just before it gets too loud, and lets go again slowly. All channels get the same
 * gain, so nothing moves from side to side. Audio that is quiet enough comes out untouched.
 */
export class Limiter {
  private readonly history: AudioBlock;
  private readonly lowest = new SlidingMinimum(LOOK_AHEAD_FRAMES + 1);
  private readonly average = new MovingAverage(LOOK_AHEAD_FRAMES);
  private released = 1;
  private frame = 0;

  constructor(channels: number) {
    this.history = createBlock(channels, HISTORY_FRAMES);
  }

  /** Works in place. What comes out went in `LIMITER_LATENCY_FRAMES` earlier. */
  process(block: AudioBlock, frames: number): void {
    const { history } = this;
    for (let i = 0; i < frames; i++, this.frame++) {
      for (let c = 0; c < block.length; c++) history[c][this.frame & HISTORY_MASK] = block[c][i];
      const gain = this.nextGain();
      const heard = (this.frame - LIMITER_LATENCY_FRAMES) & HISTORY_MASK;
      for (let c = 0; c < block.length; c++) block[c][i] = history[c][heard] * gain;
    }
  }

  reset(): void {
    for (const channel of this.history) channel.fill(0);
    this.lowest.reset();
    this.average.reset();
    this.released = 1;
    this.frame = 0;
  }

  private nextGain(): number {
    const peak = this.peakAt(this.frame - REACH_FRAMES);
    const lowest = this.lowest.next(peak > CEILING ? CEILING / peak : 1);
    this.released += (1 - this.released) / RELEASE_FRAMES;
    this.released = Math.min(this.released, lowest);
    // The average gets there in a straight line, which is gentle enough not to be heard.
    return this.average.next(this.released);
  }

  /** The highest point from a frame up to the next one, in any channel. */
  private peakAt(frame: number): number {
    let peak = 0;
    for (const channel of this.history) {
      const sample = Math.abs(channel[frame & HISTORY_MASK]);
      peak = Math.max(peak, sample);
      // The curve between samples can only be too high if one of those next to it is high as well.
      const nearby = Math.max(
        sample,
        Math.abs(channel[(frame - 1) & HISTORY_MASK]),
        Math.abs(channel[(frame + 1) & HISTORY_MASK]),
        Math.abs(channel[(frame + 2) & HISTORY_MASK]),
      );
      if (nearby < CEILING / 2) continue;
      for (const filter of POINT_FILTERS) {
        let value = 0;
        for (let tap = 0; tap < filter.length; tap++) {
          value += filter[tap] * channel[(frame - REACH_FRAMES + 1 + tap) & HISTORY_MASK];
        }
        peak = Math.max(peak, Math.abs(value));
      }
    }
    return peak;
  }
}

/** The lowest of the last few gains. */
class SlidingMinimum {
  /** Gains that can still become the lowest, each higher than the one before it. */
  private readonly gains: Float64Array;
  private readonly times: Float64Array;
  private first = 0;
  private end = 0;
  private time = 0;

  constructor(private readonly length: number) {
    this.gains = new Float64Array(length);
    this.times = new Float64Array(length);
  }

  next(gain: number): number {
    const { gains, times, length } = this;
    if (this.first < this.end && times[this.first % length] <= this.time - length) this.first++;
    while (this.first < this.end && gains[(this.end - 1) % length] >= gain) this.end--;
    gains[this.end % length] = gain;
    times[this.end % length] = this.time;
    this.end++;
    this.time++;
    return gains[this.first % length];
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
    this.at = (this.at + 1) % this.length;
    return this.sum / this.length;
  }

  /** Starts from an average of 1. */
  reset(): void {
    this.values.fill(1);
    this.sum = this.length;
    this.at = 0;
  }
}
