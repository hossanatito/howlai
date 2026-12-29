import { expect, it } from "vitest";
import {
  arraySource,
  describeModuleContract,
  impulse,
  noise,
  powerDb,
  renderSong,
  runEffect,
  sine,
  sing,
  use,
} from "../../testing";
import type { ParamValues } from "../params";
import { doublerEffect } from "./doubler-effect";

/** How late the two copies are if they do not drift. */
const [LEFT, RIGHT] = [816, 1_248];

const double = (params: ParamValues, ...input: Float32Array[]) =>
  runEffect(doublerEffect, params, input);

describeModuleContract(doublerEffect, [
  { width: 100, drift: 100, level: 100 },
  { width: 0, drift: 0 },
]);

it("keeps the voice exactly as it is", async () => {
  const voice = noise(4_800);
  const output = await double({ drift: 0, level: 100 }, voice);
  // Until the first copy comes in, there is nothing else.
  for (const channel of output) {
    expect(channel.subarray(0, LEFT)).toEqual(voice.subarray(0, LEFT));
  }
});

it("puts one copy on each side", async () => {
  const [left, right] = await double({ drift: 0, level: 100 }, impulse(4_800));
  expect([left[0], left[LEFT], left[RIGHT]]).toEqual([1, 1, 0]);
  expect([right[0], right[LEFT], right[RIGHT]]).toEqual([1, 0, 1]);
});

it("doubles each side of a stereo voice on its own", async () => {
  const silence = new Float32Array(4_800);
  const [left, right] = await double({ drift: 0, level: 100 }, impulse(4_800), silence);
  expect([left[LEFT], left[RIGHT]]).toEqual([1, 0]);
  expect(right).toEqual(silence);
});

it("sits in the centre at a width of 0", async () => {
  const [left, right] = await double({ width: 0, drift: 0, level: 100 }, impulse(4_800));
  expect(left).toEqual(right);
  expect(left[LEFT]).toBeCloseTo(Math.SQRT1_2, 6);
  expect(left[RIGHT]).toBeCloseTo(Math.SQRT1_2, 6);
});

it("is as loud at any width", async () => {
  for (const width of [25, 50, 75]) {
    const [left, right] = await double({ width, drift: 0, level: 80 }, impulse(4_800));
    expect(Math.hypot(left[LEFT], right[LEFT])).toBeCloseTo(0.8, 6);
    expect(left[LEFT]).toBeGreaterThan(right[LEFT]);
  }
});

it("drifts by at most 18 cents", async () => {
  const tone = sine(1_000, 480_000);
  const output = await double({ drift: 100, level: 100 }, tone);
  const farthest = output.map((channel) => {
    const copy = channel.map((value, i) => value - tone[i]);
    const phases: number[] = [];
    for (let at = 4_800; at < copy.length; at += 480) phases.push(phaseAt(copy, at));
    const cents = phases.slice(1).map((phase, i) => {
      const turned = (phase - phases[i]) / (2 * Math.PI);
      // Ten periods later, a steady tone is back where it was.
      return 1_200 * Math.log2(1 + (turned - Math.round(turned)) / 10);
    });
    return Math.max(...cents.map(Math.abs));
  });
  for (const cents of farthest) expect(cents).toBeLessThan(18);
  expect(Math.max(...farthest)).toBeGreaterThan(12);
});

/** Where in its period a tone of 1 kHz is. */
function phaseAt(tone: Float32Array, at: number): number {
  let [re, im] = [0, 0];
  for (let i = 0; i < 480; i++) {
    const angle = (2 * Math.PI * i) / 48;
    re += tone[at + i] * Math.cos(angle);
    im -= tone[at + i] * Math.sin(angle);
  }
  return Math.atan2(im, re);
}

it("still sounds full in mono", async () => {
  const voice = sing(new Float32Array(600).fill(180));
  const [left, right] = await double({}, voice);
  const mono = left.map((value, i) => (value + right[i]) / 2);
  for (let hz = 150; hz < 8_000; hz *= 2 ** (1 / 3)) {
    const lost = powerDb(voice, hz, hz * 2 ** (1 / 3)) - powerDb(mono, hz, hz * 2 ** (1 / 3));
    expect(lost, `from ${Math.round(hz)} Hz`).toBeLessThan(6);
  }
});

it("sounds the same from the middle as from the start", async () => {
  const song = { vocal: arraySource(noise(96_000)), modules: [use("doubler", { drift: 100 })] };
  const whole = await renderSong(song);
  const from = 50_001;
  const part = await renderSong({ ...song, from });
  part.forEach((channel, c) => {
    channel.forEach((value, i) => {
      expect(Math.abs(value - whole[c][from + i])).toBeLessThan(1e-6);
    });
  });
});
