import { afterEach, describe, expect, it, vi } from "vitest";
import { createBrowserDeps } from "./browser-deps";
import { FIRST_FORMATS } from "./export-formats";

vi.mock("@/lib/services", () => ({ getServices: () => ({}) }));

const blocked = () => {
  throw new DOMException("Access is denied", "SecurityError");
};

describe("what the studio remembers on this device", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(globalThis, "localStorage");
  });

  it("comes back the next time", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    });
    const { deviceSettings } = createBrowserDeps();
    deviceSettings.lastNudgeMs = 40;
    deviceSettings.lastFormats = { mix: "m4a", vocal: "mp3" };
    const later = createBrowserDeps().deviceSettings;
    expect(later.lastNudgeMs).toBe(40);
    expect(later.lastFormats).toEqual({ mix: "m4a", vocal: "mp3" });
  });

  it.each([
    ["is blocked", { configurable: true, get: blocked }],
    ["is full", { configurable: true, value: { getItem: () => null, setItem: blocked } }],
  ])("is left out where localStorage %s", (_, property) => {
    Object.defineProperty(globalThis, "localStorage", property);
    const { deviceSettings } = createBrowserDeps();
    deviceSettings.lastNudgeMs = 40;
    deviceSettings.lastFormats = { mix: "wav", vocal: "wav" };
    expect(deviceSettings.lastNudgeMs).toBe(0);
    expect(deviceSettings.lastFormats).toEqual(FIRST_FORMATS);
  });
});
