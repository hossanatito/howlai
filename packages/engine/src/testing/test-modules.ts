import { DelayLine } from "../core/delay-line";
import type { ModuleDefinition } from "../core/module";
import type { ParamValues } from "../core/params";
import type { PresetModule } from "../core/preset";
import { settle, SmoothedValue } from "../core/smoothing";

const ECHO_FRAMES = 4_800;
const SILENCE = 1e-4;

const numberOf = (values: ParamValues, name: string) => Number(values[name]);

/** An entry in a chain, as a preset would list it. */
export const use = (type: string, params: ParamValues = {}, bypass = false): PresetModule => ({
  type,
  bypass,
  params,
});

/** Changes the level. The simplest possible effect. */
export const testGain: ModuleDefinition = {
  type: "test-gain",
  name: "Gain",
  stage: "sound",
  params: {
    gainDb: { kind: "number", label: "Gain", min: -60, max: 24, default: 0, unit: "dB", step: 0.5 },
  },
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: () => 0,
  create: ({ sampleRate }) => {
    const gain = new SmoothedValue(1, sampleRate / 100);
    return {
      setParams: (values) => {
        gain.setTarget(10 ** (numberOf(values, "gainDb") / 20));
      },
      process: (input, output, frames) => {
        for (let i = 0; i < frames; i++) {
          const level = gain.next();
          for (let c = 0; c < input.length; c++) output[c][i] = input[c][i] * level;
        }
      },
      reset: () => {
        gain.snap();
      },
    };
  },
};

/** Does nothing but arrive late, and says so. */
export const testDelay: ModuleDefinition = {
  type: "test-delay",
  name: "Lateness",
  stage: "sound",
  params: { frames: { kind: "number", label: "Delay", min: 0, max: 4_800, default: 480, step: 1 } },
  output: () => "same",
  latencyFrames: (values) => numberOf(values, "frames"),
  tailFrames: () => 0,
  create: ({ inputChannels }) => {
    let frames = 0;
    let line = new DelayLine(inputChannels, frames);
    return {
      setParams: (values) => {
        if (numberOf(values, "frames") === frames) return;
        frames = numberOf(values, "frames");
        line = new DelayLine(inputChannels, frames);
      },
      process: (input, output, blockFrames) => {
        line.process(input, output, blockFrames);
      },
      reset: () => {
        line.reset();
      },
    };
  },
};

/** Repeats the input every 100 ms, so it rings on after the input stops. */
export const testEcho: ModuleDefinition = {
  type: "test-echo",
  name: "Echo",
  stage: "sound",
  params: {
    feedback: { kind: "number", label: "Feedback", min: 0, max: 0.9, default: 0.5, step: 0.1 },
  },
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: (values) => {
    const feedback = numberOf(values, "feedback");
    return feedback === 0 ? 0 : ECHO_FRAMES * Math.ceil(Math.log(SILENCE) / Math.log(feedback));
  },
  create: ({ inputChannels }) => {
    const history = Array.from({ length: inputChannels }, () => new Float32Array(ECHO_FRAMES));
    const feedback = new SmoothedValue(0, 480);
    let position = 0;
    return {
      setParams: (values) => {
        feedback.setTarget(numberOf(values, "feedback"));
      },
      process: (input, output, frames) => {
        for (let i = 0; i < frames; i++) {
          const level = feedback.next();
          for (let c = 0; c < inputChannels; c++) {
            output[c][i] = input[c][i] + level * history[c][position];
            history[c][position] = settle(output[c][i]);
          }
          position = (position + 1) % ECHO_FRAMES;
        }
      },
      reset: () => {
        for (const channel of history) channel.fill(0);
        feedback.snap();
        position = 0;
      },
    };
  },
};

/** Instead of audio, puts out the frame of the take that each sample should belong to. */
export const testPosition: ModuleDefinition = {
  type: "test-position",
  name: "Position",
  stage: "voice",
  params: { frames: { kind: "number", label: "Delay", min: 0, max: 4_800, default: 0, step: 1 } },
  output: () => "same",
  latencyFrames: (values) => numberOf(values, "frames"),
  tailFrames: () => 0,
  create: () => {
    let delay = 0;
    let position = 0;
    return {
      setParams: (values) => {
        delay = numberOf(values, "frames");
      },
      process: (_, output, frames) => {
        for (const channel of output) {
          for (let i = 0; i < frames; i++) channel[i] = position + i - delay;
        }
        position += frames;
      },
      reset: (frame) => {
        position = frame;
      },
    };
  },
};
