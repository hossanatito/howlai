import { copyBlock } from "../audio";
import { Limiter, LIMITER_LATENCY_FRAMES } from "../level/limiter";
import type { ModuleDefinition } from "../module";

/** Presses the voice against a ceiling, which makes it dense and loud. */
export const limiterEffect: ModuleDefinition = {
  type: "limiter",
  name: "Limiter",
  stage: "sound",
  params: {
    ceilingDb: {
      kind: "number",
      label: "Ceiling",
      min: -18,
      max: 0,
      default: -1,
      unit: "dB",
      step: 0.5,
    },
  },
  output: () => "same",
  latencyFrames: () => LIMITER_LATENCY_FRAMES,
  tailFrames: () => 0,
  create: ({ inputChannels }) => {
    const limiter = new Limiter(inputChannels);
    return {
      setParams: ({ ceilingDb }) => {
        limiter.setCeiling(Number(ceilingDb));
      },
      process: (input, output, frames) => {
        copyBlock(input, output, frames);
        limiter.process(output, frames);
      },
      reset: () => {
        limiter.reset();
      },
    };
  },
};
