import { describe, expect, it } from "vitest";
import { loudest, noise, sine } from "../testing/signals";
import { createResampler } from "./resampler";

function resample(input: Float32Array, fromRate: number, toRate: number, chunk = input.length) {
  const resampler = createResampler({ fromRate, toRate, channels: 1 });
  const parts: Float32Array[] = [];
  for (let start = 0; start < input.length; start += chunk) {
    const block = input.subarray(start, start + chunk);
    parts.push(resampler.process([block], block.length)[0]);
  }
  parts.push(resampler.flush()[0]);
  return Float32Array.from(parts.flatMap((part) => [...part]));
}

/** The middle of a signal, away from where it starts and stops. */
const middle = (signal: Float32Array) => signal.subarray(2_000, signal.length - 2_000);

describe("createResampler", () => {
  it("passes audio through untouched when the rates match", () => {
    const input = noise(1_000);
    expect(resample(input, 48_000, 48_000, 300)).toEqual(input);
  });

  it.each([44_100, 32_000, 16_000, 96_000])("keeps a tone in place from %i Hz", (fromRate) => {
    const output = resample(sine(1_000, fromRate, 0.5, fromRate), fromRate, 48_000);
    const ideal = sine(1_000, output.length, 0.5, 48_000);
    expect(loudest(middle(output.map((value, i) => value - ideal[i])))).toBeLessThan(0.001);
  });

  it("removes what the lower rate cannot carry", () => {
    const output = resample(sine(30_000, 48_000, 1, 96_000), 96_000, 48_000);
    expect(loudest(middle(output))).toBeLessThan(1e-4);
  });

  it("keeps the top of the audible range", () => {
    const output = resample(sine(18_000, 44_100, 0.5, 44_100), 44_100, 48_000);
    expect(loudest(middle(output))).toBeGreaterThan(0.49);
  });

  it("does not depend on how the input is cut up", () => {
    const input = noise(5_000);
    const whole = resample(input, 44_100, 48_000);
    expect(resample(input, 44_100, 48_000, 441)).toEqual(whole);
    expect(resample(input, 44_100, 48_000, 1)).toEqual(whole);
  });

  it.each([8_000, 16_000, 22_050, 44_100, 88_200, 96_000, 192_000])(
    "produces the right length from %i Hz",
    (fromRate) => {
      for (const frames of [0, 1, 1_001]) {
        const expected = Math.ceil((frames * 48_000) / fromRate);
        expect(resample(noise(frames), fromRate, 48_000)).toHaveLength(expected);
      }
    },
  );

  it("treats channels separately", () => {
    const resampler = createResampler({ fromRate: 44_100, toRate: 48_000, channels: 2 });
    const [left, right] = [noise(2_000, 0.5, 1), noise(2_000, 0.5, 2)];
    const parts = [resampler.process([left, right], 2_000), resampler.flush()];
    const joined = [0, 1].map((c) => Float32Array.from(parts.flatMap((part) => [...part[c]])));
    expect(joined).toEqual([resample(left, 44_100, 48_000), resample(right, 44_100, 48_000)]);
  });
});
