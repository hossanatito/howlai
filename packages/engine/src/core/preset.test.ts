import { describe, expect, it } from "vitest";
import { testDelay, testGain } from "../testing/test-modules";
import { createRegistry } from "./module";
import { parsePreset, PresetError } from "./preset";

const registry = createRegistry([testGain, testDelay]);

const preset = (overrides: object = {}) => ({
  version: 1,
  id: "loud",
  name: "Loud",
  modules: [{ type: "test-gain", bypass: false, params: { gainDb: 6 } }],
  ...overrides,
});

describe("createRegistry", () => {
  it("refuses two effects with the same type", () => {
    expect(() => createRegistry([testGain, testGain])).toThrow(/test-gain/);
  });
});

describe("parsePreset", () => {
  it("returns a valid preset unchanged", () => {
    expect(parsePreset(preset(), registry)).toEqual(preset());
  });

  it("fills in what an effect leaves out", () => {
    const parsed = parsePreset(preset({ modules: [{ type: "test-gain" }] }), registry);
    expect(parsed.modules).toEqual([{ type: "test-gain", bypass: false, params: { gainDb: 0 } }]);
  });

  it("clamps values that are out of range", () => {
    const modules = [{ type: "test-gain", params: { gainDb: 500 } }];
    expect(parsePreset(preset({ modules }), registry).modules[0].params.gainDb).toBe(24);
  });

  it.each([
    ["something that is not an object", null, /not a preset/],
    ["a version it does not know", preset({ version: 2 }), /version 2/],
    ["a missing name", preset({ name: "" }), /name/],
    ["a missing id", preset({ id: undefined }), /id/],
    ["modules that are not a list", preset({ modules: {} }), /modules/],
    ["an effect it does not know", preset({ modules: [{ type: "flanger" }] }), /flanger/],
    ["a module that is not an object", preset({ modules: ["eq"] }), /module 1/i],
  ])("rejects %s", (_, raw, message) => {
    expect(() => parsePreset(raw, registry)).toThrow(PresetError);
    expect(() => parsePreset(raw, registry)).toThrow(message);
  });
});
