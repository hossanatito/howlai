import { effect, gate, tune, type SoundCard } from "./sound-card";

/** Keeps loud and soft words together. */
const evenOut = effect("compressor", { thresholdDb: -22, ratio: 3, attackMs: 10, releaseMs: 120 });

/** The voice as somebody or something else. */
export const funVoices: readonly SoundCard[] = [
  {
    version: 1,
    id: "robot",
    name: "Robot",
    pack: "Fun voices",
    hint: "One note, all metal",
    trimDb: 1,
    modules: [
      gate(18),
      effect("pitch", { robot: true, robotNote: "key", buzz: 60 }),
      effect("eq", { lowCutHz: 120, bell2Hz: 3_000, bell2Db: 3 }),
      // How sharp a robot's pulses are depends on the singer. This rounds them all off.
      effect("saturation", { drive: 6, toneHz: 8_000, mix: 100 }),
    ],
  },
  {
    version: 1,
    id: "telephone",
    name: "Telephone",
    pack: "Fun voices",
    hint: "Down a bad line",
    trimDb: -1.3,
    modules: [
      effect("eq", {
        lowCutHz: 400,
        bell2Hz: 1_500,
        bell2Db: 6,
        bell2Q: 0.7,
        highShelfHz: 3_500,
        highShelfDb: -12,
      }),
      effect("saturation", { drive: 12, toneHz: 3_000, mix: 100 }),
      effect("compressor", { thresholdDb: -24, ratio: 4, attackMs: 5, releaseMs: 100 }),
    ],
  },
  {
    version: 1,
    id: "lo-fi-tape",
    name: "Lo-fi Tape",
    pack: "Fun voices",
    hint: "Worn and warm",
    trimDb: -0.1,
    modules: [
      effect("eq", {
        lowCutHz: 180,
        bell2Hz: 2_000,
        bell2Db: 3,
        bell2Q: 0.7,
        highShelfHz: 6_000,
        highShelfDb: -3,
      }),
      effect("saturation", { drive: 16, toneHz: 9_000, mix: 100 }),
      effect("lo-fi", { rateHz: 22_000, wobble: 12, noise: 45 }),
    ],
  },
  {
    version: 1,
    id: "deep-voice",
    name: "Deep Voice",
    pack: "Fun voices",
    hint: "An octave down",
    trimDb: 2.4,
    modules: [
      effect("pitch", { amount: 0, shift: -12, formant: -3 }),
      effect("eq", { lowCutHz: 40 }),
      evenOut,
    ],
  },
  {
    version: 1,
    id: "big-voice",
    name: "Big Voice",
    pack: "Fun voices",
    hint: "Your notes, bigger",
    trimDb: 0.8,
    modules: [
      effect("pitch", { amount: 0, shift: 0, formant: -5 }),
      effect("eq", { lowCutHz: 40 }),
      evenOut,
    ],
  },
  {
    version: 1,
    id: "helium",
    name: "Helium",
    pack: "Fun voices",
    hint: "An octave up",
    trimDb: -0.2,
    modules: [
      effect("pitch", { amount: 0, shift: 12, formant: 6 }),
      evenOut,
      effect("de-esser", { amount: 50 }),
    ],
  },
  {
    version: 1,
    id: "octave-twins",
    name: "Octave Twins",
    pack: "Fun voices",
    hint: "Two of you",
    trimDb: 0.2,
    modules: [
      gate(12),
      tune({ speedMs: 80, harmony1: "octave below", harmony1Db: -3, harmony1Side: 0 }),
      effect("doubler", { width: 100, drift: 50, level: 45 }),
      evenOut,
    ],
  },
];
