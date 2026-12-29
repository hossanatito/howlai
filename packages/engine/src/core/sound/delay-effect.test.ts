import { describe, expect, it } from "vitest";
import {
  amplitudeAt,
  arraySource,
  describeModuleContract,
  loudest,
  noise,
  renderSong,
  runEffect,
  sine,
  use,
} from "../../testing";
import type { ParamValues } from "../params";
import { delayEffect, followsTempo, withTempo } from "./delay-effect";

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

describe("echoes in time", () => {
  it.each([
    [145, 104, 144.2],
    [145, 100, 150],
    [290, 104, 288.5],
    [380, 104, 432.7],
    [180, 140, 160.7],
  ])("move %d ms at %d beats a minute to %d ms", (timeMs, tempo, expected) => {
    const [{ params }] = withTempo([use("delay", { timeMs, followsBeat: true })], tempo);
    expect(params.timeMs).toBeCloseTo(expected, 1);
  });

  it("last as long as the note that was picked", () => {
    const echo = use("delay", { timeMs: 145, followsBeat: true, note: "1/8 triplet" });
    expect(withTempo([echo], 100)[0].params.timeMs).toBeCloseTo(200);
  });

  it("change nothing without a tempo, or in an echo that does not follow", () => {
    const modules = [use("delay", { timeMs: 145 }), use("delay", { followsBeat: true }), use("eq")];
    expect(withTempo(modules, null)).toEqual(modules);
    expect(withTempo(modules.slice(0, 1), 104)).toEqual(modules.slice(0, 1));
    expect(withTempo(modules, 104)[2]).toEqual(modules[2]);
  });

  it("have faded when the song ends", async () => {
    const vocal = noise(24_000);
    const echo = use("delay", { followsBeat: true, note: "1/1", feedback: 70, mix: 100 });
    const [left] = await renderSong({
      vocal: arraySource(vocal),
      modules: withTempo([echo], 40),
    });
    expect(20 * Math.log10(loudest(left.subarray(-2_400)) / loudest(vocal))).toBeLessThan(-75);
    expect(left.length).toBeGreaterThan(20 * 36_000);
  });

  it("count only while they can be heard", () => {
    const echo = use("delay", { followsBeat: true });
    expect(followsTempo([use("eq"), echo])).toBe(true);
    expect(followsTempo([{ ...echo, bypass: true }])).toBe(false);
    expect(followsTempo([use("delay")])).toBe(false);
  });
});
