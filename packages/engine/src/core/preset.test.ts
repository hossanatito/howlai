import { describe, expect, it } from "vitest";
import { testDelay, testGain } from "../testing/test-modules";
import { createRegistry, type ModuleDefinition } from "./module";
import { parsePreset, PresetError } from "./preset";

const registry = createRegistry([testGain, testDelay]);

const preset = (overrides: object = {}) => ({
  version: 1,
  id: "loud",
  name: "Loud",
  trimDb: -2,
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

  it("reads a preset without a trim as 0, and keeps a trim within range", () => {
    const trimOf = (trimDb: unknown) => parsePreset(preset({ trimDb }), registry).trimDb;
    expect(trimOf(undefined)).toBe(0);
    expect(trimOf("loud")).toBe(0);
    expect(trimOf(3.5)).toBe(3.5);
    expect(trimOf(-40)).toBe(-12);
    expect(trimOf(40)).toBe(12);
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

  it.each([
    ["after a sound effect", ["test-gain", "gate"], /"gate" must come before "test-gain"/],
    ["in the wrong order", ["pitch", "gate"], /"gate" must come before "pitch"/],
    ["twice", ["gate", "gate"], /"gate" twice/],
  ])("rejects voice effects that come %s", (_, types, message) => {
    const voice = (type: string): ModuleDefinition => ({ ...testGain, type, stage: "voice" });
    const withVoice = createRegistry([voice("gate"), voice("pitch"), testGain, testDelay]);
    const parse = (...order: string[]) =>
      parsePreset(preset({ modules: order.map((type) => ({ type })) }), withVoice);
    expect(() => parse(...types)).toThrow(PresetError);
    expect(() => parse(...types)).toThrow(message);
    expect(parse("gate", "pitch", "test-gain", "test-gain").modules).toHaveLength(4);
    expect(parse("pitch", "test-delay").modules).toHaveLength(2);
  });
});
