import { expect, it } from "vitest";
import { describeModuleContract, noise, runEffect, sing } from "../../testing";
import type { ParamValues } from "../params";
import { deEsserEffect } from "./de-esser-effect";
import { designFilter, FilterRun } from "./filter";

const powerOf = (audio: Float32Array) => audio.reduce((sum, value) => sum + value * value, 0);
const changeDb = (before: Float32Array, after: Float32Array) =>
  10 * Math.log10(powerOf(after) / powerOf(before));

/** Only what is above this frequency. */
function above(hz: number, audio: Float32Array): Float32Array {
  const filters = [1, 2].map(() => new FilterRun(designFilter({ shape: "lowCut", hz })));
  return audio.map((sample) => filters.reduce((value, filter) => filter.next(value), sample));
}

/** The hiss of an "s" that is this loud. */
function hissOf(levelDb: number): Float32Array {
  const hiss = above(5_000, noise(24_000));
  const gain = 10 ** (levelDb / 20) / Math.sqrt(powerOf(hiss) / hiss.length);
  return hiss.map((value) => value * gain);
}

async function deEss(input: Float32Array, params: ParamValues): Promise<Float32Array> {
  const [output] = await runEffect(deEsserEffect, params, [input]);
  return output;
}

describeModuleContract(deEsserEffect, [
  { amount: 100, hz: 4_000 },
  { amount: 100, hz: 9_000 },
  { amount: 0 },
]);

it("tames an s", async () => {
  const hiss = hissOf(-25);
  const loss = async (amount: number) =>
    -changeDb(above(5_500, hiss), above(5_500, await deEss(hiss, { amount })));
  expect(await loss(100)).toBeGreaterThan(8);
  expect(await loss(100)).toBeLessThan(12);
  expect(await loss(50)).toBeGreaterThan(4);
  expect(await loss(50)).toBeLessThan(6);
});

it("leaves vowels alone", async () => {
  const vowel = sing(new Float32Array(300).fill(200));
  const output = await deEss(vowel, { amount: 100 });
  for (let from = 960; from < vowel.length; from += 240) {
    const [before, after] = [vowel, output].map((audio) => audio.subarray(from, from + 240));
    expect(Math.abs(changeDb(before, after))).toBeLessThan(0.1);
  }
});

it("treats quiet and loud singers alike", async () => {
  const [loud, quiet] = await Promise.all(
    [-15, -35].map(async (levelDb) => {
      const hiss = hissOf(levelDb);
      return changeDb(hiss, await deEss(hiss, { amount: 100 }));
    }),
  );
  expect(Math.abs(loud - quiet)).toBeLessThan(0.2);
});

it("does nothing at an amount of 0", async () => {
  const hiss = hissOf(-15);
  const output = await deEss(hiss, { amount: 0 });
  hiss.forEach((value, i) => {
    expect(Math.abs(output[i] - value)).toBeLessThan(1e-6);
  });
});
