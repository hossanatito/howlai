import { SAMPLE_RATE } from "../constants";
import { VOICE_HOP_FRAMES } from "./analysis";
import { FFT_SIZE, transform } from "./fft";

export const LOWEST_PITCH_HZ = 60;
export const HIGHEST_PITCH_HZ = 1_100;
/** How many likely pitches are kept for every hop. */
export const PITCHES_PER_HOP = 12;

/** Listening happens at 12 kHz: plenty for the pitch, and 4 times less work. */
const STEP = 4;
const RATE = SAMPLE_RATE / STEP;
const HOP = VOICE_HOP_FRAMES / STEP;
const CUTOFF_HZ = 4_500;
/** Frames the low-pass filter reaches to each side. */
const FILTER_REACH = 31;

/** The stretch of voice that is compared with itself: 25 ms. */
const WINDOW = 300;
const SHORTEST_LAG = Math.floor(RATE / HIGHEST_PITCH_HZ);
const LONGEST_LAG = RATE / LOWEST_PITCH_HZ;
const MIN_FIT = 0.3;
/**
 * A voice that repeats itself after one period also does so after two or three. This price per octave
 * makes the highest of equals win, so that it is never crowded out by the others.
 */
const LOW_PITCH_PRICE = 0.02;

/** Peaks are placed between whole lags, in steps this fine. */
const STEPS_PER_LAG = 64;
/** Lags to each side of a peak that help to place it. */
const PEAK_REACH = 8;

/** Everything needed for one hop: the window, and as much again as it moves by the longest lag. */
const STRETCH = WINDOW + LONGEST_LAG + PEAK_REACH + 1;
/** At this lag, which is 300 Hz, the window and what it is compared with lie evenly around the hop. */
const CENTRED_LAG = 40;
const BEFORE_HOP = (WINDOW + CENTRED_LAG) / 2;
const AFTER_HOP = STRETCH - BEFORE_HOP - 1;

/** A power of two, so that positions wrap around with a mask. */
const HISTORY = 1_024;
const MAX_BLOCK = 4_096;
/** Digital silence, for sums of squares. */
const SILENCE = 1e-12;

const LOW_PASS = Float64Array.from({ length: 2 * FILTER_REACH + 1 }, (_, i) => {
  const offset = i - FILTER_REACH;
  return (
    ((2 * CUTOFF_HZ) / SAMPLE_RATE) *
    sinc(((2 * CUTOFF_HZ) / SAMPLE_RATE) * offset) *
    hann(offset / (FILTER_REACH + 1))
  );
});

/** For every step from one lag before a peak to one lag after it: the weights of the lags around it. */
const BETWEEN_LAGS = Array.from({ length: 2 * STEPS_PER_LAG + 1 }, (_, step) =>
  Float64Array.from({ length: 2 * PEAK_REACH + 1 }, (_, i) => {
    const distance = step / STEPS_PER_LAG - 1 - (i - PEAK_REACH);
    return sinc(distance) * hann(distance / (PEAK_REACH + 2));
  }),
);

/** The likely pitches of every hop, best first. `findPitch` picks the right ones. */
export interface HeardPitches {
  readonly hops: number;
  /** `PITCHES_PER_HOP` frequencies in Hz for each hop. 0 means there was no other. */
  readonly frequencies: Float32Array;
  /** How plausible each frequency is. The best possible is 1. */
  readonly scores: Float32Array;
  /** How loud each hop is, in dB. */
  readonly levels: Float32Array;
}

/**
 * Works out, while a vocal comes in, which pitches it could have at every hop. A voice repeats itself
 * once per period, so it is compared with itself at every lag that could be one.
 */
export class PitchListener {
  /** The end of what came in before, then the current block. */
  private readonly input = new Float32Array(2 * FILTER_REACH + MAX_BLOCK);
  private framesIn = 0;

  private readonly history = new Float32Array(HISTORY);
  private samples = 0;

  private hops = 0;
  private frequencies = new Float32Array(1_024 * PITCHES_PER_HOP);
  private scores = new Float32Array(1_024 * PITCHES_PER_HOP);
  private levels = new Float32Array(1_024);

  private readonly stretch = new Float64Array(STRETCH);
  private readonly real = new Float64Array(FFT_SIZE);
  private readonly imaginary = new Float64Array(FFT_SIZE);
  private readonly likeness = new Float64Array(LONGEST_LAG + PEAK_REACH + 1);

  add(input: Float32Array, frames: number): void {
    for (let done = 0; done < frames; done += MAX_BLOCK) {
      this.addBlock(input.subarray(done, Math.min(frames, done + MAX_BLOCK)));
    }
  }

  /** Call this once, after everything has been added. */
  finish(): HeardPitches {
    const hops = Math.ceil(this.framesIn / VOICE_HOP_FRAMES);
    const silence = new Float32Array(MAX_BLOCK);
    while (this.hops < hops) this.addBlock(silence);
    return {
      hops,
      frequencies: this.frequencies.subarray(0, hops * PITCHES_PER_HOP),
      scores: this.scores.subarray(0, hops * PITCHES_PER_HOP),
      levels: this.levels.subarray(0, hops),
    };
  }

  private addBlock(block: Float32Array): void {
    const kept = 2 * FILTER_REACH;
    this.input.set(block, kept);
    this.framesIn += block.length;
    /** The frame that the start of `input` stands for. */
    const start = this.framesIn - block.length - kept;
    for (;;) {
      const first = this.samples * STEP - FILTER_REACH - start;
      if (first + LOW_PASS.length > kept + block.length) break;
      let sample = 0;
      for (let i = 0; i < LOW_PASS.length; i++) sample += LOW_PASS[i] * this.input[first + i];
      this.addSample(sample);
    }
    this.input.copyWithin(0, block.length, block.length + kept);
  }

