import { describe, expect, it } from "vitest";
import { drain, loudest, madeBeat, sine } from "../../testing";
import { toHz } from "../pitch/melody";
import { NoteListener } from "./held-notes";

const FRAMES = 8 * 48_000;

function notesOf(sound: Float32Array, blockFrames = 12_000) {
  const listener = new NoteListener();
  for (let at = 0; at < sound.length; at += blockFrames) {
    listener.add(sound.subarray(at, at + blockFrames));
  }
  return drain(listener.finish());
}

function chord(notes: readonly number[], cents = 0): Float32Array {
  const tones = notes.map((note) => sine(toHz(note + cents / 100), FRAMES, 0.1));
  return tones[0].map((_, i) => tones.reduce((sum, tone) => sum + tone[i], 0));
}

describe("the notes of a beat", () => {
  it("has a held A at A", () => {
    const { middle, tuningCents, tuningSureness } = notesOf(sine(440, FRAMES));
    expect(middle[9]).toBeGreaterThan(0.99);
    expect(Math.abs(tuningCents)).toBeLessThan(1);
    expect(tuningSureness).toBeGreaterThan(0.99);
  });

  it("hears a low C in the bass", () => {
    expect(notesOf(sine(65.41, FRAMES)).bass[0]).toBeGreaterThan(0.99);
  });

  it.each([-45, -20, 0, 35])("notices a chord that is %d cents off", (cents) => {
    const { middle, tuningCents } = notesOf(chord([57, 60, 64], cents));
    expect(Math.abs(tuningCents - cents)).toBeLessThan(2);
    expect(middle[9] + middle[0] + middle[4]).toBeGreaterThan(0.99);
  });

  it("leaves out what does not last", () => {
    const alone = chord([57, 60, 64]);
    const key = { root: 0, scale: "major" } as const;
    const [drums] = madeBeat("pop", FRAMES / 48_000, { key, tempo: 104, drumsOnly: true });
    expect(loudest(drums)).toBeGreaterThan(2 * loudest(alone));
    const expected = notesOf(alone).middle;
    notesOf(alone.map((value, i) => value + drums[i])).middle.forEach((share, note) => {
      expect(Math.abs(share - expected[note])).toBeLessThan(0.05);
    });
  });

  it("is empty in silence, and in next to no sound", () => {
    for (const frames of [0, 1, 1_000, FRAMES]) {
      const { middle, bass, tuningSureness, heldShare } = notesOf(new Float32Array(frames));
      expect([...middle, ...bass, tuningSureness, heldShare]).toEqual(Array(26).fill(0));
    }
  });

  it("does not depend on how the sound comes in", () => {
    const sound = chord([57, 60, 64], 12).map((value, i) => value * ((i % 24_000) / 24_000));
    expect(notesOf(sound, 128)).toEqual(notesOf(sound, 12_000));
  });
});
