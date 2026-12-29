import { describe, expect, it } from "vitest";
import { harmonyNotes, INTERVALS, type Interval } from "./harmony";

const cMajor = { root: 0, scale: "major" } as const;
const aMinor = { root: 9, scale: "minor" } as const;

const harmonyOf = (
  interval: Interval,
  key: Parameters<typeof harmonyNotes>[2],
  ...notes: number[]
) => [...harmonyNotes(Uint8Array.from(notes), interval, key)];

describe("harmonies", () => {
  it("sings thirds and sixths that belong to the key", () => {
    // C, D, E and G become E, F, G and B.
    expect(harmonyOf("third above", cMajor, 60, 62, 64, 67)).toEqual([64, 65, 67, 71]);
    expect(harmonyOf("sixth above", cMajor, 60, 62, 64, 67)).toEqual([69, 71, 72, 76]);
    // A, B, C and E become F, G, A and C.
    expect(harmonyOf("third below", aMinor, 69, 71, 72, 76)).toEqual([65, 67, 69, 72]);
    expect(harmonyOf("sixth below", aMinor, 69, 71, 72, 76)).toEqual([60, 62, 64, 67]);
    expect(harmonyOf("fourth below", cMajor, 60)).toEqual([55]);
    expect(harmonyOf("fifth above", cMajor, 60, 71)).toEqual([67, 77]);
  });

  it("sings a fifth above and an octave below without a key", () => {
    for (const interval of INTERVALS) {
      const moves = { above: 7, below: -12 };
      const [name, side] = interval.split(" ");
      if (interval === "off") continue;
      const move = name === "octave" && side === "above" ? 12 : moves[side as "above" | "below"];
      expect(harmonyOf(interval, null, 60, 61), interval).toEqual([60 + move, 61 + move]);
    }
  });

  it("keeps octaves pure, and takes a note outside the key for the one below it", () => {
    expect(harmonyOf("octave above", cMajor, 60, 61)).toEqual([72, 73]);
    expect(harmonyOf("octave below", cMajor, 60, 61)).toEqual([48, 49]);
    expect(harmonyOf("third above", cMajor, 61)).toEqual([64]);
  });

  it("stays silent where nothing is sung", () => {
    expect(harmonyOf("third above", cMajor, 0, 60, 0)).toEqual([0, 64, 0]);
    expect(harmonyOf("fifth above", null, 0)).toEqual([0]);
  });
});
