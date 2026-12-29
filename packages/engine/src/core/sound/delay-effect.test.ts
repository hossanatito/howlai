import { expect, it } from "vitest";
import { amplitudeAt, describeModuleContract, noise, runEffect, sine } from "../../testing";
import type { ParamValues } from "../params";
import { delayEffect } from "./delay-effect";

const ECHO = 12_000;
const inDb = (gain: number) => 20 * Math.log10(gain);

/** 50 ms of a tone, then silence. */
function burst(hz: number): Float32Array {
  const audio = new Float32Array(5 * ECHO);
  audio.set(sine(hz, 2_400));
  return audio;
}

/** How loud the voice and each of its echoes are on both sides, next to the voice. */
async function echoes(hz: number, params: ParamValues): Promise<number[][]> {
  const input = burst(hz);
  const output = await runEffect(delayEffect, { mix: 100, ...params }, [input]);
  return [0, 1, 2, 3].map((echo) =>
    output.map((channel) => {
      const from = echo * ECHO + 960;
      return amplitudeAt(hz, channel.subarray(from, from + 960)) / 0.5;
    }),
  );
}

describeModuleContract(delayEffect, [
  { timeMs: 1_000, feedback: 70, brightness: 100, mix: 100 },
  { timeMs: 20, feedback: 0 },
  { pingPong: true, feedback: 60 },
]);

it("repeats at the right time, each echo quieter", async () => {
  const params = { feedback: 50, brightness: 100 };
  const [output] = await runEffect(delayEffect, { mix: 100, ...params }, [burst(1_000)]);
  expect(output.subarray(2_400, ECHO)).toEqual(new Float32Array(ECHO - 2_400));
  // The first sample of the tone is 0.
  expect(output[ECHO + 1]).toBeGreaterThan(0);
  const levels = await echoes(1_000, params);
  levels.forEach(([left, right], echo) => {
    expect(right).toBe(left);
    const expected = echo === 0 ? 0 : -6 * (echo - 1);
    expect(Math.abs(inDb(left) - expected)).toBeLessThan(1);
  });
});

it("bounces from left to right", async () => {
  const [, first, second, third] = await echoes(1_000, {
    feedback: 50,
    brightness: 100,
    pingPong: true,
  });
  expect(Math.abs(inDb(first[0]))).toBeLessThan(1);
  expect(first[1]).toBe(0);
  expect(Math.abs(inDb(second[1] / first[0]) + 6)).toBeLessThan(1);
  expect(second[0]).toBeLessThan(0.001);
  expect(Math.abs(inDb(third[0] / second[1]) + 6)).toBeLessThan(1);
  expect(third[1]).toBeLessThan(0.001);
});

it("starts to bounce with both sides together", async () => {
  const left = burst(1_000);
  const right = new Float32Array(left.length);
  const params = { mix: 100, brightness: 100, pingPong: true };
  const output = await runEffect(delayEffect, params, [left, right]);
  const first = output.map((channel) =>
    amplitudeAt(1_000, channel.subarray(ECHO + 960, ECHO + 1_920)),
  );
  expect(first[0]).toBeCloseTo(0.25, 1);
  expect(first[1]).toBe(0);
});

it("gets duller with every echo", async () => {
  const fallDb = async (hz: number) => {
    const [, first, second] = await echoes(hz, { feedback: 70, brightness: 0 });
    return inDb(first[0] / second[0]);
  };
  expect(await fallDb(5_000)).toBeGreaterThan((await fallDb(500)) + 6);
});

it("keeps the voice exactly as it is", async () => {
  const voice = noise(ECHO);
  expect(await runEffect(delayEffect, { mix: 100 }, [voice])).toEqual([voice, voice]);
});
