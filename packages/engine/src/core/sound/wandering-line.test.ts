import { expect, it } from "vitest";
import { noise, sine } from "../../testing";
import { WanderingLine } from "./wandering-line";

const play = (line: WanderingLine, input: Float32Array) => input.map((value) => line.next(value));

it("repeats a sound exactly where it is a whole number of frames late", () => {
  const input = noise(4_800);
  const line = new WanderingLine(() => 100);
  line.reset(0);
  const output = play(line, input);
  expect(output.subarray(0, 100)).toEqual(new Float32Array(100));
  expect(output.subarray(100)).toEqual(input.subarray(0, -100));
});

it("finds what lies between two frames", () => {
  const line = new WanderingLine(() => 100.4);
  line.reset(0);
  const output = play(line, sine(1_000, 4_800));
  for (let i = 200; i < output.length; i++) {
    const expected = 0.5 * Math.sin((2 * Math.PI * (i - 100.4)) / 48);
    expect(Math.abs(output[i] - expected)).toBeLessThan(1e-4);
  }
});

it("moves without a jump, and to the same places wherever it starts", () => {
  const lateness = (frame: number) => 300 + 100 * Math.sin(frame / 2_000);
  const input = sine(1_000, 48_000);
  const whole = new WanderingLine(lateness);
  whole.reset(0);
  const expected = play(whole, input);
  const steps = expected.map((value, i) => (i > 600 ? Math.abs(value - expected[i - 1]) : 0));
  // A tone of 1 kHz never moves faster than this. Here, it is up to 5% higher.
  expect(Math.max(...steps)).toBeLessThan(0.5 * ((2 * Math.PI) / 48) * 1.06);

  const from = 20_005;
  const part = new WanderingLine(lateness);
  part.reset(from);
  play(part, input.subarray(from)).forEach((value, i) => {
    if (i > 500) expect(Math.abs(value - expected[from + i])).toBeLessThan(1e-6);
  });
});
