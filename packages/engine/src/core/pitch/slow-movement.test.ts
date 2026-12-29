import { expect, it } from "vitest";
import { toHz } from "./melody";
import { slowMovement } from "./slow-movement";

const HOPS_PER_SECOND = 200;

/** A voice at every hop, as a MIDI note with a fraction. */
const sung = (hops: number, noteAt: (seconds: number) => number) =>
  Float32Array.from({ length: hops }, (_, hop) => toHz(noteAt(hop / HOPS_PER_SECOND)));
const held = (note: number, hops: number) => new Uint8Array(hops).fill(note);

it.each([4, 5.5, 7, 8])("leaves out a swing of 50 cents at %d times a second", (hertz) => {
  const pitch = sung(200, (seconds) => 60.3 + 0.5 * Math.sin(2 * Math.PI * hertz * seconds));
  const slow = slowMovement(pitch, held(60, 200)).subarray(50, 150);
  for (const semitones of slow) expect(Math.abs(semitones - 0.3)).toBeLessThan(0.03);
});

it("follows a voice that glides", () => {
  const pitch = sung(200, (seconds) => 60 + 0.6 * seconds);
  const slow = slowMovement(pitch, held(60, 200));
  for (let hop = 50; hop < 150; hop++) {
    expect(Math.abs(slow[hop] - 0.003 * hop)).toBeLessThan(0.03);
  }
});

it("starts anew on every note and after every rest", () => {
  const pitch = Float32Array.of(
    ...sung(30, () => 60.4),
    ...sung(30, () => 61.8),
    ...new Float32Array(10),
    ...sung(30, () => 62.1),
  );
  const notes = Uint8Array.of(...held(60, 30), ...held(62, 30), ...held(0, 10), ...held(62, 30));
  const slow = slowMovement(pitch, notes);
  [0.4, 0.4, -0.2, -0.2, 0, 0.1, 0.1].forEach((semitones, i) => {
    expect(slow[[0, 29, 30, 59, 65, 70, 99][i]]).toBeCloseTo(semitones, 4);
  });
});
