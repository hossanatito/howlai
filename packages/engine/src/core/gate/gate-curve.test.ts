import { expect, it } from "vitest";
import type { VoiceAnalysis } from "../voice/analysis";
import { gateCurve } from "./gate-curve";

const NORMAL = { sensitivityDb: 12, depthDb: 18 };
const CLOSED = 10 ** (-18 / 20);

/** A voice made of stretches: how many hops, how loud, and whether a note is sung. */
function voiceOf(...parts: readonly [hops: number, level: number, pitch?: number][]) {
  const spread = (value: (part: (typeof parts)[number]) => number) =>
    Float32Array.from(parts.flatMap((part) => new Array<number>(part[0]).fill(value(part))));
  return {
    pitch: spread(([, , pitch]) => pitch ?? 0),
    level: spread(([, level]) => level),
    noise: new Float32Array(0),
    pulses: new Float64Array(0),
  } satisfies VoiceAnalysis;
}

it("closes in a rest and opens in time for the next note", () => {
  const curve = gateCurve(voiceOf([100, -20, 200], [200, -60], [100, -20, 200]), NORMAL);
  expect(curve).toHaveLength(400);
  expect(curve.subarray(0, 129)).toEqual(new Float32Array(129).fill(1));
  expect(curve[290]).toBeCloseTo(CLOSED, 3);
  expect(curve[300]).toBe(1);
  expect(curve.subarray(300).every((gain) => gain === 1)).toBe(true);
});

it("opens for sounds without a note, if they are louder than the room", () => {
  const curve = gateCurve(voiceOf([200, -60], [12, -40], [200, -60], [100, -20, 200]), NORMAL);
  expect(curve[150]).toBeCloseTo(CLOSED, 3);
  expect(curve.subarray(200, 240).every((gain) => gain === 1)).toBe(true);
  expect(curve[390]).toBeCloseTo(CLOSED, 3);
  const quieter = gateCurve(voiceOf([200, -60], [12, -50], [200, -60], [100, -20, 200]), NORMAL);
  expect(quieter[205]).toBeCloseTo(CLOSED, 3);
});

it("can be more or less sensitive, and go down more or less", () => {
  const voice = voiceOf([200, -60], [12, -50], [200, -60], [100, -20, 200]);
  expect(gateCurve(voice, { sensitivityDb: 6, depthDb: 18 })[205]).toBe(1);
  expect(gateCurve(voice, { sensitivityDb: 12, depthDb: 6 })[205]).toBeCloseTo(0.501, 3);
  expect(gateCurve(voice, { sensitivityDb: 12, depthDb: 0 })[205]).toBe(1);
});

it("does not swallow quiet words when no notes are known", () => {
  const words = Array.from({ length: 20 }, (_, i) => [20, i % 2 ? -20 : -38] as const);
  const curve = gateCurve(
    voiceOf(...words.map(([hops, level]) => [hops, level] as [number, number])),
    NORMAL,
  );
  expect(curve.every((gain) => gain === 1)).toBe(true);
});

it("does not take quiet words for the room when the pauses were cut out", () => {
  const words = Array.from({ length: 10 }, () => [
    [60, -40],
    [40, -120],
  ]).flat() as [number, number][];
  const curve = gateCurve(voiceOf(...words, [400, -14, 200]), NORMAL);
  for (let word = 0; word < 1_000; word += 100) {
    expect(curve.subarray(word, word + 60).every((gain) => gain === 1)).toBe(true);
  }
});

it("knows the room when there is silence before and after the take", () => {
  const take = [
    [200, -60],
    [100, -20, 200],
    [200, -60],
  ] as [number, number][];
  const curve = gateCurve(voiceOf([400, -120], ...take, [400, -120]), NORMAL);
  expect(curve[500]).toBeCloseTo(CLOSED, 3);
  expect(curve[890]).toBeCloseTo(CLOSED, 3);
});

it.each([
  ["a take without a pause", voiceOf([400, -20, 200])],
  ["a take that is silent", voiceOf([400, -120])],
  [
    "a take with hardly any pause to learn from",
    voiceOf([200, -20, 200], [99, -60], [200, -20, 200]),
  ],
])("stays open in %s", (_, voice) => {
  expect(gateCurve(voice, NORMAL).every((gain) => gain === 1)).toBe(true);
});

it("starts open when the take starts with a word", () => {
  expect(gateCurve(voiceOf([100, -20, 200], [200, -60]), NORMAL)[0]).toBe(1);
  expect(gateCurve(voiceOf([200, -60], [100, -20, 200]), NORMAL)[0]).toBeCloseTo(CLOSED, 3);
});
