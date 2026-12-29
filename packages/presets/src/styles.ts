import type { PresetModule } from "@howlsai/engine";
import { effect } from "./sound-card";

// What the sounds of one style have in common, with and without tuning.

/** Modern trap: up front and dense. */
export const trap = {
  /** Bright, for a voice that is tuned hard. */
  tone: effect("eq", {
    lowCutHz: 110,
    bell1Hz: 350,
    bell1Db: -3,
    bell2Hz: 3_500,
    bell2Db: 2.5,
    bell2Q: 0.8,
    highShelfHz: 9_000,
    highShelfDb: 4,
  }),
  voice: [
    effect("compressor", { thresholdDb: -26, ratio: 5, attackMs: 4, releaseMs: 80 }),
    effect("de-esser", { amount: 70 }),
    effect("saturation", { drive: 9, toneHz: 12_000, mix: 35 }),
    effect("delay", {
      followsBeat: true,
      timeMs: 180,
      feedback: 25,
      brightness: 50,
      mix: 14,
      pingPong: true,
    }),
    effect("reverb", { size: 15, seconds: 0.7, preDelayMs: 10, brightness: 60, mix: 17 }),
  ],
} as const;

/** Worship: open and smooth, in a large hall. */
export const worship = {
  voice: [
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
  ],
  hall: effect("reverb", { size: 85, seconds: 3, preDelayMs: 35, brightness: 45, mix: 50 }),
} as const;

/** Afrobeats: full and warm. The echo is in time at about 104 beats a minute. */
export const afrobeats = {
  voice: [
    effect("eq", {
      lowCutHz: 70,
      lowShelfHz: 200,
      lowShelfDb: 1.5,
      bell1Hz: 450,
      bell1Db: -2.5,
      bell2Hz: 5_000,
      bell2Db: 3,
      bell2Q: 0.7,
      highShelfHz: 10_000,
      highShelfDb: 2,
    }),
    effect("compressor", { thresholdDb: -23, ratio: 3.5, attackMs: 8, releaseMs: 110 }),
    effect("de-esser", { amount: 50 }),
  ],
  echo: effect("delay", {
    followsBeat: true,
    timeMs: 290,
    feedback: 30,
    brightness: 45,
    mix: 24,
    pingPong: true,
  }),
} as const;

/** Amapiano: nothing where the log drum plays, and clear above it. */
export const amapiano: readonly PresetModule[] = [
  effect("eq", {
    lowCutHz: 140,
    lowShelfHz: 300,
    lowShelfDb: -4,
    bell1Hz: 600,
    bell1Db: 1.5,
    bell1Q: 0.8,
    bell2Hz: 2_500,
    bell2Db: 3,
    bell2Q: 0.7,
    highShelfHz: 9_000,
    highShelfDb: 1,
  }),
  effect("compressor", { thresholdDb: -22, ratio: 3, attackMs: 8, releaseMs: 120 }),
  effect("de-esser", { amount: 50 }),
];

/** Pop: steady, with a shine on top. */
export const pop = {
  /** As shiny as it gets. */
  tone: effect("eq", {
    lowCutHz: 100,
    bell1Hz: 350,
    bell1Db: -2,
    bell1Q: 0.7,
    bell2Hz: 4_500,
    bell2Db: 2.5,
    bell2Q: 0.7,
    highShelfHz: 9_000,
    highShelfDb: 5,
  }),
  voice: [
    effect("compressor", { thresholdDb: -25, ratio: 4, attackMs: 6, releaseMs: 100 }),
    effect("de-esser", { amount: 65 }),
  ],
} as const;
