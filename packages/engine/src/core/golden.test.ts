import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { expectGolden } from "../testing/golden";
import { drain } from "../testing/drain";
import { noise, sine } from "../testing/signals";
import { sing } from "../testing/singer";
import { arraySource } from "../testing/sources";
import { testDelay, testEcho, testGain, use } from "../testing/test-modules";
import { createBlock } from "./audio";
import { effects } from "./effects";
import { createRegistry } from "./module";
import { createRenderer, type RendererOptions } from "./renderer";
import { NO_VOICE } from "./voice/analysis";
import { studyVoice } from "./voice/study";

const golden = (name: string) =>
  fileURLToPath(new URL(`./__golden__/${name}.wav`, import.meta.url));

const vocal = arraySource(sine(220, 9_600, 0.4));
const beat = arraySource(noise(12_000, 0.2, 1), noise(12_000, 0.2, 2));
const inTime = { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false, duckDb: 0 };

/** C, E, G and C again, each 200 ms long and 30 cents flat. */
const phrase = Float32Array.from({ length: 160 }, (_, hop) => {
  const note = [60, 64, 67, 72][Math.floor(hop / 40)] - 0.3;
  return 440 * 2 ** ((note - 69) / 12);
});
const singer = arraySource(sing(phrase, { breath: 0.01 }));
/** The same with a long rest and a lot of breath. */
const pause = new Float32Array(120);
const hoarse = arraySource(sing(Float32Array.of(...phrase, ...pause), { breath: 0.02 }));
const hoarseTake = { vocal: hoarse, voice: drain(studyVoice(hoarse)), beat: null, mix: inTime };

/** Noise is mostly highs, like an "s". It comes in bursts. */
const hiss = arraySource(noise(19_200, 0.4, 3).map((value, i) => (i % 9_600 < 4_800 ? value : 0)));

const cases: Record<
  string,
  Pick<RendererOptions, "beat" | "mix" | "modules"> & Partial<RendererOptions>
> = {
  "vocal-only": { beat: null, mix: inTime, modules: [] },
  "mix-with-offset": {
    beat,
    mix: { vocalOffsetFrames: 1_200, beatGainDb: -6, beatMuted: false, duckDb: 0 },
    modules: [use("test-gain", { gainDb: -3 }), use("test-delay", { frames: 256 })],
  },
  "echo-with-tail": {
    beat: null,
    mix: inTime,
    modules: [use("test-echo", { feedback: 0.3 })],
  },
  "levelled-mix": {
    beat,
    mix: { ...inTime, vocalOffsetFrames: 2_400 },
    modules: [],
    levels: { vocalDb: 6, beatDb: 9 },
  },
  "ducked-mix": {
    beat,
    mix: { ...inTime, vocalOffsetFrames: 4_800, duckDb: 6 },
    modules: [],
    vocalPeaks: new Float32Array(10).fill(0.4),
  },
  gate: { ...hoarseTake, modules: [use("gate")] },
  eq: { ...hoarseTake, modules: [use("eq", { lowCutHz: 120, bell1Db: -6, highShelfDb: 6 })] },
  compressor: {
    ...hoarseTake,
    modules: [use("test-gain", { gainDb: -12 }), use("compressor", { thresholdDb: -28, ratio: 4 })],
  },
  "de-esser": { beat: null, mix: inTime, vocal: hiss, modules: [use("de-esser")] },
  saturation: { ...hoarseTake, modules: [use("saturation", { drive: 12, mix: 60 })] },
  delay: {
    ...hoarseTake,
    modules: [use("delay", { timeMs: 180, feedback: 40, mix: 50, pingPong: true })],
  },
  reverb: { ...hoarseTake, modules: [use("reverb", { seconds: 0.4, preDelayMs: 10, mix: 50 })] },
  "hard-tune": {
    vocal: singer,
    voice: drain(studyVoice(singer)),
    beat: null,
    mix: inTime,
    modules: [use("pitch", { speedMs: 0, root: "C", scale: "major" })],
  },
};

it.each(Object.keys(cases))("%s still sounds the same", async (name) => {
  const renderer = await createRenderer({
    vocal,
    voice: NO_VOICE,
    levels: null,
    vocalPeaks: null,
    ...cases[name],
    registry: createRegistry([...effects.values(), testGain, testDelay, testEcho]),
    mode: "mix",
  });
  const output = createBlock(renderer.channels, renderer.totalFrames);
  renderer.render(output, renderer.totalFrames);
  expectGolden(golden(name), output);
  expect(output[0].length).toBeGreaterThan(0);
});
