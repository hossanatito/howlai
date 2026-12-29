import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { sameValues, type ParamSpec, type ParamValues } from "../params";
import { designFilter, FilterRun, ringingFrames, type FilterCoefficients } from "./filter";

const FADE_FRAMES = 960;
/** A low cut this deep is off. */
const NO_CUT_HZ = 20;

const hz = (label: string, min: number, max: number, preset: number): ParamSpec => ({
  kind: "number",
  label,
  min,
  max,
  default: preset,
  unit: "Hz",
});
const gain = (label: string): ParamSpec => ({
  kind: "number",
  label,
  min: -12,
  max: 12,
  default: 0,
  unit: "dB",
});
const q = (label: string): ParamSpec => ({ kind: "number", label, min: 0.7, max: 8, default: 1 });

/** Shapes the tone: a low cut, a shelf at each end and two bells between them. */
export const eqEffect: ModuleDefinition = {
  type: "eq",
  stage: "sound",
  params: {
    lowCutHz: hz("Low cut", NO_CUT_HZ, 400, NO_CUT_HZ),
    lowShelfHz: hz("Low shelf", 50, 600, 150),
    lowShelfDb: gain("Low shelf gain"),
    bell1Hz: hz("Bell 1", 100, 6_000, 300),
    bell1Db: gain("Bell 1 gain"),
    bell1Q: q("Bell 1 Q"),
    bell2Hz: hz("Bell 2", 100, 6_000, 3_000),
    bell2Db: gain("Bell 2 gain"),
    bell2Q: q("Bell 2 Q"),
    highShelfHz: hz("High shelf", 1_500, 10_000, 8_000),
    highShelfDb: gain("High shelf gain"),
  },
  output: "same",
  latencyFrames: () => 0,
  tailFrames: (values) => Math.max(0, ...designBands(values).map(ringingFrames)),
  create: ({ inputChannels }) => new Eq(inputChannels),
};

/** Only the bands that do something, so a flat EQ changes nothing at all. */
function designBands(values: ParamValues): FilterCoefficients[] {
  const value = (name: string) => Number(values[name]);
  const lowCutHz = value("lowCutHz");
  const bands = [
    { shape: "lowShelf", hz: value("lowShelfHz"), db: value("lowShelfDb") },
    { shape: "bell", hz: value("bell1Hz"), db: value("bell1Db"), q: value("bell1Q") },
    { shape: "bell", hz: value("bell2Hz"), db: value("bell2Db"), q: value("bell2Q") },
    { shape: "highShelf", hz: value("highShelfHz"), db: value("highShelfDb") },
  ] as const;
  return [
    ...(lowCutHz > NO_CUT_HZ ? [designFilter({ shape: "lowCut", hz: lowCutHz })] : []),
    ...bands.filter(({ db }) => db !== 0).map(designFilter),
  ];
}

/** Changing the numbers of a running filter jolts it, so new settings get filters of their own. */
class Eq implements ModuleProcessor {
  private values: ParamValues = {};
  private current: FilterBank;
  /** Fades in over the current one. */
  private incoming: FilterBank | null = null;
  /** Set while another one is still fading in. */
  private waiting: FilterBank | null = null;
  private fadedFrames = 0;

  constructor(private readonly channels: number) {
    this.current = new FilterBank([], channels);
  }

  setParams(values: ParamValues): void {
    if (sameValues(values, this.values)) return;
    this.values = values;
    const bank = new FilterBank(designBands(values), this.channels);
    if (this.incoming) this.waiting = bank;
    else this.incoming = bank;
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      if (this.incoming) {
        this.fade(this.incoming, input, output, i);
        continue;
      }
      for (let c = 0; c < input.length; c++) output[c][i] = this.current.next(c, input[c][i]);
    }
  }

  reset(): void {
    this.current = this.waiting ?? this.incoming ?? this.current;
    this.current.reset();
    this.incoming = null;
    this.waiting = null;
    this.fadedFrames = 0;
  }

  private fade(incoming: FilterBank, input: AudioBlock, output: AudioBlock, i: number): void {
    this.fadedFrames++;
    const share = this.fadedFrames / FADE_FRAMES;
    for (let c = 0; c < input.length; c++) {
      const before = this.current.next(c, input[c][i]);
      output[c][i] = before + (incoming.next(c, input[c][i]) - before) * share;
    }
    if (this.fadedFrames < FADE_FRAMES) return;
    this.current = incoming;
    this.incoming = this.waiting;
    this.waiting = null;
    this.fadedFrames = 0;
  }
}

/** Filters one after the other, on every channel. */
class FilterBank {
  private readonly runs: readonly (readonly FilterRun[])[];

  constructor(filters: readonly FilterCoefficients[], channels: number) {
    this.runs = Array.from({ length: channels }, () =>
      filters.map((filter) => new FilterRun(filter)),
    );
  }

  next(channel: number, sample: number): number {
    let value = sample;
    for (const run of this.runs[channel]) value = run.next(value);
    return value;
  }

  reset(): void {
    for (const run of this.runs.flat()) run.reset();
  }
}
