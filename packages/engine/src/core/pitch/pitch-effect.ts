import type { ModuleDefinition } from "../module";
import type { ParamValues } from "../params";
import type { PresetModule } from "../preset";
import { chooseNotes, KEY_NAMES, type SongKey } from "./melody";
import { PulseShifter, SHIFTER_LATENCY_FRAMES, SHIFTER_TAIL_FRAMES } from "./pulse-shifter";
import { tuneCurve } from "./tune-curve";

/** Stands for "no key": every note goes to the nearest semitone. */
const NEAREST = "nearest";

/** Brings a voice in tune. Speed 0 is the hard, robotic kind. */
export const pitchEffect: ModuleDefinition = {
  type: "pitch",
  stage: "voice",
  params: {
    speedMs: { kind: "number", label: "Speed", min: 0, max: 400, default: 80, unit: "ms" },
    amount: { kind: "number", label: "Amount", min: 0, max: 100, default: 100, unit: "%" },
    root: { kind: "choice", label: "Key", options: [NEAREST, ...KEY_NAMES], default: NEAREST },
    scale: { kind: "choice", label: "Scale", options: ["major", "minor"], default: "major" },
  },
  output: "same",
  latencyFrames: () => SHIFTER_LATENCY_FRAMES,
  tailFrames: () => SHIFTER_TAIL_FRAMES,
  create: ({ inputChannels, maxFrames, voice }) => {
    const { pitch } = voice;
    const shifter = new PulseShifter(inputChannels, voice, maxFrames);
    let current: ParamValues = {};
    let notes: Uint8Array = new Uint8Array(0);
    return {
      setParams: (values) => {
        const hasChanged = (...names: string[]) =>
          names.some((name) => values[name] !== current[name]);
        if (hasChanged("root", "scale")) notes = chooseNotes(pitch, keyOf(values));
        if (hasChanged("root", "scale", "speedMs", "amount")) {
          const amount = Number(values.amount) / 100;
          shifter.setCurve(tuneCurve(pitch, notes, { speedMs: Number(values.speedMs), amount }));
        }
        current = values;
      },
      process: (input, output, frames) => {
        shifter.process(input, output, frames);
      },
      reset: (frame) => {
        shifter.reset(frame);
      },
    };
  },
};

function keyOf({ root, scale }: ParamValues): SongKey | null {
  if (root === NEAREST) return null;
  return { root: KEY_NAMES.indexOf(String(root)), scale: scale === "minor" ? "minor" : "major" };
}

/** Gives the key of a song to the effects in a preset that need it. */
export function withSongKey(
  modules: readonly PresetModule[],
  key: SongKey | null,
): readonly PresetModule[] {
  const params = key
    ? { root: KEY_NAMES[key.root], scale: key.scale }
    : { root: NEAREST, scale: "major" };
  return modules.map((module) =>
    module.type === pitchEffect.type
      ? { ...module, params: { ...module.params, ...params } }
      : module,
  );
}
