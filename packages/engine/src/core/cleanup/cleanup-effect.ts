import { createBlock, type AudioBlock } from "../audio";
import { toGain } from "../decibels";
import type { ModuleDefinition, ModuleProcessor, ProcessContext } from "../module";
import type { ParamValues } from "../params";
import { settle } from "../smoothing";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { BANDS, RealSpectrum, SPECTRUM_FRAMES, SPECTRUM_WINDOW } from "../voice/real-spectrum";

/** A new spectrum begins this often, always at the same frames of the take. */
const STEP_FRAMES = SPECTRUM_FRAMES / 4;
/** Every frame is part of four spectra, whose windows add up to two. */
const OVERLAP_GAIN = 0.5;

/** How much of the noise to take away. More than there is, as noise is louder at some moments. */
const TAKEN_FROM_PAUSES = 3;
/** Under a note, some noise is better than a hole in the voice. */
const TAKEN_FROM_NOTES = 1;
/** A note this close to the middle of a spectrum counts. */
const NOTE_REACH_HOPS = 3;

/** How much of itself the average power of a band keeps with every spectrum. */
const AVERAGE_KEEPS = 0.6;
/** How much of the way a gain goes down with every spectrum. It goes up at once, for consonants. */
const FALLING = 0.3;

/** Takes away the hiss of the room, also under the voice. */
export const cleanupEffect: ModuleDefinition = {
  type: "cleanup",
  name: "Noise cleanup",
  stage: "voice",
  params: {
    amount: { kind: "number", label: "Amount", min: 0, max: 18, default: 9, unit: "dB", step: 0.5 },
  },
  output: () => "same",
  latencyFrames: () => SPECTRUM_FRAMES,
  tailFrames: () => SPECTRUM_FRAMES,
  create: (context) => new Cleanup(context),
};

/** What is under way for one channel. A frame's place in the rings is its lowest bits. */
interface Lane {
  readonly heard: Float32Array;
  /** Precise enough that a take whose noise is left alone comes out exactly as it went in. */
  readonly cleaned: Float64Array;
  readonly spectrum: RealSpectrum;
}

const MASK = 2 * SPECTRUM_FRAMES - 1;

class Cleanup implements ModuleProcessor {
  private readonly lanes: readonly Lane[];
  private readonly pitch: Float32Array;
  /** The mean power of the room in every band, a little smoothed. Null if nobody knows. */
  private readonly noise: Float64Array | null;
  private readonly samples = new Float64Array(SPECTRUM_FRAMES);
  private readonly power = new Float64Array(BANDS);
  private readonly average = new Float64Array(BANDS);
  private readonly wanted = new Float64Array(BANDS);
  private readonly smoothed = new Float64Array(BANDS);
  private readonly gains = new Float64Array(BANDS).fill(1);
  /** Whether there is no average yet to go on from. */
  private isFresh = true;
  private lowestGain = 1;
  /** The frame of the take that comes in next. */
  private position = 0;

  constructor({ inputChannels, voice }: ProcessContext) {
    this.lanes = createBlock(inputChannels, MASK + 1).map((heard) => ({
      heard,
      cleaned: new Float64Array(MASK + 1),
      spectrum: new RealSpectrum(),
    }));
    this.pitch = voice.pitch;
    this.noise = voice.noise.length === BANDS ? new Float64Array(BANDS) : null;
    if (this.noise) smoothBands(Float64Array.from(voice.noise), this.noise);
  }

