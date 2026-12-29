import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { sameValues, type ParamSpec, type ParamValues } from "../params";
import { FadingFilters } from "./fading-filters";
import { designFilter, ringingFrames, type FilterCoefficients } from "./filter";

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
  output: () => "same",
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

class Eq implements ModuleProcessor {
  private values: ParamValues = {};
  private readonly filters: FadingFilters;

  constructor(channels: number) {
    this.filters = new FadingFilters(channels);
  }

  setParams(values: ParamValues): void {
    if (sameValues(values, this.values)) return;
    this.values = values;
    this.filters.change(designBands(values));
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      this.filters.advance();
      for (let c = 0; c < input.length; c++) output[c][i] = this.filters.next(c, input[c][i]);
    }
  }

  reset(): void {
    this.filters.reset();
  }
}
