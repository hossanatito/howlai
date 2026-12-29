import { expect, it } from "vitest";
import { sine } from "./signals";
import { truePeakDb } from "./true-peak";

it("finds the top of a tone between its samples", () => {
  // Every sample is 3 dB below the top.
  const tone = Float32Array.of(1, 1, -1, -1);
  const signal = Float32Array.from({ length: 4_800 }, (_, i) => fadeIn(i) * tone[i % 4]);
  expect(truePeakDb(signal)).toBeCloseTo(3.01, 1);
});

it("reads a low tone like its samples", () => {
  expect(truePeakDb(sine(997, 4_800, 0.5).map((value, i) => value * fadeIn(i)))).toBeCloseTo(
    -6.02,
    1,
  );
});

/** Up and down again, because a tone that starts at once peaks higher there. */
function fadeIn(frame: number): number {
  return Math.sin((Math.PI * frame) / 4_800);
}
