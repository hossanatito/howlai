import { expect, it } from "vitest";
import { describeModuleContract, noise, runEffect, sine } from "../../testing";
import type { ParamValues } from "../params";
import { eqEffect } from "./eq-effect";

/** How much louder a steady tone gets, in dB. */
async function gainAt(hz: number, params: ParamValues): Promise<number> {
  const tone = sine(hz, 48_000, 0.1);
  const [output] = await runEffect(eqEffect, params, [tone]);
  const power = (audio: Float32Array) =>
    audio.subarray(24_000).reduce((sum, value) => sum + value * value, 0);
  return 10 * Math.log10(power(output) / power(tone));
}

describeModuleContract(eqEffect, [
  {
    lowCutHz: 60,
    lowShelfDb: 12,
    bell1Db: 12,
    bell1Q: 0.7,
    bell2Db: 12,
    bell2Q: 0.7,
    highShelfDb: 12,
  },
  {
    lowShelfDb: -12,
    bell1Hz: 200,
    bell1Db: -12,
    bell1Q: 8,
    bell2Db: -12,
    bell2Q: 8,
    highShelfDb: -12,
  },
  { lowCutHz: 400 },
]);

it("passes audio through untouched when flat", async () => {
  const input = [noise(9_600), noise(9_600, 0.5, 2)];
  expect(await runEffect(eqEffect, {}, input)).toEqual(input);
});

it("puts every band where its settings say", async () => {
  expect(await gainAt(200, { lowCutHz: 200 })).toBeCloseTo(-3.01, 1);
  expect(await gainAt(300, { lowShelfHz: 300, lowShelfDb: 8 })).toBeCloseTo(4, 1);
  expect(await gainAt(500, { bell1Hz: 500, bell1Db: 7, bell1Q: 4 })).toBeCloseTo(7, 1);
  expect(await gainAt(2_000, { bell2Hz: 2_000, bell2Db: -7, bell2Q: 4 })).toBeCloseTo(-7, 1);
  expect(await gainAt(5_000, { highShelfHz: 5_000, highShelfDb: 8 })).toBeCloseTo(4, 1);
});

it("makes a narrow bell with a high Q", async () => {
  const bell = { bell1Hz: 500, bell1Db: 12 };
  expect(await gainAt(700, { ...bell, bell1Q: 8 })).toBeLessThan(1);
  expect(await gainAt(700, { ...bell, bell1Q: 0.7 })).toBeGreaterThan(8);
});

it("ends up at the last of several changes in a row", async () => {
  const processor = await eqEffect.create({
    sampleRate: 48_000,
    maxFrames: 512,
    inputChannels: 1,
    outputChannels: 1,
    voice: { pitch: new Float32Array(0), pulses: new Float64Array(0), level: new Float32Array(0) },
  });
  const flat = { lowCutHz: 20, lowShelfDb: 0, bell1Db: 0, bell2Db: 0, highShelfDb: 0 };
  const settings = { ...flat, lowShelfHz: 150, bell1Hz: 300, bell1Q: 1, bell2Hz: 3_000, bell2Q: 1 };
  processor.setParams({ ...settings, highShelfHz: 8_000 });
  processor.reset(0);
  const input = noise(48_000);
  const output = new Float32Array(48_000);
  for (let from = 0; from < input.length; from += 480) {
    if (from >= 4_800 && from < 9_600) {
      const bell1Db = from === 9_120 ? 0 : (from - 4_800) / 480;
      processor.setParams({ ...settings, highShelfHz: 8_000, bell1Db });
    }
    processor.process([input.subarray(from)], [output.subarray(from)], 480);
  }
  expect(output.subarray(0, 4_800)).toEqual(input.subarray(0, 4_800));
  expect(output.subarray(6_000, 9_600)).not.toEqual(input.subarray(6_000, 9_600));
  // Two fades: the one that was running, and the one that waited for it.
  expect(output.subarray(9_600 + 2 * 960)).toEqual(input.subarray(9_600 + 2 * 960));
});
