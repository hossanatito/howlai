import { expect, it } from "vitest";
import { vocalOffsetFrames } from "./alignment";

it("moves the take earlier by the time sound spent going out and coming back in", () => {
  expect(vocalOffsetFrames({ outputSeconds: 0.02, inputSeconds: 0.01 }, 48_000)).toBe(-1_440);
});

it("leaves the take in place when there is no delay", () => {
  expect(vocalOffsetFrames({ outputSeconds: 0, inputSeconds: 0 }, 48_000)).toBe(0);
});