  setParams({ amount }: ParamValues): void {
    this.lowestGain = toGain(-Number(amount));
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let done = 0; done < frames;) {
      const untilStep = STEP_FRAMES - (this.position & (STEP_FRAMES - 1));
      const count = Math.min(frames - done, untilStep);
      this.pass(input, output, done, count);
      this.position += count;
      done += count;
      if (count === untilStep) this.cleanSpectrum(this.position - SPECTRUM_FRAMES);
    }
  }

  reset(frame: number): void {
    for (const { heard, cleaned } of this.lanes) {
      heard.fill(0);
      cleaned.fill(0);
    }
    this.startAfresh();
    this.position = frame;
  }

  private startAfresh(): void {
    this.isFresh = true;
    this.gains.fill(1);
  }

  /** Takes in some frames, and gives out those that all their spectra are done with. */
  private pass(input: AudioBlock, output: AudioBlock, from: number, count: number): void {
    this.lanes.forEach(({ heard, cleaned }, c) => {
      const source = input[c];
      const target = output[c];
      for (let i = 0; i < count; i++) {
        const frame = this.position + i;
        heard[frame & MASK] = source[from + i];
        const done = (frame - SPECTRUM_FRAMES) & MASK;
        target[from + i] = cleaned[done];
        cleaned[done] = 0;
      }
    });
  }

  private cleanSpectrum(start: number): void {
    // After a broken sample there is nothing to go on from.
    if (!this.isWhole(start)) {
      this.startAfresh();
      return;
    }
    const { lowestGain, noise } = this;
    if (!noise || lowestGain === 1) {
      this.startAfresh();
      for (const lane of this.lanes) this.addUnchanged(lane, start);
      return;
    }
    this.power.fill(0);
    for (const lane of this.lanes) this.analyse(lane, start);
    this.findGains(noise, this.isSungAt(start + SPECTRUM_FRAMES / 2));
    for (const lane of this.lanes) this.addCleaned(lane, start);
  }

  private isWhole(start: number): boolean {
    return this.lanes.every(({ heard }) => {
      let sum = 0;
      for (let i = 0; i < SPECTRUM_FRAMES; i++) sum += Math.abs(heard[(start + i) & MASK]);
      return sum < Infinity;
    });
  }

  private isSungAt(frame: number): boolean {
    const hop = Math.floor(frame / VOICE_HOP_FRAMES);
    for (let near = hop - NOTE_REACH_HOPS; near <= hop + NOTE_REACH_HOPS; near++) {
      if (this.pitch[near] > 0) return true;
    }
    return false;
  }

  private analyse({ heard, spectrum }: Lane, start: number): void {
    this.cut(heard, start);
    spectrum.analyse(this.samples);
    const { power } = this;
    const { real, imaginary } = spectrum;
    // All channels get the same gains, or a voice would wander from side to side.
    for (let band = 0; band < BANDS; band++) {
      const here = real[band] * real[band] + imaginary[band] * imaginary[band];
      if (here > power[band]) power[band] = here;
    }
  }

  private findGains(noise: Float64Array, isSung: boolean): void {
    const { average, gains, lowestGain, power, smoothed, wanted } = this;
    const share = isSung ? TAKEN_FROM_NOTES : TAKEN_FROM_PAUSES;
    const kept = this.isFresh ? 0 : AVERAGE_KEEPS;
    this.isFresh = false;
    for (let band = 0; band < BANDS; band++) {
      const mean = settle(kept * average[band] + (1 - kept) * power[band]);
      average[band] = mean;
      const level = mean > power[band] ? mean : power[band];
      const left = level - share * noise[band];
      const gain = left > 0 ? Math.sqrt(left / level) : 0;
      wanted[band] = gain > lowestGain ? gain : lowestGain;
    }
    smoothBands(wanted, smoothed);
    for (let band = 0; band < BANDS; band++) {
      const way = smoothed[band] - gains[band];
      gains[band] += way > 0 ? way : FALLING * way;
    }
  }

  private cut(heard: Float32Array, start: number): void {
    for (let i = 0; i < SPECTRUM_FRAMES; i++) {
      this.samples[i] = heard[(start + i) & MASK] * SPECTRUM_WINDOW[i];
    }
  }

  private addUnchanged({ heard, cleaned }: Lane, start: number): void {
    this.cut(heard, start);
    this.addSamples(cleaned, start);
  }

  private addCleaned({ cleaned, spectrum }: Lane, start: number): void {
    const { real, imaginary } = spectrum;
    const { gains } = this;
    for (let band = 0; band < BANDS; band++) {
      real[band] *= gains[band];
      imaginary[band] *= gains[band];
    }
    spectrum.synthesise(this.samples);
    this.addSamples(cleaned, start);
  }

  private addSamples(cleaned: Float64Array, start: number): void {
    for (let i = 0; i < SPECTRUM_FRAMES; i++) {
      cleaned[(start + i) & MASK] += OVERLAP_GAIN * SPECTRUM_WINDOW[i] * this.samples[i];
    }
  }
}

/** The mean of every band and its two neighbours. The first and the last have only one. */
function smoothBands(bands: Float64Array, smoothed: Float64Array): void {
  const last = BANDS - 1;
  for (let band = 1; band < last; band++) {
    smoothed[band] = (bands[band - 1] + bands[band] + bands[band + 1]) / 3;
  }
  smoothed[0] = (bands[0] + bands[1]) / 2;
  smoothed[last] = (bands[last - 1] + bands[last]) / 2;
}
