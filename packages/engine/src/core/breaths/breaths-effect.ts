import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { sameValues, type ParamValues } from "../params";
import type { VoiceAnalysis } from "../voice/analysis";
import { HopGains } from "../voice/hop-gains";
import { breathCurve } from "./breath-curve";

/** Makes breaths quieter. */
export const breathsEffect: ModuleDefinition = {
  type: "breaths",
  name: "Breaths",
  stage: "voice",
  params: {
    turnDownDb: {
      kind: "number",
      label: "Turn down",
      min: 0,
      max: 24,
      default: 12,
      unit: "dB",
      step: 0.5,
    },
  },
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: () => 0,
  create: ({ voice }) => new Breaths(voice),
};

class Breaths implements ModuleProcessor {
  private values: ParamValues = {};
  private readonly gains = new HopGains();

  constructor(private readonly voice: VoiceAnalysis) {}

  setParams(values: ParamValues): void {
    if (sameValues(values, this.values)) return;
    this.values = values;
    this.gains.change(breathCurve(this.voice, Number(values.turnDownDb)));
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    this.gains.process(input, output, frames);
  }

  reset(frame: number): void {
    this.gains.reset(frame);
  }
}
