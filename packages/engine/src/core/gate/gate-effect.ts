import type { AudioBlock } from "../audio";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { sameValues, type ParamValues } from "../params";
import { SmoothedValue } from "../smoothing";
import { VOICE_HOP_FRAMES, type VoiceAnalysis } from "../voice/analysis";
import { gateCurve } from "./gate-curve";

const GLIDE_FRAMES = 480;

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
  private gains: Float32Array = new Float32Array(0);
  private values: ParamValues = {};
  /** The frame of the take that comes in next. */
  private position = 0;
  /** What is left of a jump from the last settings to these. */
  private jump = new SmoothedValue(0, GLIDE_FRAMES);

  constructor(private readonly voice: VoiceAnalysis) {}

  setParams(values: ParamValues): void {
    if (sameValues(values, this.values)) return;
    const before = this.gainAt(this.position) + this.jump.value;
    this.values = values;
    this.gains = gateCurve(this.voice, {
      sensitivityDb: Number(values.sensitivityDb),
      depthDb: Number(values.depthDb),
    });
    this.jump = new SmoothedValue(before - this.gainAt(this.position), GLIDE_FRAMES);
    this.jump.setTarget(0);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++, this.position++) {
      const gain = this.gainAt(this.position) + this.jump.next();
      for (let c = 0; c < input.length; c++) output[c][i] = input[c][i] * gain;
    }
  }

  reset(frame: number): void {
    this.position = frame;
    this.jump.snap();
  }

  /** In a straight line from one hop to the next. A take nobody has studied passes unchanged. */
  private gainAt(frame: number): number {
    const last = this.gains.length - 1;
    if (last < 0) return 1;
    const place = Math.min(last, Math.max(0, frame / VOICE_HOP_FRAMES));
    const hop = Math.floor(place);
    const gain = this.gains[hop];
    return hop === last ? gain : gain + (this.gains[hop + 1] - gain) * (place - hop);
  }
}
