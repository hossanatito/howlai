import { expect, it } from "vitest";
import { toNote } from "./melody";
import { slowMovement } from "./slow-movement";
import { tuneCurve } from "./tune-curve";

const A4 = 440;
const semitonesAbove = (semitones: number) => A4 * 2 ** (semitones / 12);
const fill = (value: number, hops: number) => new Float32Array(hops).fill(value);

it("lands on the note at every hop with speed 0", () => {
  const offsets = [0.3, -0.4, 0.1, 0.45];
  const pitch = Float32Array.from(offsets, semitonesAbove);
  const curve = tuneCurve(pitch, Uint8Array.of(69, 69, 69, 70), { speedMs: 0, amount: 1 });
  [-0.3, 0.4, -0.1, 0.55].forEach((shift, hop) => {
    expect(curve[hop]).toBeCloseTo(shift, 4);
  });
});

it("closes 63% of a step in the time that speed says", () => {
  const pitch = Float32Array.of(...fill(A4, 10), ...fill(semitonesAbove(1), 100));
  const notes = new Uint8Array(110).fill(69);
  const curve = tuneCurve(pitch, notes, { speedMs: 80, amount: 1 });
  expect(curve[9]).toBeCloseTo(0, 5);
  // 80 ms is 16 hops.
  const reached = curve.findIndex((shift) => shift <= -(1 - Math.exp(-1)) + 1e-4);
  expect(Math.abs(reached - (10 + 16))).toBeLessThanOrEqual(1);
});

it("does part of the way with a smaller amount, and nothing with none", () => {
  const pitch = fill(semitonesAbove(0.4), 5);
  const notes = new Uint8Array(5).fill(69);
  expect(tuneCurve(pitch, notes, { speedMs: 0, amount: 0.5 })[2]).toBeCloseTo(-0.2, 4);
  const none = tuneCurve(pitch, notes, { speedMs: 80, amount: 0 });
  expect(none.every((shift) => shift === 0)).toBe(true);
});

it("starts every sung stretch in tune", () => {
  const pitch = Float32Array.of(A4, A4, 0, semitonesAbove(0.4), semitonesAbove(0.4));
  const curve = tuneCurve(pitch, Uint8Array.of(69, 69, 0, 69, 69), { speedMs: 400, amount: 1 });
  expect(curve[2]).toBe(0);
  expect(curve[3]).toBeCloseTo(-0.4, 4);
});

/** A note of `hops`, sung 30 cents too high with a vibrato, and what is left of it after tuning. */
function tuneVibrato(hertz: number, hops: number, kept: number) {
  const turnAt = (hop: number) => (2 * Math.PI * hertz * hop) / 200 + 1;
  const pitch = Float32Array.from({ length: hops }, (_, hop) =>
    semitonesAbove(0.3 + 0.5 * Math.sin(turnAt(hop))),
  );
  const notes = new Uint8Array(hops).fill(69);
  const slow = slowMovement(pitch, notes);
  const swing = pitch.map((hz, hop) => (toNote(hz) - 69 - slow[hop]) * kept);
  const curve = tuneCurve(pitch, notes, { speedMs: 0, amount: 1, swing });
  // Only whole swings, or the middle would not be the mean.
  const hopsPerSwing = 200 / hertz;
  const length = Math.round(Math.floor((0.9 * hops) / hopsPerSwing) * hopsPerSwing);
  const from = Math.floor((hops - length) / 2);
  const tuned = Array.from({ length }, (_, i) => toNote(pitch[from + i]) - 69 + curve[from + i]);
  const middle = tuned.reduce((sum, value) => sum + value, 0) / length;
  const power = tuned.reduce((sum, value) => sum + (value - middle) ** 2, 0) / length;
  return { middleCents: 100 * middle, sizeCents: 100 * Math.sqrt(2 * power) };
}

it.each([4, 5.5, 7, 8])("keeps a vibrato of 50 cents at %d times a second", (hertz) => {
  for (const hops of [100, 200, 400]) {
    const { middleCents, sizeCents } = tuneVibrato(hertz, hops, 1);
    expect(Math.abs(sizeCents - 50), `${hops} hops`).toBeLessThan(5);
    expect(Math.abs(middleCents), `${hops} hops`).toBeLessThan(5);
  }
});

it("gives back half of a vibrato when asked for half", () => {
  expect(Math.abs(tuneVibrato(5.5, 400, 0.5).sizeCents - 25)).toBeLessThan(2.5);
});
