import { expect, it } from "vitest";
import { describeModuleContract, loudnessOf, runEffect, sine, sing } from "../../testing";
import { toGain } from "../decibels";
import { compressorEffect } from "./compressor-effect";

const inDb = (gain: number) => 20 * Math.log10(gain);

/** What a compressor with a soft knee takes off a steady level, according to the textbook. */
function reductionDb(levelDb: number, thresholdDb: number, ratio: number): number {
  const over = levelDb - thresholdDb;
  const slope = 1 - 1 / ratio;
  if (over <= -3) return 0;
  return over < 3 ? (slope * (over + 3) ** 2) / 12 : slope * over;
}

describeModuleContract(compressorEffect, [
  { thresholdDb: -40, ratio: 20, attackMs: 0.5, releaseMs: 20 },
  { ratio: 1 },
  { amount: 50 },
]);

it.each([2, 4, 20])("follows its textbook curve within 0.5 dB at a ratio of %i", async (ratio) => {
  const makeUpDb = reductionDb(-10.5, -22, ratio);
  for (let levelDb = -40; levelDb <= 0; levelDb += 5) {
    const tone = sine(997, 48_000, toGain(levelDb));
    const [output] = await runEffect(compressorEffect, { ratio }, [tone]);
    const power = (audio: Float32Array) =>
      audio.subarray(24_000).reduce((sum, value) => sum + value * value, 0);
    const changeDb = 10 * Math.log10(power(output) / power(tone));
    const expected = makeUpDb - reductionDb(levelDb, -22, ratio);
    expect(Math.abs(changeDb - expected), `at ${levelDb} dB`).toBeLessThan(0.5);
  }
});

it("takes the attack and release time it is given", async () => {
  const input = new Float32Array(144_000).fill(0.01);
  input.fill(0.5, 48_000, 96_000);
  const [output] = await runEffect(compressorEffect, { attackMs: 10, releaseMs: 120 }, [input]);
  const gainDb = output.map((value, i) => inDb(value / input[i]));
  const [open, closed] = [gainDb[47_999], gainDb[95_999]];
  expect(closed).toBeLessThan(open - 10);
  /** How long it takes to go 63% of the way, in ms. */
  const timeOf = (from: number, isThere: (gain: number) => boolean) =>
    gainDb.subarray(from).findIndex(isThere) / 48;
  const part = 1 - Math.exp(-1);
  const attack = timeOf(48_000, (gain) => gain < open + (closed - open) * part);
  const release = timeOf(96_000, (gain) => gain > closed + (open - closed) * part);
  expect(Math.abs(attack / 10 - 1)).toBeLessThan(0.2);
  expect(Math.abs(release / 120 - 1)).toBeLessThan(0.2);
});

it.each([2, 4, 8])("keeps a voice about as loud as it was at a ratio of %i", async (ratio) => {
  const voice = sing(new Float32Array(600).fill(200));
  const gain = toGain(-16 - loudnessOf([voice]));
  const input = [voice.map((value) => value * gain)];
  const output = await runEffect(compressorEffect, { ratio }, input);
  expect(Math.abs(loudnessOf(output) + 16)).toBeLessThan(1);
});

it("treats both sides alike", async () => {
  const left = sine(200, 9_600, 0.9);
  const right = sine(330, 9_600, 0.01);
  const output = await runEffect(compressorEffect, {}, [left, right]);
  const [alone] = await runEffect(compressorEffect, {}, [left]);
  expect(output[0]).toEqual(alone);
  for (let i = 1_001; i < 9_600; i += 100) {
    expect(output[1][i] / right[i]).toBeCloseTo(output[0][i] / left[i], 4);
  }
});

it("does nothing at an amount of 0", async () => {
  const input = [sine(200, 9_600, 0.9)];
  expect(await runEffect(compressorEffect, { amount: 0 }, input)).toEqual(input);
});
