import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { toGain } from "../decibels";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import type { ParamValues } from "../params";
import { randomAt } from "../random";
import { settle, shareFor, SmoothedValue } from "../smoothing";
import { FadingFilters } from "./fading-filters";
import { designFilter } from "./filter";
import { WanderingLine } from "./wandering-line";

/** Enough for the wobble to go both ways. */
const LATENCY_FRAMES = 240;
/** Long enough for the hiss to fade out. */
const TAIL_FRAMES = SAMPLE_RATE;

const GLIDE_FRAMES = 480;
/** A new wobble moves the sound, which bends its pitch. Slowly, that is not noticed. */
const WOBBLE_GLIDE_FRAMES = 9_600;

/** Just below half the sample rate, where the mirror tones begin. */
const HIGH_CUT = 0.45;
/** Filters and holding make the sound late by about this many of the held samples. */
const HELD_SAMPLES_LATE = 1.5;

/** The slow and the fast part of the wobble: how often it goes back and forth, and how far. */
const SLOW_HZ = 0.7;
const SLOW_REACH = 150;
const FAST_HZ = 6.3;
const FAST_REACH = 5;

/** How far below the voice the hiss is at its loudest. */
const LOUDEST_HISS_DB = -24;
/** How much of the way a simple filter at 6 kHz goes with every frame. */
const HISS_SHARE = 1 - Math.exp((-2 * Math.PI * 6_000) / SAMPLE_RATE);
/** The level of random numbers from -1 to 1 after that filter. */
const HISS_LEVEL = Math.sqrt(HISS_SHARE / (2 - HISS_SHARE) / 3);
const HISS_RISES = shareFor(5);
const HISS_FALLS = shareFor(100);

/** Makes a voice sound like an old sampler or a worn tape. */
export const loFiEffect: ModuleDefinition = {
  type: "lo-fi",
  stage: "sound",
  params: {
    rateHz: {
      kind: "number",
      label: "Sample rate",
      min: 4_000,
      max: SAMPLE_RATE,
      default: 16_000,
      unit: "Hz",
    },
    wobble: { kind: "number", label: "Wobble", min: 0, max: 100, default: 30, unit: "%" },
    noise: { kind: "number", label: "Noise", min: 0, max: 100, default: 20, unit: "%" },
  },
  output: () => "same",
  latencyFrames: () => LATENCY_FRAMES,
  tailFrames: () => TAIL_FRAMES,
  create: ({ inputChannels }) => new LoFi(inputChannels),
};

class LoFi implements ModuleProcessor {
  private readonly tapes: readonly WanderingLine[];
  private readonly filters: FadingFilters;
  /** The sample that every channel holds on to, and how loud it has been lately. */
  private readonly held: Float64Array;
  private readonly levels: Float64Array;

  private rateHz = 0;
  /** How much later the filters and the holding make the sound, in frames. */
  private readonly delay = new SmoothedValue(0, WOBBLE_GLIDE_FRAMES);
  private readonly wobble = new SmoothedValue(0, WOBBLE_GLIDE_FRAMES);
  private readonly loudness = new SmoothedValue(0, GLIDE_FRAMES);
  private hiss = 0;
  /** The number of the sample that is held. */
  private sample = NaN;
  /** The frame of the take that comes in next. */
  private position = 0;

  constructor(channels: number) {
    this.tapes = Array.from(
      { length: channels },
      () => new WanderingLine((frame) => this.latenessAt(frame)),
    );
    this.filters = new FadingFilters(channels);
    this.held = new Float64Array(channels);
    this.levels = new Float64Array(channels);
  }

  setParams(values: ParamValues): void {
    this.wobble.setTarget(Number(values.wobble) / 100);
    this.loudness.setTarget(
      (toGain(LOUDEST_HISS_DB) * (Number(values.noise) / 100) ** 2) / HISS_LEVEL,
    );
    if (values.rateHz === this.rateHz) return;
    this.rateHz = Number(values.rateHz);
    const isReduced = this.rateHz < SAMPLE_RATE;
    this.delay.setTarget(isReduced ? (HELD_SAMPLES_LATE * SAMPLE_RATE) / this.rateHz : 0);
    const highCut = designFilter({ shape: "highCut", hz: HIGH_CUT * this.rateHz });
    this.filters.change(isReduced ? [highCut, highCut] : []);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    const { filters, held, levels, tapes } = this;
    for (let i = 0; i < frames; i++) {
      filters.advance();
      this.delay.next();
      this.wobble.next();
      const loudness = this.loudness.next();
      this.hiss += HISS_SHARE * (randomAt(this.position) - this.hiss);
      const sample = Math.floor((this.position * this.rateHz) / SAMPLE_RATE);
      const isDue = sample !== this.sample;
      this.sample = sample;
      this.position++;
      for (let c = 0; c < input.length; c++) {
        const value = filters.next(c, tapes[c].next(input[c][i]));
        if (isDue) held[c] = value;
        const above = Math.abs(held[c]) - levels[c];
        levels[c] = settle(levels[c] + (above > 0 ? HISS_RISES : HISS_FALLS) * above);
        output[c][i] = held[c] + loudness * levels[c] * this.hiss;
      }
    }
  }

  reset(frame: number): void {
    for (const value of [this.delay, this.wobble, this.loudness]) value.snap();
    for (const tape of this.tapes) tape.reset(frame);
    this.filters.reset();
    this.held.fill(0);
    this.levels.fill(0);
    this.hiss = 0;
    this.sample = NaN;
    this.position = frame;
  }

  private latenessAt(frame: number): number {
    const turn = (2 * Math.PI * frame) / SAMPLE_RATE;
    const wobble = SLOW_REACH * Math.sin(SLOW_HZ * turn) + FAST_REACH * Math.sin(FAST_HZ * turn);
    return LATENCY_FRAMES - this.delay.value + this.wobble.value * wobble;
  }
}
