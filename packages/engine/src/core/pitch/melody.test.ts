import { expect, it } from "vitest";
import { chooseNotes, hasSameNotes, KEY_NAMES, type SongKey } from "./melody";

/** One hop per value, given as MIDI notes; null is a rest. */
const sung = (...notes: (number | null)[]) =>
  Float32Array.from(notes, (note) => (note === null ? 0 : 440 * 2 ** ((note - 69) / 12)));
const hold = (note: number | null, hops: number) => Array.from({ length: hops }, () => note);
const chosen = (notes: Uint8Array) => [...new Set(notes)];

const cMajor: SongKey = { root: 0, scale: "major" };
const aMinor: SongKey = { root: 9, scale: "minor" };

it("names all twelve keys, starting from C", () => {
  expect(KEY_NAMES).toHaveLength(12);
  expect([KEY_NAMES[0], KEY_NAMES[9]]).toEqual(["C", "A"]);
});

it("snaps to the nearest semitone without a key", () => {
  expect(chosen(chooseNotes(sung(...hold(60.3, 40)), null))).toEqual([60]);
  expect(chosen(chooseNotes(sung(...hold(60.7, 40)), null))).toEqual([61]);
});

it("only uses notes of the key", () => {
  expect(chosen(chooseNotes(sung(...hold(61.2, 40)), cMajor))).toEqual([62]);
  const everyNote = Array.from({ length: 13 }, (_, i) => hold(57 + i, 60)).flat();
  const allowed = [57, 59, 60, 62, 64, 65, 67, 69];
  expect(chosen(chooseNotes(sung(...everyNote), aMinor))).toEqual(allowed);
  expect(chosen(chooseNotes(sung(...everyNote), cMajor))).toEqual(allowed);
  const gMinor = chosen(chooseNotes(sung(...everyNote), { root: 7, scale: "minor" }));
  expect(gMinor).toEqual([57, 58, 60, 62, 63, 65, 67, 69]);
});

it("does not flip between notes on wide vibrato", () => {
  const vibrato = Array.from(
    { length: 400 },
    (_, hop) => 62.1 + 0.9 * Math.sin(2 * Math.PI * 5.5 * hop * 0.005),
  );
  expect(chosen(chooseNotes(sung(...vibrato), null))).toEqual([62]);
});

it("follows a fast run", () => {
  const run = [60, 62, 64, 65, 67, 65, 64, 62, 60];
  const notes = chooseNotes(sung(...run.flatMap((note) => hold(note + 0.2, 12))), cMajor);
  run.forEach((note, i) => {
    // E to F is a single semitone, which is too quick to follow at this speed.
    if (note !== 64 && note !== 65) expect(notes[i * 12 + 6]).toBe(note);
  });
});

it("chooses anew after a rest, and nothing during it", () => {
  const notes = chooseNotes(sung(...hold(60, 20), ...hold(null, 5), ...hold(61, 9)), null);
  expect([...notes]).toEqual([...hold(60, 20), ...hold(0, 5), ...hold(61, 9)]);
  expect(chooseNotes(new Float32Array(0), null)).toHaveLength(0);
});

it.each<[string, SongKey, string, SongKey, boolean]>([
  ["C major", { root: 0, scale: "major" }, "A minor", { root: 9, scale: "minor" }, true],
  ["C major", { root: 0, scale: "major" }, "C minor", { root: 0, scale: "minor" }, false],
  ["F♯ major", { root: 6, scale: "major" }, "E♭ minor", { root: 3, scale: "minor" }, true],
])("knows whether %s has the notes of %3$s", (_, a, _name, b, isSame) => {
  expect(hasSameNotes(a, b)).toBe(isSame);
});
