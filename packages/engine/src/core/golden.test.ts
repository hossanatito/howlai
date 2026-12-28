import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { expectGolden } from "../testing/golden";
import { noise, sine } from "../testing/signals";
import { arraySource } from "../testing/sources";
import { testDelay, testEcho, testGain, use } from "../testing/test-modules";
import { createBlock } from "./audio";
import { createRegistry } from "./module";
import { createRenderer, type RendererOptions } from "./renderer";
import { NO_VOICE } from "./voice/analysis";

const golden = (name: string) =>
  fileURLToPath(new URL(`./__golden__/${name}.wav`, import.meta.url));

const vocal = arraySource(sine(220, 9_600, 0.4));
const beat = arraySource(noise(12_000, 0.2, 1), noise(12_000, 0.2, 2));
const inTime = { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false };

const cases: Record<string, Pick<RendererOptions, "beat" | "mix" | "modules">> = {
  "vocal-only": { beat: null, mix: inTime, modules: [] },
  "mix-with-offset": {
    beat,
    mix: { vocalOffsetFrames: 1_200, beatGainDb: -6, beatMuted: false },
    modules: [use("test-gain", { gainDb: -3 }), use("test-delay", { frames: 256 })],
  },
  "echo-with-tail": {
    beat: null,
    mix: inTime,
    modules: [use("test-echo", { feedback: 0.3 })],
  },
};

it.each(Object.keys(cases))("%s still sounds the same", async (name) => {
  const renderer = await createRenderer({
    vocal,
    voice: NO_VOICE,
    ...cases[name],
    registry: createRegistry([testGain, testDelay, testEcho]),
    mode: "mix",
  });
  const output = createBlock(renderer.channels, renderer.totalFrames);
  renderer.render(output, renderer.totalFrames);
  expectGolden(golden(name), output);
  expect(output[0].length).toBeGreaterThan(0);
});
