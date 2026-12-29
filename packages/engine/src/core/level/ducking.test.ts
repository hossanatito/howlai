import { describe, expect, it } from "vitest";
import { FRAMES_PER_PEAK } from "../constants";
import { DuckCurve } from "./ducking";

/** How far the beat is down at a peak of the waveform. */
const at = (curve: DuckCurve, peak: number) => curve.at(peak * FRAMES_PER_PEAK);
const peaksOf = (length: number, valueAt: (peak: number) => number) =>
  Float32Array.from({ length }, (_, peak) => valueAt(peak));

it("goes down just before a word and comes back after it", () => {
  const word = peaksOf(200, (peak) => (peak >= 20 && peak < 40 ? 0.5 : 0));
  const curve = new DuckCurve(word, 0);
  expect(at(curve, 0)).toBe(0);
  expect(at(curve, 16)).toBe(0);
  expect(at(curve, 18)).toBeGreaterThan(0.5);
  expect(at(curve, 20)).toBeGreaterThan(0.8);
  expect(at(curve, 45)).toBeGreaterThan(0.99);
  expect(at(curve, 80)).toBeLessThan(0.2);
  expect(at(curve, 180)).toBeLessThan(0.001);
});

it("bridges the gaps between words", () => {
  const words = peaksOf(100, (peak) => (peak % 20 < 12 ? 0.5 : 0));
  const curve = new DuckCurve(words, 0);
  for (let peak = 10; peak < 90; peak++) expect(at(curve, peak)).toBeGreaterThan(0.95);
});

it("follows the level the take is played at", () => {
  const whisper = peaksOf(50, () => 0.01);
  expect(at(new DuckCurve(whisper, 0), 30)).toBe(0);
  expect(at(new DuckCurve(whisper, 24), 30)).toBeCloseTo(1, 4);
});

it("is not fooled by hiss", () => {
  const curve = new DuckCurve(
    peaksOf(100, () => 0.0316),
    0,
  );
  for (let peak = 0; peak < 100; peak++) expect(at(curve, peak)).toBe(0);
});

describe("a soft verse before a loud chorus", () => {
  const VERSE = 400;
  const BREAK = 600;
  const isWord = (peak: number) => peak % 20 < 12;
  /** 20 dB softer in the verse, and a break between the two. `room` is what else can be heard. */
  const song = (room: (peak: number) => number) =>
    peaksOf(1_000, (peak) => {
      if (peak >= VERSE && peak < BREAK) return room(peak);
      return isWord(peak) ? (peak < VERSE ? 0.025 : 0.25) : room(peak);
    });

  it.each([
    ["in a quiet room", song(() => 0.001)],
    ["with its pauses cut out", song(() => 0)],
    ["after a long silence", Float32Array.of(...new Float32Array(500), ...song(() => 0.002))],
  ])("gets room as well %s", (_, peaks) => {
    const curve = new DuckCurve(peaks, 0);
    const start = peaks.length - 1_000;
    for (let peak = 10; peak < VERSE - 10; peak++) {
      expect(at(curve, start + peak)).toBeGreaterThan(0.95);
    }
    expect(at(curve, start + BREAK - 20)).toBeLessThan(0.001);
  });

  it.each([
    ["noise", (): number => 0.02],
    ["a beat from the headphones", (peak: number): number => (peak % 23 === 0 ? 0.018 : 0.001)],
  ])("does not take %s for a voice", (_, room) => {
    for (const peaks of [song(room), Float32Array.of(...new Float32Array(500), ...song(room))]) {
      const curve = new DuckCurve(peaks, 0);
      const start = peaks.length - 1_000;
      for (let peak = VERSE + 80; peak < BREAK - 10; peak++) {
        expect(at(curve, start + peak)).toBeLessThan(0.05);
      }
    }
  });
});

it("covers a take that begins and ends with a word", () => {
  const curve = new DuckCurve(
    peaksOf(20, () => 0.5),
    0,
  );
  expect(curve.at(-2_048)).toBeGreaterThan(0.3);
  expect(curve.at(-480_000)).toBe(0);
  expect(at(curve, 25)).toBeGreaterThan(0.99);
  expect(at(curve, 20 + 141)).toBeLessThan(0.001);
  expect(curve.at(4_800_000)).toBe(0);
});

it("never jumps", () => {
  const curve = new DuckCurve(
    peaksOf(20, () => 0.5),
    0,
  );
  let last = 0;
  for (let frame = -8_000; frame < 200_000; frame++) {
    const now = curve.at(frame);
    expect(Math.abs(now - last)).toBeLessThan(0.0011);
    last = now;
  }
});
