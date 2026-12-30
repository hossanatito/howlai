import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { sameValues, type ParamValues } from "../params";
import type { VoiceAnalysis } from "../voice/analysis";
import { HopGains } from "../voice/hop-gains";
import { gateCurve } from "./gate-curve";

/** Turns down the room between the words. */
export const gateEffect: ModuleDefinition = {
  type: "gate",
  name: "Gate",
  stage: "voice",
  params: {
    sensitivityDb: {
      kind: "number",
      label: "Sensitivity",
      min: 6,
      max: 24,
      default: 12,
      unit: "dB",
      step: 0.5,
    },
    depthDb: {
      kind: "number",
      label: "Depth",
      min: 0,
      max: 30,
      default: 18,
      unit: "dB",
      step: 0.5,
    },
  },
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: () => 0,
  create: ({ voice }) => new Gate(voice),
};

class Gate implements ModuleProcessor {
  private values: ParamValues = {};
  private readonly gains = new HopGains();

  constructor(private readonly voice: VoiceAnalysis) {}

  setParams(values: ParamValues): void {
    if (sameValues(values, this.values)) return;
    this.values = values;
    this.gains.change(
      gateCurve(this.voice, {
        sensitivityDb: Number(values.sensitivityDb),
        depthDb: Number(values.depthDb),
      }),
    );
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    this.gains.process(input, output, frames);
  }

  reset(frame: number): void {
    this.gains.reset(frame);
  }
}
