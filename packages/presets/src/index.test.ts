import {
  effects,
  nearestStep,
  parsePreset,
  songKeyUse,
  studyVoice,
  withEffect,
  withEffectMoved,
  withoutEffect,
  withParam,
  withSwitch,
  type AudioBlock,
  type Modules,
  type Preset,
} from "@howlsai/engine";
import { arraySource, drain, renderSong, sing } from "@howlsai/engine/testing";
import { describe, expect, it } from "vitest";
import { packs, presets } from "./index";

/** 20 ms. */
const WINDOW_FRAMES = 960;

describe("presets", () => {
  const parsed = presets.map((preset) => parsePreset(preset, effects));

  it("are all valid, down to every value", () => {
    // What a preset leaves out is filled in, so it only has to match in what it says.
    const effectsOf = ({ id, name, trimDb, modules }: Preset) => ({ id, name, trimDb, modules });
    expect(parsed).toMatchObject(presets.map(effectsOf));
  });

  it("have unique ids", () => {
    expect(new Set(parsed.map(({ id }) => id)).size).toBe(presets.length);
  });

  it("start with the untouched vocal", () => {
    expect(presets[0]).toMatchObject({ id: "clean", modules: [], trimDb: 0 });
  });

  it("have a pack each, except for the original, and a hint that fits on a card", () => {
    const inPack = (pack: string) => presets.filter((preset) => preset.pack === pack);
    expect(presets.filter(({ pack }) => pack === null)).toEqual([presets[0]]);
    expect(packs.flatMap(inPack)).toHaveLength(presets.length - 1);
    for (const pack of packs) expect(inPack(pack).length, pack).toBeGreaterThan(1);
    for (const { hint } of presets) {
      expect(hint).toMatch(/^[A-Z]/);
      expect(hint.length).toBeLessThanOrEqual(21);
    }
  });

  it("use the key of the song where they should", () => {
    const uses = Object.fromEntries(
      presets.map(({ name, modules }) => [name, songKeyUse(modules)]),
    );
    expect(uses).toEqual({
      Original: "none",
      "Soft Tune": "notes",
      "Hard Tune": "notes",
      Natural: "none",
      "Trap Upfront": "none",
      "Worship Hall": "none",
      "Trap Snap": "notes",
      "Worship Harmony": "harmony",
      Robot: "notes",
      Telephone: "none",
      "Lo-fi Tape": "none",
      "Deep Voice": "none",
      Helium: "none",
      "Octave Twins": "notes",
    });
  });

  it("only use values that the controls can show", () => {
    for (const { type, params } of presets.flatMap(({ modules }) => modules)) {
      for (const [name, spec] of Object.entries(effects.get(type)?.params ?? {})) {
        if (spec.kind !== "number" || !(name in params)) continue;
        expect(nearestStep(spec, Number(params[name])), `${type} ${name}`).toBe(params[name]);
      }
    }
  });

  it("use every effect once at most", () => {
    for (const { modules } of presets) {
      expect(new Set(modules.map(({ type }) => type)).size).toBe(modules.length);
    }
  });

  it("make use of every effect", () => {
    const used = new Set(parsed.flatMap(({ modules }) => modules.map(({ type }) => type)));
    expect([...used].sort()).toEqual([...effects.keys()].sort());
  });
});

it.each(presets)("$name is still a valid preset after any changes", (preset) => {
  const types = [...effects.keys()];
  /** The same row of numbers every time. */
  let seed = 1;
  const pick = <T>(list: readonly T[]): T => {
    seed = (seed * 16_807) % 2_147_483_647;
    return list[seed % list.length];
  };
  let modules: Modules = preset.modules;
  for (let changes = 0; changes < 200; changes++) {
    const type = pick(types);
    modules = pick([
      () => withParam(modules, type, pick(Object.keys(effects.get(type)?.params ?? {})), 0),
      () => withSwitch(modules, type, pick([true, false])),
      () => withEffect(modules, type),
      () => withoutEffect(modules, type),
      () => withEffectMoved(modules, type, pick([-1, 1] as const)),
    ])();
    expect(() => parsePreset({ ...preset, modules }, effects)).not.toThrow();
    expect(new Set(modules.map((module) => module.type)).size).toBe(modules.length);
  }
});

describe("playback from the middle", () => {
  /** Four notes over and over, with vibrato. */
  const melody = Float32Array.from({ length: 600 }, (_, hop) => {
    const semitones = [0, 4, 7, 5][Math.floor(hop / 40) % 4] + 0.3 * Math.sin(hop / 5.8);
    return 220 * 2 ** (semitones / 12);
  });
  const vocal = arraySource(sing(melody, { breath: 0.01 }));
  const voice = drain(studyVoice(vocal));

  it.each(presets)("does not begin with a burst with $name", async ({ modules }) => {
    const song = { vocal, voice, modules };
    const whole = await renderSong({ ...song, to: 131_000 });
    for (const from of [52_800, 76_800, 100_800, 130_000]) {
      const part = await renderSong({ ...song, from, to: from + WINDOW_FRAMES });
      const louderDb = energyDb(part, 0) - energyDb(whole, from);
      expect(louderDb).toBeLessThan(1);
      // It may be softer, because a large room takes long to fill.
      expect(louderDb).toBeGreaterThan(-4);
    }
  });
});

/** The energy of one window, on all channels together. */
function energyDb(block: AudioBlock, from: number): number {
  const energies = block.map((channel) =>
    channel.subarray(from, from + WINDOW_FRAMES).reduce((sum, value) => sum + value ** 2, 0),
  );
  return 10 * Math.log10(energies.reduce((sum, energy) => sum + energy));
}
