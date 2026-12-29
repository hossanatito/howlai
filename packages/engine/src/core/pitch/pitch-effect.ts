import type { ModuleDefinition } from "../module";
import type { ParamValues } from "../params";
import type { PresetModule } from "../preset";
import { chooseNotes, KEY_NAMES, type SongKey } from "./melody";
import { SHIFTER_LATENCY_FRAMES, SHIFTER_TAIL_FRAMES, Singer, TakeWindow } from "./pulse-shifter";
import { tuneCurve } from "./tune-curve";

/** Stands for "no key": every note goes to the nearest semitone. */
const NEAREST = "nearest";

/** Brings a voice in tune, moves it up or down, and changes how large the singer sounds. */
export const pitchEffect: ModuleDefinition = {
  type: "pitch",
  stage: "voice",
  params: {
    speedMs: { kind: "number", label: "Speed", min: 0, max: 400, default: 80, unit: "ms" },
    amount: { kind: "number", label: "Amount", min: 0, max: 100, default: 100, unit: "%" },
    root: { kind: "choice", label: "Key", options: [NEAREST, ...KEY_NAMES], default: NEAREST },
    scale: { kind: "choice", label: "Scale", options: ["major", "minor"], default: "major" },
    shift: { kind: "number", label: "Pitch", min: -12, max: 12, default: 0, unit: "semitones" },
    formant: { kind: "number", label: "Tone", min: -12, max: 12, default: 0, unit: "semitones" },
  },
  output: () => "same",
  latencyFrames: () => SHIFTER_LATENCY_FRAMES,
  tailFrames: () => SHIFTER_TAIL_FRAMES,
  create: ({ inputChannels, maxFrames, voice }) => {
    const { pitch } = voice;
    const take = new TakeWindow(inputChannels, maxFrames);
    const lead = new Singer(take, voice);
    let current: ParamValues = {};
    let notes: Uint8Array = new Uint8Array(0);
    return {
      setParams: (values) => {
        const hasChanged = (...names: string[]) =>
          names.some((name) => values[name] !== current[name]);
        if (hasChanged("root", "scale")) notes = chooseNotes(pitch, keyOf(values));
        if (hasChanged("root", "scale", "speedMs", "amount", "shift", "formant")) {
          const speedMs = Number(values.speedMs);
          const tuned = tuneCurve(pitch, notes, { speedMs, amount: Number(values.amount) / 100 });
          const curve = tuned.map((semitones) => semitones + Number(values.shift));
          lead.set({ curve, formant: Number(values.formant), lateFrames: 0, unsungGain: 1 });
        }
        current = values;
      },
      process: (input, output, frames) => {
        take.add(input, frames);
        lead.sing(output, frames);
      },
      reset: (frame) => {
        take.reset(frame);
        lead.reset(frame);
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
