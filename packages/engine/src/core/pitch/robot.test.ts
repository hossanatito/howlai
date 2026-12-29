import { describe, expect, it } from "vitest";
import { impulse, noise, sine } from "../../testing";
import { Buzz, robotNote } from "./robot";

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const sung = (...notes: number[]) => Float32Array.from(notes, (note) => (note ? hz(note) : 0));

describe("the robot's note", () => {
  const cMajor = { root: 0, scale: "major" } as const;

  it("takes the root of the key, or the note sung most", () => {
    const melody = sung(0, 57, 57, 60, 64, 64, 64, 52, 0);
    expect(robotNote(melody, "key", cMajor)).toBe(60);
    // E is sung in two octaves.
    expect(robotNote(melody, "key", null) % 12).toBe(4);
    expect(robotNote(melody, "F♯", cMajor) % 12).toBe(6);
  });

  it("stays in the singer's octave", () => {
    for (const middle of [45, 52, 58, 65, 76]) {
      const melody = sung(middle - 3, middle, middle, middle, middle + 4);
      for (const [name, root] of [
        ["C", 0],
        ["E♭", 3],
        ["A", 9],
      ] as const) {
        const note = robotNote(melody, name, null);
        expect(note % 12).toBe(root);
        expect(Math.abs(note - middle)).toBeLessThanOrEqual(6);
      }
    }
  });

  it("is never too low to be heard as a note", () => {
    expect(robotNote(sung(36, 36), "C", null)).toBe(36);
    expect(robotNote(sung(30, 30), "A", null)).toBe(33);
    expect(robotNote(sung(30, 30), "G", null)).toBe(43);
  });

  it("has a note when nothing is sung", () => {
    const note = robotNote(new Float32Array(20), "key", null);
    expect(note % 12).toBe(0);
    expect(hz(note)).toBeGreaterThanOrEqual(55);
    expect(robotNote(new Float32Array(0), "key", { root: 7, scale: "minor" }) % 12).toBe(7);
  });
});

describe("the buzz", () => {
  const buzz = (input: Float32Array, period: number, amount: number) => {
    const output = Float32Array.from(input);
    const effect = new Buzz(1);
    effect.set(48_000 / period, amount);
    effect.reset();
    effect.process([output], output.length);
    return output;
  };

  it("repeats every sound once per period, a little softer each time", () => {
    const output = buzz(impulse(1_000), 200, 1);
    for (const [round, frame] of [0, 200, 400, 600].entries()) {
      expect(output[frame]).toBeCloseTo(0.15 * 0.85 ** round, 5);
    }
    expect(output.filter((value) => value !== 0)).toHaveLength(5);
  });

  it("reaches between two frames", () => {
    const output = buzz(impulse(1_000), 200.25, 1);
    expect(output[200]).toBeCloseTo(0.15 * 0.85 * 0.75, 5);
    expect(output[201]).toBeCloseTo(0.15 * 0.85 * 0.25, 5);
  });

  it("leaves a steady note as loud as it was, and is not there at 0", () => {
    const note = sine(240, 48_000, 0.5);
    const loudest = Math.max(...buzz(note, 200, 1).subarray(24_000));
    expect(loudest).toBeCloseTo(0.5, 2);
    expect(buzz(noise(4_800), 200, 0)).toEqual(noise(4_800));
  });

  it("goes over to another note without a click", () => {
    const effect = new Buzz(1);
    effect.set(110, 1);
    effect.reset();
    const output = sine(330, 48_000, 0.5);
    const steepest = (from: number, to: number) =>
      output.subarray(from, to).reduce((most, value, i) => {
        return i === 0 ? 0 : Math.max(most, Math.abs(value - output[from + i - 1]));
      }, 0);
    for (let at = 0; at < 48_000; at += 480) {
      if (at === 24_000) effect.set(165, 0.5);
      if (at === 36_000) effect.set(110, 0);
      effect.process([output.subarray(at, at + 480)], 480);
    }
    expect(steepest(24_000, 48_000)).toBeLessThan(1.2 * steepest(12_000, 24_000));
  });
});
