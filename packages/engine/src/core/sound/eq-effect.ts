import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { hertz, sameValues, type ParamSpec, type ParamValues } from "../params";
import { FadingFilters } from "./fading-filters";
import { designFilter, ringingFrames, type FilterCoefficients } from "./filter";

/** A low cut this deep is off. */
const NO_CUT_HZ = 20;

const gain = (group: string): ParamSpec => ({
  kind: "number",
  label: "Gain",
  group,
  min: -12,
  max: 12,
  default: 0,
  unit: "dB",
  step: 0.5,
});
const sharpness = (group: string): ParamSpec => ({
  kind: "number",
  label: "Sharpness",
  group,
  min: 0.7,
  max: 8,
  default: 1,
  step: 0.05,
});

/** Shapes the tone: a low cut, a shelf at each end and two bells between them. */
export const eqEffect: ModuleDefinition = {
  type: "eq",
  name: "EQ",
  stage: "sound",
  params: {
    lowCutHz: hertz("Frequency", [NO_CUT_HZ, 400], NO_CUT_HZ, "Low cut"),
    lowShelfHz: hertz("Frequency", [50, 600], 150, "Low shelf"),
    lowShelfDb: gain("Low shelf"),
    bell1Hz: hertz("Frequency", [100, 6_000], 300, "Bell 1"),
    bell1Db: gain("Bell 1"),
    bell1Q: sharpness("Bell 1"),
    bell2Hz: hertz("Frequency", [100, 6_000], 3_000, "Bell 2"),
    bell2Db: gain("Bell 2"),
    bell2Q: sharpness("Bell 2"),
    highShelfHz: hertz("Frequency", [1_500, 10_000], 8_000, "High shelf"),
    highShelfDb: gain("High shelf"),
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
    for (let c = 0; c < input.length; c++) {
      if (output[c] !== input[c]) output[c].set(input[c].subarray(0, frames));
    }
    this.filters.process(output, frames);
  }

  reset(): void {
    this.filters.reset();
  }
}
