import type { ParamValues, Preset, PresetModule } from "@howlsai/engine";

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

/**
 * In the order the studio shows them. Projects refer to them by `id`, so an id never changes. The
 * trims are the median of what 35 sung songs needed to stay as loud as they were.
 */
export const presets: readonly Preset[] = [
  { version: 1, id: "clean", name: "Original", trimDb: 0, modules: [] },
  { version: 1, id: "soft-tune", name: "Soft Tune", trimDb: 0, modules: [tune({ speedMs: 80 })] },
  { version: 1, id: "hard-tune", name: "Hard Tune", trimDb: 0, modules: [tune({ speedMs: 0 })] },
  {
    version: 1,
    id: "natural",
    name: "Natural",
    trimDb: 0.3,
    modules: [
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
    trimDb: -0.5,
    modules: [effect("gate", { sensitivityDb: 12, depthDb: 18 }), ...trapSound],
  },
  {
    version: 1,
    id: "worship-hall",
    name: "Worship Hall",
    trimDb: -2.1,
    modules: [
      effect("gate", { sensitivityDb: 12, depthDb: 12 }),
      effect("eq", {
        lowCutHz: 90,
        lowShelfHz: 200,
        lowShelfDb: -1.5,
        bell2Hz: 3_000,
        bell2Db: 1.5,
        bell2Q: 0.8,
        highShelfHz: 10_000,
        highShelfDb: 3,
      }),
      effect("compressor", { thresholdDb: -22, ratio: 3, attackMs: 10, releaseMs: 160 }),
      effect("de-esser", { amount: 50 }),
      effect("delay", { timeMs: 380, feedback: 35, brightness: 40, mix: 16 }),
      effect("reverb", { size: 85, seconds: 3, preDelayMs: 35, brightness: 45, mix: 50 }),
    ],
  },
  {
    version: 1,
    id: "trap-snap",
    name: "Trap Snap",
    trimDb: -0.1,
    modules: [
      effect("gate", { sensitivityDb: 12, depthDb: 18 }),
      tune({ speedMs: 0 }),
      ...trapSound,
      effect("limiter", { ceilingDb: -4 }),
    ],
  },
];

/** The key is left open here: it belongs to the song. */
function tune({ speedMs }: { speedMs: number }): PresetModule {
  return effect("pitch", { speedMs, amount: 100, root: "nearest", scale: "major" });
}

/** What is not given stays at the effect's default. */
function effect(type: string, params: ParamValues): PresetModule {
  return { type, bypass: false, params };
}
