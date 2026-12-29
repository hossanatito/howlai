import { describe, expect, it } from "vitest";
import { nearestNote, NOTE_LENGTHS, noteMilliseconds } from "./note-lengths";

describe("the length of a note", () => {
  it.each([
    ["1/4", 120, 500],
    ["1/8", 120, 250],
    ["1/8 dotted", 120, 375],
    ["1/4 triplet", 120, 1_000 / 3],
    ["1/32", 104, 72.1],
    // Halved, as an echo remembers one second.
    ["1/2", 60, 1_000],
    ["1/1", 60, 1_000],
    ["1/4 dotted", 60, 750],
  ])("%s at %d beats a minute", (name, tempo, expected) => {
    expect(noteMilliseconds(name, tempo)).toBeCloseTo(expected, 1);
  });

  it.each([40, 240])("is between 20 and 1,000 ms for every note at %d", (tempo) => {
    for (const { name } of NOTE_LENGTHS) {
      expect(noteMilliseconds(name, tempo), name).toBeGreaterThanOrEqual(20);
      expect(noteMilliseconds(name, tempo), name).toBeLessThanOrEqual(1_000);
    }
  });
});

describe("the nearest note", () => {
  it.each([
    [145, 104, "1/16"],
    [145, 100, "1/16"],
    [290, 104, "1/8"],
    [380, 104, "1/8 dotted"],
    [180, 140, "1/16 dotted"],
  ])("to %d ms at %d beats a minute", (milliseconds, tempo, name) => {
    expect(nearestNote(milliseconds, tempo)).toBe(name);
  });

  it("is never a triplet, and always one that fits as it is", () => {
    for (const tempo of [40, 104, 240]) {
      for (let milliseconds = 20; milliseconds <= 1_000; milliseconds += 7) {
        const name = nearestNote(milliseconds, tempo);
        const note = NOTE_LENGTHS.find((length) => length.name === name);
        expect(note?.isTriplet).toBe(false);
        expect(((note?.beats ?? 0) * 60_000) / tempo).toBeLessThanOrEqual(1_000);
      }
    }
  });
});
