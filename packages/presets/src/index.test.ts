import { effects, parsePreset } from "@howlsai/engine";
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
