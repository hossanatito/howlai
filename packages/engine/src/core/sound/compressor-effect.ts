import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { percent, type ParamValues } from "../params";
import { settle, shareFor, SmoothedValue } from "../smoothing";

/** Around the threshold, the curve bends over this many dB. */
const KNEE_DB = 6;
/** A peak this loud comes out as loud as it was: that of a voice at its standard loudness. */
const KEPT_PEAK_DB = -10.5;
const GLIDE_FRAMES = 480;
const DB_PER_NEPER = 20 / Math.LN10;

/** Brings loud and quiet parts closer together. */
export const compressorEffect: ModuleDefinition = {
  type: "compressor",
  name: "Compressor",
  stage: "sound",
  params: {
    thresholdDb: {
      kind: "number",
      label: "Threshold",
      min: -40,
      max: 0,
      default: -22,
      unit: "dB",
      step: 0.5,
    },
    ratio: {
      kind: "number",
      label: "Ratio",
      min: 1,
      max: 20,
      default: 3,
      unit: ": 1",
      step: 0.1,
    },
    attackMs: {
      kind: "number",
      label: "Attack",
      min: 0.5,
      max: 100,
      default: 10,
      unit: "ms",
      step: 0.1,
      scale: "log",
    },
    releaseMs: {
      kind: "number",
      label: "Release",
      min: 20,
      max: 1_000,
      default: 120,
      unit: "ms",
      step: 1,
      scale: "log",
    },
    amount: percent("Amount", 100),
  },
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: () => 0,
  create: () => new Compressor(),
};

class Compressor implements ModuleProcessor {
  private readonly thresholdDb = new SmoothedValue(0, GLIDE_FRAMES);
  /** How much of every dB over the threshold is taken off. */
  private readonly slope = new SmoothedValue(0, GLIDE_FRAMES);
  private readonly amount = new SmoothedValue(1, GLIDE_FRAMES);
  private attack = 1;
  private release = 1;

  /** What the curve asks for, held at its peaks. */
  private heldDb = 0;
  /** What is taken off. */
  private reductionDb = 0;

  setParams(values: ParamValues): void {
    this.thresholdDb.setTarget(Number(values.thresholdDb));
    this.slope.setTarget(1 - 1 / Number(values.ratio));
    this.amount.setTarget(Number(values.amount) / 100);
    this.attack = shareFor(Number(values.attackMs));
    this.release = shareFor(Number(values.releaseMs));
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      let peak = 0;
      for (const channel of input) peak = Math.max(peak, Math.abs(channel[i]));
      const gain = 1 + this.amount.next() * (this.nextGain(peak) - 1);
      for (let c = 0; c < input.length; c++) output[c][i] = input[c][i] * gain;
    }
  }

  reset(): void {
    for (const value of [this.thresholdDb, this.slope, this.amount]) value.snap();
    this.heldDb = 0;
    this.reductionDb = 0;
  }

  private nextGain(peak: number): number {
    const thresholdDb = this.thresholdDb.next();
    const slope = this.slope.next();
    const wantedDb = curve(DB_PER_NEPER * Math.log(peak) - thresholdDb, slope);
    const fallenDb = this.heldDb + (wantedDb - this.heldDb) * this.release;
    this.heldDb = settle(Math.max(wantedDb, fallenDb));
    this.reductionDb = settle(this.reductionDb + (this.heldDb - this.reductionDb) * this.attack);
    const makeUpDb = curve(KEPT_PEAK_DB - thresholdDb, slope);
    return Math.exp((makeUpDb - this.reductionDb) / DB_PER_NEPER);
  }
}

/** What is taken off a level this far over the threshold, in dB. */
function curve(overDb: number, slope: number): number {
  if (overDb <= -KNEE_DB / 2) return 0;
  if (overDb >= KNEE_DB / 2) return slope * overDb;
  return (slope * (overDb + KNEE_DB / 2) ** 2) / (2 * KNEE_DB);
}
