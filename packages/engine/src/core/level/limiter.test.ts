import { describe, expect, it } from "vitest";
import { loudest, noise, sine } from "../../testing/signals";
import { truePeakDb } from "../../testing/true-peak";
import { createBlock, type AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { Limiter, LIMITER_LATENCY_FRAMES } from "./limiter";

const TARGET = 10 ** (-1.4 / 20);
const second = SAMPLE_RATE;

/** A tone that starts abruptly, on neither its top nor its middle. */
const tone = (hz: number, amplitude: number, frames = second / 2) =>
  Float32Array.from(
    { length: frames },
    (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE + Math.PI / 4),
  );

const hotSignals: [name: string, signal: Float32Array][] = [
  ["noise", noise(second / 2, 3)],
  ["bursts of noise", noise(second, 4).map((value, i) => (i % 9_600 < 400 ? value : 0))],
  ...[55, 997, 7_001, 11_999, 17_000].map((hz): [string, Float32Array] => [
    `a tone of ${hz} Hz`,
    tone(hz, 2.5),
  ]),
];

describe("Limiter", () => {
  it("leaves audio below the ceiling exactly as it is, 264 frames later", () => {
    const input = [noise(20_000, 0.4, 1), noise(20_000, 0.4, 2)];
    expect(LIMITER_LATENCY_FRAMES).toBe(264);
    const output = run(new Limiter(2), pad(input));
    output.forEach((channel, index) => {
      expect(loudest(channel.subarray(0, 264))).toBe(0);
      expect(channel.slice(264)).toEqual(input[index]);
    });
  });

  it.each(hotSignals)("keeps the true peak of %s below -1 dB", (_, signal) => {
    const [output] = limit([signal]);
    expect(truePeakDb(output)).toBeLessThan(-1);
    expect(truePeakDb(output)).toBeGreaterThan(-2);
  });

  it("holds a steady tone 6 dB too loud at the ceiling", () => {
    const [output] = limit([tone(997, 2 * TARGET, second)]);
    const peak = 20 * Math.log10(loudest(output.subarray(4_800, second - 4_800)));
    expect(peak).toBeGreaterThan(-1.5);
    expect(peak).toBeLessThan(-1.3);
  });

  it("glides to a new ceiling", () => {
    const limiter = new Limiter(1);
    const block = [tone(997, 1, second)];
    const part = (from: number, to: number) => [block[0].subarray(from, to)];
    limiter.process(part(0, 24_000), 24_000);
    limiter.setCeiling(-13);
    limiter.process(part(24_000, second), 24_000);
    const peakDb = (from: number, to: number) => 20 * Math.log10(loudest(part(from, to)[0]));
    expect(peakDb(20_000, 24_000)).toBeCloseTo(-1.4, 0);
    // The new ceiling is under way within the 5 ms that the limiter looks ahead, and not before.
    expect(peakDb(24_000, 24_048)).toBeCloseTo(-1.4, 0);
    expect(peakDb(24_720 + 264, second)).toBeCloseTo(-13.4, 0);
    const bends = block[0].map((value, i) =>
      i < 24_000 ? 0 : Math.abs(value - 2 * block[0][i - 1] + block[0][i - 2]),
    );
    expect(loudest(bends)).toBeLessThan(0.02);
  });

  it("lets go within half a second", () => {
    const input = tone(997, 0.1, 2 * second);
    input.set(tone(997, 2 * TARGET, second));
    const [output] = limit([input]);
    const gainAt = (seconds: number) => {
      const from = seconds * second;
      return loudest(output.subarray(from, from + 480)) / loudest(input.subarray(from, from + 480));
    };
    expect(20 * Math.log10(gainAt(1.01))).toBeLessThan(-3);
    expect(20 * Math.log10(gainAt(1.5))).toBeGreaterThan(-0.1);
  });

  it("adds less than 1% distortion to a loud bass note", () => {
    const [output] = limit([sine(55, 2 * second, 2 * TARGET)]);
    const steady = output.subarray(second / 2, second / 2 + second);
    expect(distortion(steady, 55)).toBeLessThan(0.01);
  });

  it("turns both channels down together", () => {
    const loud = tone(997, 2 * TARGET, second);
    const quiet = tone(330, 0.1, second);
    const [, right] = limit([loud, quiet]);
    const gain = loudest(right.subarray(second / 2)) / 0.1;
    expect(20 * Math.log10(gain)).toBeCloseTo(-6, 0);
  });

  it("does not depend on the block size", () => {
    const input = [noise(9_600, 2, 1), noise(9_600, 0.5, 2)];
    const expected = limit(input);
    expect(limit(input, 128)).toEqual(expected);
    expect(limit(input, 1)).toEqual(expected);
  });

  it("forgets earlier audio on reset", () => {
    const input = [noise(4_800, 1.5, 1)];
    const limiter = new Limiter(1);
    run(limiter, [noise(4_801, 3, 2)]);
    limiter.reset();
    expect(run(limiter, input)).toEqual(run(new Limiter(1), input));
  });
});

/** What comes out for each frame that goes in, without the delay. */
function limit(input: AudioBlock, blockFrames = 512): Float32Array[] {
  const output = run(new Limiter(input.length), pad(input), blockFrames);
  return output.map((channel) => channel.slice(LIMITER_LATENCY_FRAMES));
}

function pad(input: AudioBlock): Float32Array[] {
  const padded = createBlock(input.length, input[0].length + LIMITER_LATENCY_FRAMES);
  padded.forEach((channel, index) => {
    channel.set(input[index]);
  });
  return padded;
}

function run(limiter: Limiter, input: AudioBlock, blockFrames = 512): Float32Array[] {
  const output = input.map((channel) => channel.slice());
  for (let from = 0; from < output[0].length; from += blockFrames) {
    const block = output.map((channel) => channel.subarray(from, from + blockFrames));
    limiter.process(block, block[0].length);
  }
  return output;
}

/** Everything in a second of sound besides the tone, compared with the tone. */
function distortion(sound: Float32Array, hz: number): number {
  let real = 0;
  let imaginary = 0;
  let energy = 0;
  sound.forEach((value, i) => {
    const angle = (2 * Math.PI * hz * i) / SAMPLE_RATE;
    real += value * Math.cos(angle);
    imaginary += value * Math.sin(angle);
    energy += value ** 2;
  });
  const toneEnergy = (2 * (real ** 2 + imaginary ** 2)) / sound.length;
  return Math.sqrt(Math.max(0, energy - toneEnergy) / toneEnergy);
}
