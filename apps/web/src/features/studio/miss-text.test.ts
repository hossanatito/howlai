import type { Miss } from "@howlsai/engine";
import { expect, it } from "vitest";
import { countText, missText } from "./miss-text";

it.each<[number, Miss["where"], string]>([
  [-29, "all", "A little flat"],
  [-50, "all", "Flat"],
  [30, "all", "A little sharp"],
  [61, "all", "Sharp"],
  [44, "end", "Sharp at the end"],
  [-60, "start", "Flat at the start"],
])("says of %d cents (%s): %s", (cents, where, text) => {
  expect(missText({ startFrame: 0, endFrame: 48_000, cents, where })).toBe(text);
});

it.each([
  [14, null, "14 notes to work on."],
  [1, null, "1 note to work on."],
  [14, 20, "14 notes to work on. Your last take had 20."],
  [0, null, "Right on the notes. Nothing to fix."],
  [0, 6, "Right on the notes. Nothing to fix. Your last take had 6."],
])("counts %d notes after %s", (count, last, text) => {
  expect(countText(count, last)).toBe(text);
});
