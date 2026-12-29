import { expect, it } from "vitest";
import {
  amplitudeAt,
  arraySource,
  describeModuleContract,
  loudest,
  mostCentsOff,
  noise,
  renderSong,
  runEffect,
  sine,
  use,
} from "../../testing";
import type { ParamValues } from "../params";
import { NO_VOICE } from "../voice/analysis";
import { loFiEffect } from "./lo-fi-effect";

const LATE = 240;
const inDb = (gain: number) => 20 * Math.log10(gain);
const levelOf = (signal: Float32Array) =>
  Math.sqrt(signal.reduce((sum, value) => sum + value ** 2, 0) / signal.length);

async function reduce(input: Float32Array, params: ParamValues): Promise<Float32Array> {
  const values = { rateHz: 48_000, wobble: 0, noise: 0, ...params };
  const [output] = await runEffect(loFiEffect, values, [input]);
  return output;
}

describeModuleContract(
  loFiEffect,
  [
    { rateHz: 4_000, wobble: 100, noise: 100 },
    { rateHz: 48_000, wobble: 0, noise: 0 },
  ],
  { peakWithinFrames: 16 },
);

it("is only late when everything is off", async () => {
  const input = noise(9_600);
  const output = await reduce(input, {});
  expect(output.subarray(LATE)).toEqual(input.subarray(0, -LATE));
});

it("cuts off above half the sample rate", async () => {
  const input = sine(6_000, 48_000);
  const output = await reduce(input, { rateHz: 8_000 });
  expect(inDb(levelOf(output.subarray(4_800)) / levelOf(input))).toBeLessThan(-15);
});

it("adds only the mirror tones of holding", async () => {
  const input = sine(1_000, 48_000);
  const output = (await reduce(input, { rateHz: 8_000 })).subarray(4_800, 43_200);
  const tones = [1_000, 7_000, 9_000, 15_000, 17_000, 23_000].map((hz) => amplitudeAt(hz, output));
  expect(Math.abs(inDb(tones[0] / 0.5))).toBeLessThan(0.5);
  expect(inDb(tones[1] / tones[0])).toBeGreaterThan(-20);
  for (const mirrored of tones.slice(1)) {
    expect(inDb(mirrored / tones[0])).toBeLessThan(-15);
  }
  // Nothing else is left.
  const power = tones.reduce((sum, amplitude) => sum + amplitude ** 2 / 2, 0);
  expect(Math.abs(levelOf(output) ** 2 - power)).toBeLessThan(1e-6);
});

it("keeps time at any sample rate", async () => {
  // The slower the tone, the less the place of its samples matters.
  const input = sine(100, 48_000);
  const phase = (signal: Float32Array) => {
    let [re, im] = [0, 0];
    signal.forEach((value, i) => {
      re += value * Math.cos((2 * Math.PI * i) / 480);
      im += value * Math.sin((2 * Math.PI * i) / 480);
    });
    return (Math.atan2(re, im) * 480) / (2 * Math.PI);
  };
  for (const rateHz of [4_000, 11_025, 16_000, 32_000]) {
    const output = await reduce(input, { rateHz });
    const late = LATE + phase(output.subarray(LATE + 4_800, LATE + 43_200)) - phase(input);
    expect(Math.abs(late - LATE), `${rateHz} Hz`).toBeLessThan(2);
  }
});

it("wobbles by at most 31 cents", async () => {
  const output = await reduce(sine(1_000, 240_000), { wobble: 100 });
  const cents = mostCentsOff(output.subarray(4_800));
  expect(cents).toBeLessThan(31);
  expect(cents).toBeGreaterThan(25);
});

it("bends the pitch only a little when its settings change", async () => {
  const tone = sine(1_000, 96_000);
  const processor = await loFiEffect.create({
    ...{ sampleRate: 48_000, maxFrames: 512, inputChannels: 1, outputChannels: 1 },
    voice: NO_VOICE,
  });
  processor.setParams({ rateHz: 48_000, wobble: 0, noise: 0 });
  processor.reset(0);
  const output = new Float32Array(tone.length);
  for (let from = 0; from < tone.length; from += 480) {
    // The wobble is about to be as early as it gets, so the sound has to catch up.
    if (from === 51_360) processor.setParams({ rateHz: 48_000, wobble: 100, noise: 0 });
    processor.process([tone.subarray(from)], [output.subarray(from)], 480);
  }
  // The faster it is read, the steeper the tone gets.
  const steepest = (signal: Float32Array) =>
    loudest(signal.subarray(961).map((value, i) => value - signal[960 + i]));
  expect(steepest(output) / steepest(tone)).toBeLessThan(1.04);
});

it("hisses with the voice and dies away after it", async () => {
  const voice = new Float32Array(144_000);
  voice.set(sine(200, 48_000));
  const [quiet, hissing] = await Promise.all([reduce(voice, {}), reduce(voice, { noise: 100 })]);
  const hiss = hissing.map((value, i) => value - quiet[i]);
  const under = inDb(levelOf(hiss.subarray(24_000, 48_000)) / levelOf(voice.subarray(0, 48_000)));
  // It follows the peaks of the voice, which are a little above its level.
  expect(under).toBeGreaterThan(-24);
  expect(under).toBeLessThan(-21);
  // Still there in a short gap between two words, and gone after a second.
  expect(levelOf(hiss.subarray(50_400, 51_600))).toBeGreaterThan(0.001);
  expect(loudest(hiss.subarray(96_000 + LATE))).toBeLessThan(1e-4);
});

it("sounds the same from the middle as from the start", async () => {
  const song = {
    vocal: arraySource(noise(96_000)),
    modules: [use("lo-fi", { rateHz: 11_025, wobble: 100, noise: 100 })],
  };
  const [whole] = await renderSong(song);
  const from = 50_001;
  const [part] = await renderSong({ ...song, from });
  const difference = part.map((value, i) => value - whole[from + i]);
  expect(inDb(levelOf(difference.subarray(0, 24_000)) / levelOf(whole))).toBeLessThan(-60);
});
