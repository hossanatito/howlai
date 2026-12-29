import { SAMPLE_RATE, type Singing } from "@howlsai/engine";
import { expect, it } from "vitest";
import { rowsFor, viewAround } from "./pitch-picture";

const A_MINOR = { root: 9, scale: "minor" } as const;

/** What is in view, all in seconds. */
function secondsInView(position: number, length: number, isPaged = false) {
  const { from, to } = viewAround(position * SAMPLE_RATE, length * SAMPLE_RATE, isPaged);
  return [from / SAMPLE_RATE, to / SAMPLE_RATE];
}

const singing = (...notes: number[]): Singing => ({
  line: new Float32Array(),
  notes: notes.map((note, i) => ({ startFrame: i, endFrame: i + 1, note, miss: null })),
  hasHeldNotes: true,
});

it("keeps the playhead at three seconds, except at both ends", () => {
  expect(secondsInView(20, 60)).toEqual([17, 27]);
  expect(secondsInView(1, 60)).toEqual([0, 10]);
  expect(secondsInView(59, 60)).toEqual([50, 60]);
  expect(secondsInView(2, 4)).toEqual([0, 10]);
});

it("turns pages with reduced motion", () => {
  expect(secondsInView(9.9, 60, true)).toEqual([0, 10]);
  expect(secondsInView(10, 60, true)).toEqual([10, 20]);
  // The end belongs to the last page, not to an empty one.
  expect(secondsInView(60, 60, true)).toEqual([50, 60]);
});

it("shows at least an octave, and all of three", () => {
  const one = rowsFor(singing(60), null, 208);
  expect(one.high - one.low + 1).toBe(12);
  expect(one.low).toBeLessThan(60);
  expect(one.high).toBeGreaterThan(60);
  expect(rowsFor(singing(48, 84), null, 208)).toMatchObject({ low: 47, high: 85 });
  expect(rowsFor(singing(), null, 208).high).toBeGreaterThan(0);
});

it("shows where somebody speaks who holds no note", () => {
  const line = Float32Array.of(0, 43.2, 47, 50.4, 0);
  const { low, high } = rowsFor({ ...singing(), line }, null, 208);
  expect(low).toBeLessThan(43);
  expect(high).toBeGreaterThan(50);
  expect(high - low + 1).toBe(12);
});

it("names the root first where there is little room", () => {
  expect(rowsFor(singing(48, 84), A_MINOR, 208).named).toEqual([57, 69, 81]);
  // A and C and E, two octaves of them.
  expect(rowsFor(singing(57, 79), A_MINOR, 208).named).toEqual([57, 60, 64, 69, 72, 76]);
  // 14 rows with room for all of A, B, C, D, E, F and G.
  expect(rowsFor(singing(58, 69), A_MINOR, 320).named).toEqual([57, 59, 60, 62, 64, 65, 67, 69]);
});

it("names every semitone without a key", () => {
  expect(rowsFor(singing(61, 70), null, 320).named).toEqual([
    60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71,
  ]);
});
