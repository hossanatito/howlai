import { expect, it } from "vitest";
import { chooseLevels } from "./levels";

const at = (loudness: number | null) => ({ loudness });

it("brings a voice to -16 and a beat to -18, up or down", () => {
  expect(chooseLevels(at(-30), at(-30))).toEqual({ vocalDb: 14, beatDb: 12 });
  expect(chooseLevels(at(-9), at(-6.5))).toEqual({ vocalDb: -7, beatDb: -11.5 });
});

it("boosts by 24 dB at most, and leaves silence alone", () => {
  expect(chooseLevels(at(-50), at(-60))).toEqual({ vocalDb: 24, beatDb: 24 });
  expect(chooseLevels(at(null), at(null))).toEqual({ vocalDb: 0, beatDb: 0 });
  expect(chooseLevels(null, null)).toEqual({ vocalDb: 0, beatDb: 0 });
});
