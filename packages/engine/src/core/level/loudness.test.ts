import { describe, expect, it } from "vitest";
import { noise, sine } from "../../testing/signals";
import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { LoudnessMeter } from "./loudness";

type Part = readonly [seconds: number, dbfs: number];

/** Test signals from EBU Tech 3341: stretches of a 997 Hz tone. */
// prettier-ignore
const ebuCases: { name: number; parts: Part[]; loudness: number }[] = [
  { name: 1, parts: [[20, -23]], loudness: -23 },
  { name: 2, parts: [[20, -33]], loudness: -33 },
  { name: 3, parts: [[10, -36], [60, -23], [10, -36]], loudness: -23 },
  { name: 4, parts: [[10, -72], [10, -36], [60, -23], [10, -36], [10, -72]], loudness: -23 },
  { name: 5, parts: [[20, -26], [20.1, -20], [20, -26]], loudness: -23 },
];

describe("LoudnessMeter", () => {
  it.each(ebuCases)("reads test signal $name within 0.1 LU", ({ parts, loudness }) => {
    const signal = tone(...parts);
    expectLoudness(measure([signal, signal]), loudness);
  });

  it("counts a mono signal on both speakers", () => {
    expectLoudness(measure([tone([20, -23])]), -23);
  });

  it("adds up what the two speakers play", () => {
    const signal = tone([5, -23]);
    expectLoudness(measure([signal, new Float32Array(signal.length)]), -23 - 3.01);
  });

  it("does not depend on how the audio is cut into blocks", () => {
    const signal = [tone([1.234, -20]), tone([1.234, -30])];
    const expected = measure(signal, 16_384);
    expect(expected).not.toBeNull();
    expect(measure(signal, 1_000)).toBe(expected);
    expect(measure(signal, 128)).toBe(expected);
  });

  it("measures audio shorter than one block", () => {
    expect(measure([tone([0.1, -20])])).toBeCloseTo(-20, 0);
  });

  it.each([
    ["silence", [new Float32Array(SAMPLE_RATE)]],
    ["next to silence", [tone([1, -80])]],
    ["no audio", []],
    ["a broken recording", [tone([1, -20]).fill(NaN, 0, 1)]],
  ])("hears nothing in %s", (_, signal) => {
    expect(measure(signal)).toBeNull();
  });
});

it("is about as quick on silence as on sound", () => {
  // Once a filter has died away to almost nothing, some processors are many times slower.
  const sound = noise(120 * SAMPLE_RATE);
  const silence = sound.map((sample, frame) => (frame < SAMPLE_RATE ? sample : 0));
  const time = (signal: Float32Array) =>
    Math.min(
      ...[1, 2, 3].map(() => {
        const start = performance.now();
        measure([signal]);
        return performance.now() - start;
      }),
    );
  expect(time(silence)).toBeLessThan(5 * time(sound));
});

function expectLoudness(actual: number | null, expected: number) {
  expect(Math.abs((actual ?? NaN) - expected)).toBeLessThan(0.1);
}

function tone(...parts: Part[]): Float32Array {
  const stretches = parts.map(([seconds, dbfs]) =>
    sine(997, Math.round(seconds * SAMPLE_RATE), 10 ** (dbfs / 20)),
  );
  const signal = new Float32Array(stretches.reduce((sum, { length }) => sum + length, 0));
  let from = 0;
  for (const stretch of stretches) {
    signal.set(stretch, from);
    from += stretch.length;
  }
  return signal;
}

function measure(signal: AudioBlock, blockFrames = 16_384): number | null {
  const meter = new LoudnessMeter();
  const length = signal.length > 0 ? signal[0].length : 0;
  for (let from = 0; from < length; from += blockFrames) {
    const block = signal.map((channel) => channel.subarray(from, from + blockFrames));
    meter.add(block, block[0].length);
  }
  return meter.finish();
}
