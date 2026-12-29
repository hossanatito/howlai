import { effects, parsePreset, studyVoice, type AudioBlock } from "@howlsai/engine";
import { arraySource, drain, renderSong, sing } from "@howlsai/engine/testing";
import { describe, expect, it } from "vitest";
import { presets } from "./index";

describe("presets", () => {
  const parsed = presets.map((preset) => parsePreset(preset, effects));

  it("are all valid, down to every value", () => {
    // What a preset leaves out is filled in, so it only has to match in what it says.
    expect(parsed).toMatchObject(presets);
  });

  it("have unique ids", () => {
    expect(new Set(parsed.map(({ id }) => id)).size).toBe(presets.length);
  });

  it("start with the untouched vocal", () => {
    expect(presets[0]).toMatchObject({ id: "clean", modules: [], trimDb: 0 });
  });

  it("make use of every effect", () => {
    const used = new Set(parsed.flatMap(({ modules }) => modules.map(({ type }) => type)));
    expect([...used].sort()).toEqual([...effects.keys()].sort());
  });
});

describe("playback from the middle", () => {
  /** Four notes over and over, with vibrato, for 4 seconds. */
  const melody = Float32Array.from({ length: 800 }, (_, hop) => {
    const semitones = [0, 4, 7, 5][Math.floor(hop / 40) % 4] + 0.3 * Math.sin(hop / 5.8);
    return 220 * 2 ** (semitones / 12);
  });
  const vocal = arraySource(sing(melody, { breath: 0.01 }));
  const voice = drain(studyVoice(vocal));

  it.each(presets)("does not begin with a burst with $name", async ({ modules }) => {
    const song = { vocal, voice, modules };
    const whole = await renderSong(song);
    for (const from of [52_800, 76_800, 100_800, 130_000]) {
      const part = await renderSong({ ...song, from });
      const louderDb = energyDb(part, 0) - energyDb(whole, from);
      expect(louderDb).toBeLessThan(1);
      // It may be softer, because a large room takes long to fill.
      expect(louderDb).toBeGreaterThan(-4);
    }
  });
});

/** The energy of 20 ms, on all channels together. */
function energyDb(block: AudioBlock, from: number): number {
  const energies = block.map((channel) =>
    channel.subarray(from, from + 960).reduce((sum, value) => sum + value ** 2, 0),
  );
  return 10 * Math.log10(energies.reduce((sum, energy) => sum + energy));
}
