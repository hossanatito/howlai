import { describe, expect, it } from "vitest";
import { amplitudeAt, loudest, sine } from "../../testing";
import { StretchedReader } from "./stretched-reader";

const SIZE = 2 ** 17;
const FRAMES = 48_000;

/** Reads a second of a tone, starting between two frames. */
function readTone(hz: number, ratio: number): Float32Array {
  const ring = sine(hz, SIZE, 0.5);
  const reader = new StretchedReader();
  reader.setRatio(ratio);
  return Float32Array.from({ length: FRAMES }, (_, i) =>
    reader.read(ring, SIZE - 1, 100.3 + i * ratio),
  );
}

describe("reading at another speed", () => {
  it.each([0.5, 0.8, 1.5, 2])("reads a tone %s times as fast", (ratio) => {
    const tone = readTone(1_000, ratio);
    const heard = amplitudeAt(1_000 * ratio, tone);
    expect(Math.abs(20 * Math.log10(heard / 0.5))).toBeLessThan(0.1);
    // Whatever is not that tone, at any other pitch or loudness, is left over here.
    expect(loudest(withoutTone(tone, 1_000 * ratio))).toBeLessThan(0.001);
  });

  it("adds no false tones when reading fast", () => {
    // Twice as fast, this would be 30 kHz, and come back as 18 kHz.
    expect(loudest(readTone(15_000, 2))).toBeLessThan(0.5 / 1_000);
  });

  it("keeps the highs that still fit", () => {
    const heard = amplitudeAt(19_000, readTone(9_500, 2));
    expect(Math.abs(20 * Math.log10(heard / 0.5))).toBeLessThan(1);
  });

  it("reads before the start of a ring from its end", () => {
    const ring = sine(1_500, 1_024, 0.5);
    const reader = new StretchedReader();
    expect(reader.read(ring, 1_023, -5)).toBeCloseTo(ring[1_019], 2);
    expect(reader.read(ring, 1_023, 1_024 + 3)).toBeCloseTo(ring[3], 2);
  });
});

/** Takes a tone away that fits into the signal a whole number of times. */
function withoutTone(signal: Float32Array, hz: number): Float32Array {
  const step = (2 * Math.PI * hz) / 48_000;
  let [a, b] = [0, 0];
  signal.forEach((value, i) => {
    a += (2 * value * Math.cos(step * i)) / signal.length;
    b += (2 * value * Math.sin(step * i)) / signal.length;
  });
  return signal.map((value, i) => value - a * Math.cos(step * i) - b * Math.sin(step * i));
}
