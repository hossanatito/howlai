import { FRAMES_PER_PEAK } from "@howlsai/engine";
import { describe, expect, it } from "vitest";
import { columnLevels } from "./waveform-levels";

const peaks = Float32Array.of(0.1, 0.9, 0.2, 0.4);
const frames = 4 * FRAMES_PER_PEAK;
const levels = (start: number, length: number, columns: number) =>
  [...columnLevels({ peaks, start }, length, columns)].map((level) => Number(level.toFixed(3)));

describe("columnLevels", () => {
  it("shows every peak when there is room", () => {
    expect(levels(0, frames, 4)).toEqual([0.1, 0.9, 0.2, 0.4]);
  });

  it("never hides a loud moment when there is not", () => {
    expect(levels(0, frames, 2)).toEqual([0.9, 0.4]);
    expect(levels(0, frames, 1)).toEqual([0.9]);
  });

  it("repeats peaks when it is stretched out", () => {
    expect(levels(0, frames, 8)).toEqual([0.1, 0.1, 0.9, 0.9, 0.2, 0.2, 0.4, 0.4]);
  });

  it("places a track that starts later or earlier, with silence around it", () => {
    expect(levels(FRAMES_PER_PEAK, 2 * frames, 8)).toEqual([0, 0.1, 0.9, 0.2, 0.4, 0, 0, 0]);
    expect(levels(-FRAMES_PER_PEAK, frames, 4)).toEqual([0.9, 0.2, 0.4, 0]);
  });
});
