import { expect, it } from "vitest";
import { amplitudeAt, describeModuleContract, noise, runEffect, sine } from "../../testing";
import type { ParamValues } from "../params";
import { saturationEffect } from "./saturation-effect";

const LATENCY = 16;
const inDb = (gain: number) => 20 * Math.log10(gain);

/** A tenth of a second of a tone that has been through the effect for a while. */
async function drive(hz: number, levelDb: number, params: ParamValues): Promise<Float32Array> {
  const tone = sine(hz, 9_600, 10 ** (levelDb / 20));
  const [output] = await runEffect(saturationEffect, params, [tone]);
  return output.subarray(4_800);
}

describeModuleContract(saturationEffect, [
  { drive: 24, mix: 100, toneHz: 16_000 },
  // On its own, a tone this dark would spread the impulse that shows how late the effect is.
  { toneHz: 2_000 },
  { drive: 0, mix: 0 },
]);

it.each([1_230, 3_110, 5_170, 7_330])("adds no harshness to a tone of %i Hz", async (hz) => {
  const output = await drive(hz, -6, { drive: 18, mix: 100, toneHz: 16_000 });
  // Whatever is folded back from above half the sample rate lands on a multiple of 10 Hz.
  let foldedPower = 0;
  for (let other = 10; other < 18_000; other += 10) {
    if (other % hz !== 0) foldedPower += amplitudeAt(other, output) ** 2;
  }
  expect(inDb(Math.sqrt(foldedPower))).toBeLessThan(-75);
});

it("adds harmonics, more with more drive", async () => {
  const thirdDb = await Promise.all(
    [6, 12, 24].map(async (gainDb) => {
      const output = await drive(500, -6, { drive: gainDb, mix: 100 });
      return inDb(amplitudeAt(1_500, output) / amplitudeAt(500, output));
    }),
  );
  expect(thirdDb[0]).toBeGreaterThan(-40);
  expect(thirdDb[1]).toBeGreaterThan(thirdDb[0] + 3);
  expect(thirdDb[2]).toBeGreaterThan(thirdDb[1] + 1);
});

it("lines up with the untouched sound", async () => {
  const output = await drive(1_000, -40, { drive: 0, mix: 50 });
  expect(Math.abs(inDb(amplitudeAt(1_000, output)) + 40)).toBeLessThan(0.1);
});

it("keeps the usual level of a voice what it was", async () => {
  for (const gainDb of [6, 24]) {
    const level = 10 ** (-14 / 20);
    const steady = new Float32Array(4_800).fill(level);
    const [output] = await runEffect(saturationEffect, { drive: gainDb, mix: 100 }, [steady]);
    expect(output[4_799]).toBeCloseTo(level, 4);
  }
});

it("does nothing but delay at a mix of 0", async () => {
  const input = noise(4_800);
  const [output] = await runEffect(saturationEffect, { drive: 24, mix: 0 }, [input]);
  expect(output.subarray(LATENCY)).toEqual(input.subarray(0, -LATENCY));
});
