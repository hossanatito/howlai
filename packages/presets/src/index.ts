import type { ParamValues, Preset, PresetModule } from "@howlsai/engine";

export type Pack = "Clean vocal" | "Tuned" | "Fun voices";

/** A preset the way the studio offers it. */
export interface SoundCard extends Preset {
  /** The original belongs to none: it is there in every pack. */
  readonly pack: Pack | null;
  /** What it does, in a few words. */
  readonly hint: string;
}

/** In the order the studio shows them. */
export const packs: readonly Pack[] = ["Clean vocal", "Tuned", "Fun voices"];

/** The modern trap sound: up front, bright and dense. */
const trapSound: readonly PresetModule[] = [
  effect("eq", {
    lowCutHz: 110,
    bell1Hz: 350,
    bell1Db: -3,
    bell2Hz: 3_500,
    bell2Db: 2.5,
    bell2Q: 0.8,
    highShelfHz: 9_000,
    highShelfDb: 4,
  }),
  effect("compressor", { thresholdDb: -26, ratio: 5, attackMs: 4, releaseMs: 80 }),
  effect("de-esser", { amount: 70 }),
  effect("saturation", { drive: 9, toneHz: 12_000, mix: 35 }),
  effect("delay", { timeMs: 180, feedback: 25, brightness: 50, mix: 14, pingPong: true }),
  effect("reverb", { size: 15, seconds: 0.7, preDelayMs: 10, brightness: 60, mix: 17 }),
];

/** Keeps loud and soft words together. */
const evenOut = effect("compressor", { thresholdDb: -22, ratio: 3, attackMs: 10, releaseMs: 120 });

/** What the two worship sounds have in common. The first one also gets echoes. */
const worship = {
  tone: effect("eq", {
    lowCutHz: 90,
    lowShelfHz: 200,
    lowShelfDb: -1.5,
    bell2Hz: 3_000,
    bell2Db: 1.5,
    bell2Q: 0.8,
    highShelfHz: 10_000,
    highShelfDb: 3,
  }),
  density: effect("compressor", { thresholdDb: -22, ratio: 3, attackMs: 10, releaseMs: 160 }),
  consonants: effect("de-esser", { amount: 50 }),
  hall: effect("reverb", { size: 85, seconds: 3, preDelayMs: 35, brightness: 45, mix: 50 }),
};

/**
 * In the order the studio shows them within a pack. The first one is the untouched vocal. Projects
 * refer to them by `id`, so an id never changes. The trims are the median of what 35 sung songs needed to stay as loud as they were.
 */
export const presets: readonly SoundCard[] = [
  {
    version: 1,
    id: "clean",
    name: "Original",
    pack: null,
    hint: "Just as you sang it",
    trimDb: 0,
    modules: [],
  },
  {
    version: 1,
    id: "soft-tune",
    name: "Soft Tune",
    pack: "Tuned",
    hint: "Gently pulled in tune",
    trimDb: 0.1,
    modules: [tune({ speedMs: 80 })],
  },
  {
    version: 1,
    id: "hard-tune",
    name: "Hard Tune",
    pack: "Tuned",
    hint: "Snaps to each note",
    trimDb: 0.2,
    modules: [tune({ speedMs: 0 })],
  },
  {
    version: 1,
    id: "natural",
    name: "Natural",
    pack: "Clean vocal",
    hint: "Clean and warm",
    trimDb: 0.3,
    modules: [
      effect("cleanup", { amount: 9 }),
      effect("gate", { sensitivityDb: 12, depthDb: 12 }),
      effect("eq", {
        lowCutHz: 80,
        bell1Hz: 300,
        bell1Db: -2,
        highShelfHz: 9_000,
        highShelfDb: 2,
      }),
      effect("compressor", { thresholdDb: -20, ratio: 2.5, attackMs: 12, releaseMs: 140 }),
      effect("de-esser", { amount: 40 }),
      effect("reverb", { size: 35, seconds: 1, preDelayMs: 15, brightness: 50, mix: 20 }),
    ],
  },
  {
    version: 1,
    id: "trap-upfront",
    name: "Trap Upfront",
    pack: "Clean vocal",
    hint: "Bright and dense",
    trimDb: -0.5,
    modules: [
      effect("cleanup", { amount: 9 }),
      effect("gate", { sensitivityDb: 12, depthDb: 18 }),
      ...trapSound,
    ],
  },
  {
    version: 1,
    id: "worship-hall",
    name: "Worship Hall",
    pack: "Clean vocal",
    hint: "Wide and far away",
    trimDb: -2.1,
    modules: [
      effect("cleanup", { amount: 9 }),
      effect("gate", { sensitivityDb: 12, depthDb: 12 }),
      worship.tone,
      worship.density,
      worship.consonants,
      effect("delay", { timeMs: 380, feedback: 35, brightness: 40, mix: 16 }),
      worship.hall,
    ],
  },
  {
    version: 1,
    id: "trap-snap",
    name: "Trap Snap",
    pack: "Tuned",
    hint: "Hard tune, up front",
    trimDb: -0.1,
    modules: [
      effect("gate", { sensitivityDb: 12, depthDb: 18 }),
      tune({ speedMs: 0 }),
      ...trapSound,
      effect("limiter", { ceilingDb: -4 }),
    ],
  },
  {
    version: 1,
    id: "worship-harmony",
    name: "Worship Harmony",
    pack: "Tuned",
    hint: "Two singers join in",
    trimDb: -1.9,
    modules: [
      effect("cleanup", { amount: 9 }),
      effect("gate", { sensitivityDb: 12, depthDb: 12 }),
      tune({
        speedMs: 80,
        harmony1: "third above",
        harmony1Db: -6,
        harmony1Side: -60,
        harmony2: "sixth below",
        harmony2Db: -6,
        harmony2Side: 60,
      }),
      worship.tone,
      worship.density,
      worship.consonants,
      worship.hall,
    ],
  },
  {
    version: 1,
    id: "robot",
    name: "Robot",
    pack: "Fun voices",
    hint: "One note, all metal",
    trimDb: 1,
    modules: [
      effect("gate", { sensitivityDb: 12, depthDb: 18 }),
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
    trimDb: 0.5,
    modules: [
      effect("eq", { lowCutHz: 100, highShelfHz: 6_000, highShelfDb: -4 }),
      effect("saturation", { drive: 8, toneHz: 8_000, mix: 60 }),
      effect("lo-fi", { rateHz: 16_000, wobble: 40, noise: 30 }),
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
      effect("gate", { sensitivityDb: 12, depthDb: 12 }),
      tune({ speedMs: 80, harmony1: "octave below", harmony1Db: -3, harmony1Side: 0 }),
      effect("doubler", { width: 100, drift: 50, level: 45 }),
      evenOut,
    ],
  },
];

/** The key is left open here: it belongs to the song. */
function tune(params: ParamValues): PresetModule {
  return effect("pitch", { amount: 100, root: "nearest", scale: "major", ...params });
}

/** What is not given stays at the effect's default. */
function effect(type: string, params: ParamValues): PresetModule {
  return { type, bypass: false, params };
}
