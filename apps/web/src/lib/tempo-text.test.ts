import { describe, expect, it } from "vitest";
import { clampTempo, fromTempoText, toTempoText } from "./tempo-text";

describe("a tempo as text", () => {
  it.each([
    ["92,5", 92.5],
    ["92.5", 92.5],
    [" 104 ", 104],
    ["104.", 104],
    ["0", 40],
    ["999", 240],
    ["", null],
    [".", null],
    ["abc", null],
    ["-5", null],
    ["1e2", null],
    ["104 bpm", null],
    ["1,204.5", null],
  ])("reads %j as %j", (text, tempo) => {
    expect(fromTempoText(text)).toBe(tempo);
  });

  it.each([
    [103.98, "104"],
    [104.04, "104"],
    [92.5, "92.5"],
    [92.44, "92.4"],
    [null, ""],
  ])("shows %j as %j", (tempo, text) => {
    expect(toTempoText(tempo)).toBe(text);
  });

  it("keeps two decimals, within the range", () => {
    expect([39, 92.504, 103.987, 241].map(clampTempo)).toEqual([40, 92.5, 103.99, 240]);
  });
});
