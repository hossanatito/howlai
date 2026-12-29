import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import type { ParamValues } from "../params";
import { settle, shareFor, SmoothedValue } from "../smoothing";

const DEEPEST_DB = 12;
/** The highs are an "s" once they come this close to the whole sound, and fully one 6 dB later. */
const FIRST_S_DB = -9;
const FULL_S_DB = -3;
const FIRST_S_SHARE = 10 ** (FIRST_S_DB / 10);
/** Highs with less energy than this are left alone. */
const FAINT = 1e-6;
/** Nothing is done about less than this. */
const UNTOUCHED = 1e-4;

const GLIDE_FRAMES = 480;
const TAIL_FRAMES = 480;
const NEPERS_PER_DB = Math.LN10 / 20;
const DB_PER_LOG_ENERGY = 10 / Math.LN10;

const ENERGY_RISE = shareFor(1);
const ENERGY_FALL = shareFor(5);
const TAMING_RISE = shareFor(1);
const TAMING_FALL = shareFor(40);

/** Makes every "s" softer, and only that. */
export const deEsserEffect: ModuleDefinition = {
  type: "de-esser",
  stage: "sound",
  params: {
    amount: { kind: "number", label: "Amount", min: 0, max: 100, default: 50, unit: "%" },
    hz: { kind: "number", label: "Frequency", min: 4_000, max: 9_000, default: 5_500, unit: "Hz" },
  },
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: () => TAIL_FRAMES,
  create: ({ inputChannels }) => new DeEsser(inputChannels),
};

/**
 * Compares the energy of the highs with that of the whole sound. In a vowel, the highs have next to
 * none of it, in an "s" nearly all. How loud the singer is makes no difference.
 */
class DeEsser implements ModuleProcessor {
  private readonly splits: readonly Split[];
  private readonly depthDb = new SmoothedValue(0, GLIDE_FRAMES);
  private readonly bend = new SmoothedValue(bendOf(5_500), GLIDE_FRAMES);

  private highEnergy = 0;
  private energy = 0;
  /** From 0 in a vowel to 1 in an "s". */
  private taming = 0;

  constructor(channels: number) {
    this.splits = Array.from({ length: channels }, () => new Split());
  }

  setParams(values: ParamValues): void {
    this.depthDb.setTarget((DEEPEST_DB * Number(values.amount)) / 100);
    this.bend.setTarget(bendOf(Number(values.hz)));
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      const bend = this.bend.next();
      let highPeak = 0;
      let peak = 0;
      for (let c = 0; c < input.length; c++) {
        const split = this.splits[c];
        split.next(input[c][i], bend);
        highPeak = Math.max(highPeak, split.high * split.high);
        peak = Math.max(peak, input[c][i] * input[c][i]);
      }
      this.listen(highPeak, peak);
      const depth = this.depthDb.next() * this.taming;
      // The band around the frequency goes down by half as much, which makes this a shelf.
      const bandGain = depth > UNTOUCHED ? Math.exp((-depth / 2) * NEPERS_PER_DB) : 1;
      for (let c = 0; c < input.length; c++) {
        output[c][i] = this.splits[c].mix(bandGain, bandGain * bandGain);
      }
    }
  }

  reset(): void {
    for (const split of this.splits) split.reset();
    this.depthDb.snap();
    this.bend.snap();
    this.highEnergy = 0;
    this.energy = 0;
    this.taming = 0;
  }

  private listen(highPeak: number, peak: number): void {
    this.highEnergy = follow(this.highEnergy, highPeak, ENERGY_RISE, ENERGY_FALL);
    this.energy = follow(this.energy, peak, ENERGY_RISE, ENERGY_FALL);
    let wanted = 0;
    if (this.highEnergy > FAINT && this.highEnergy > FIRST_S_SHARE * this.energy) {
      const shareDb = DB_PER_LOG_ENERGY * Math.log(this.highEnergy / this.energy);
      wanted = Math.min(1, (shareDb - FIRST_S_DB) / (FULL_S_DB - FIRST_S_DB));
    }
    this.taming = follow(this.taming, wanted, TAMING_RISE, TAMING_FALL);
  }
}

/** Splits a sound into lows, highs and the band between them. Their sum is the sound itself. */
class Split {
  high = 0;
  private low = 0;
  private band = 0;
  private first = 0;
  private second = 0;

  /** A state variable filter: its frequency can change with every sample. */
  next(sample: number, bend: number): void {
    const rest = sample - this.second;
    const band = (this.first + bend * rest) / (1 + bend * (bend + Math.SQRT2));
    this.low = this.second + bend * band;
    this.first = settle(2 * band - this.first);
    this.second = settle(2 * this.low - this.second);
    this.band = Math.SQRT2 * band;
    this.high = sample - this.band - this.low;
  }

  mix(bandGain: number, highGain: number): number {
    return this.low + bandGain * this.band + highGain * this.high;
  }

  reset(): void {
    this.first = 0;
    this.second = 0;
  }
}

/** Where the filter splits, in the form it needs. */
function bendOf(hz: number): number {
  return Math.tan((Math.PI * hz) / SAMPLE_RATE);
}

function follow(value: number, target: number, rise: number, fall: number): number {
  return settle(value + (target - value) * (target > value ? rise : fall));
}
