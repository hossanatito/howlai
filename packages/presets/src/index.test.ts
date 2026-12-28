import { createRegistry, parsePreset } from "@howlsai/engine";
import { describe, expect, it } from "vitest";
import { presets } from "./index";

describe("presets", () => {
  const parsed = presets.map((preset) => parsePreset(preset, createRegistry([])));

  it("are all valid", () => {
    expect(parsed).toEqual(presets);
  });

  it("have unique ids", () => {
    expect(new Set(parsed.map(({ id }) => id)).size).toBe(presets.length);
  });
});