  private addSample(sample: number): void {
    this.history[this.samples & (HISTORY - 1)] = sample;
    if (this.samples === this.hops * HOP + AFTER_HOP) this.listen();
    this.samples++;
  }

  private listen(): void {
    if (this.hops === this.levels.length) this.grow();
    const energy = this.fillStretch();
    this.levels[this.hops] = 10 * Math.log10(energy / WINDOW + SILENCE);
    this.compareWithItself(energy);
    this.keepBestPeaks();
    this.hops++;
  }

  private grow(): void {
    this.frequencies = doubled(this.frequencies);
    this.scores = doubled(this.scores);
    this.levels = doubled(this.levels);
  }

  /** Lays out the audio around the hop, without its mean. Returns the energy of the window. */
  private fillStretch(): number {
    const { stretch, history } = this;
    const start = this.hops * HOP - BEFORE_HOP;
    let sum = 0;
    for (let i = 0; i < STRETCH; i++) {
      stretch[i] = history[(start + i) & (HISTORY - 1)];
      sum += stretch[i];
    }
    const mean = sum / STRETCH;
    let energy = 0;
    for (let i = 0; i < STRETCH; i++) {
      stretch[i] -= mean;
      if (i < WINDOW) energy += stretch[i] ** 2;
    }
    return energy;
  }

  /**
   * Fills in how alike the window and the stretch are at every lag, from -1 to 1. The window goes in
   * as the real part of one transform and the stretch as the imaginary part.
   */
  private compareWithItself(windowEnergy: number): void {
    const { stretch, real, imaginary, likeness } = this;
    real.fill(0);
    imaginary.fill(0);
    imaginary.set(stretch);
    for (let i = 0; i < WINDOW; i++) real[i] = stretch[i];
    transform(real, imaginary);
    for (let k = 0; k <= FFT_SIZE / 2; k++) {
      const mirror = (FFT_SIZE - k) % FFT_SIZE;
      const windowReal = (real[k] + real[mirror]) / 2;
      const windowImaginary = (imaginary[k] - imaginary[mirror]) / 2;
      const stretchReal = (imaginary[k] + imaginary[mirror]) / 2;
      const stretchImaginary = (real[mirror] - real[k]) / 2;
      const productReal = windowReal * stretchReal + windowImaginary * stretchImaginary;
      const productImaginary = windowImaginary * stretchReal - windowReal * stretchImaginary;
      real[k] = productReal;
      imaginary[k] = productImaginary;
      real[mirror] = productReal;
      imaginary[mirror] = -productImaginary;
    }
    transform(real, imaginary);

    let energy = windowEnergy;
    for (let lag = 0; lag < likeness.length; lag++) {
      likeness[lag] = real[lag] / FFT_SIZE / Math.sqrt(windowEnergy * energy + SILENCE);
      energy += stretch[lag + WINDOW] ** 2 - stretch[lag] ** 2;
    }
  }

  private keepBestPeaks(): void {
    const { likeness } = this;
    for (let lag = SHORTEST_LAG; lag <= LONGEST_LAG; lag++) {
      const [before, here, after] = [likeness[lag - 1], likeness[lag], likeness[lag + 1]];
      if (here > MIN_FIT && here > before && here >= after) this.keepPeak(lag);
    }
  }

  /** Finds the top of a peak between whole lags, by climbing in ever smaller steps. */
  private keepPeak(lag: number): void {
    let step = STEPS_PER_LAG;
    let fit = this.likenessBetween(lag, step);
    for (let stride = STEPS_PER_LAG / 2; stride >= 1; stride /= 2) {
      const below = this.likenessBetween(lag, step - stride);
      const above = this.likenessBetween(lag, step + stride);
      if (Math.max(below, above) <= fit) continue;
      step += above > below ? stride : -stride;
      fit = Math.max(below, above);
    }
    const frequency = RATE / (lag + step / STEPS_PER_LAG - 1);
    if (frequency >= LOWEST_PITCH_HZ && frequency <= HIGHEST_PITCH_HZ) {
      const price = LOW_PITCH_PRICE * Math.log2(HIGHEST_PITCH_HZ / frequency);
      this.keepPitch(frequency, Math.min(1, fit) - price);
    }
  }

  /** `step` counts from one lag before `lag`. */
  private likenessBetween(lag: number, step: number): number {
    const weights = BETWEEN_LAGS[step];
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += weights[i] * this.likeness[Math.abs(lag - PEAK_REACH + i)];
    }
    return sum;
  }

  /** Slots a pitch in among the best of this hop, and drops the worst. */
  private keepPitch(frequency: number, score: number): void {
    const { frequencies, scores } = this;
    const first = this.hops * PITCHES_PER_HOP;
    let slot = first + PITCHES_PER_HOP;
    while (slot > first && scores[slot - 1] < score) slot--;
    if (slot === first + PITCHES_PER_HOP) return;
    frequencies.copyWithin(slot + 1, slot, first + PITCHES_PER_HOP - 1);
    scores.copyWithin(slot + 1, slot, first + PITCHES_PER_HOP - 1);
    frequencies[slot] = frequency;
    scores[slot] = score;
  }
}

function doubled(values: Float32Array): Float32Array<ArrayBuffer> {
  const larger = new Float32Array(values.length * 2);
  larger.set(values);
  return larger;
}

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

/** 1 in the middle, 0 at -1 and 1. */
function hann(x: number): number {
  return 0.5 + 0.5 * Math.cos(Math.PI * x);
}
