import {
  effects,
  withEffect,
  withParam,
  withSwitch,
  type Modules,
  type ParamSpec,
  type ParamValue,
} from "@howlsai/engine";
import { presets } from "@howlsai/presets";
import { describe, expect, it } from "vitest";
import { soundShape } from "./sound-shape";

const box = { width: 160, height: 56 };
const modulesOf = (presetId: string) => presets.find(({ id }) => id === presetId)?.modules ?? [];

/** The corners of an outline: along the top from left to right, then back along the bottom. */
function pointsOf(path: string) {
  expect(path).toMatch(/^M[\d. L]+Z$/);
  return path
    .slice(1, -1)
    .split("L")
    .map((point) => point.split(" ").map(Number));
}

const heightsOf = (path: string) => pointsOf(path).map(([, y]) => y);
const middleOf = (path: string) =>
  (Math.min(...heightsOf(path)) + Math.max(...heightsOf(path))) / 2;
const sizeOf = (path: string) => Math.max(...heightsOf(path)) - Math.min(...heightsOf(path));

function expectInside(paths: readonly string[], what: string) {
  for (const [x, y] of paths.flatMap(pointsOf)) {
    const isInside = x >= 0 && x <= box.width && y >= 0 && y <= box.height;
    if (!isInside) expect.fail(`${what} is at ${x}, ${y}`);
  }
}

describe("the shape of a sound", () => {
  it("is the plain howl without effects", () => {
    const paths = soundShape([], box);
    expect(paths).toHaveLength(1);
    expectInside(paths, "The howl");
    const heights = heightsOf(paths[0]);
    const [top, bottom] = [heights.slice(0, 220), heights.slice(220).reverse()];
    expect(bottom).toHaveLength(220);
    // Both sides mirror each other, and it takes up most of the box.
    top.forEach((y, i) => {
      expect(y + bottom[i]).toBeCloseTo(box.height, 0);
    });
    expect(sizeOf(paths[0])).toBeGreaterThan(box.height * 0.5);
  });

  it("is different for every preset", () => {
    const shapes = presets.map(({ id, modules }) => {
      const paths = soundShape(modules, box);
      expectInside(paths, id);
      return paths.join();
    });
    expect(new Set(shapes).size).toBe(presets.length);
  });

  it("has a strand for every singer, where they sing", () => {
    const [lead, above, below] = soundShape(modulesOf("worship-harmony"), box);
    expect(middleOf(above)).toBeLessThan(middleOf(lead));
    expect(middleOf(below)).toBeGreaterThan(middleOf(lead));
    expect(sizeOf(above)).toBeLessThan(sizeOf(lead));
    // They come in late, and still end where the picture ends.
    for (const strand of [lead, above, below]) {
      const [top, bottom] = heightsOf(strand).slice(219, 221);
      expect(bottom - top).toBeLessThan(2);
    }

    const twins = soundShape(modulesOf("octave-twins"), box);
    expect(twins).toHaveLength(2);
    expect(middleOf(twins[1])).toBeGreaterThan(middleOf(twins[0]));
  });

  it("is large for a deep voice and small for a high one", () => {
    const size = (id: string) => sizeOf(soundShape(modulesOf(id), box)[0]);
    expect(size("deep-voice")).toBeGreaterThan(size("clean"));
    expect(size("helium")).toBeLessThan(size("clean"));
  });

  it("rings on in a large room", () => {
    const end = (id: string) => sizeOfEnd(soundShape(modulesOf(id), box)[0]);
    expect(end("worship-hall")).toBeGreaterThan(2 * end("clean"));
  });

  it("does not show effects that are off", () => {
    for (const { id, modules } of presets) {
      const off = modules.reduce<Modules>((all, { type }) => withSwitch(all, type, false), modules);
      expect(soundShape(off, box), id).toEqual(soundShape([], box));
    }
  });

  it("stays in one piece at both ends of every control", () => {
    for (const { type, params, stage } of effects.values()) {
      const effect = stage === "voice" ? withSwitch([], type, true) : withEffect([], type);
      for (const [name, spec] of Object.entries(params)) {
        for (const value of extremesOf(spec)) {
          expectInside(soundShape(withParam(effect, type, name, value), box), `${type} ${name}`);
        }
      }
    }
  });

  it("stays in one piece with everything at its end", () => {
    for (const end of [0, -1]) {
      const all = [...effects.values()].map(({ type, params }) => ({
        type,
        bypass: false,
        params: Object.fromEntries(
          Object.entries(params).map(([name, spec]) => [name, extremesOf(spec).at(end) ?? 0]),
        ),
      }));
      expectInside(soundShape(all, box), "Everything");
    }
  });
});

/** How tall the last tenth is. */
function sizeOfEnd(path: string): number {
  const ys = pointsOf(path)
    .filter(([x]) => x > box.width * 0.88 && x < box.width * 0.95)
    .map(([, y]) => y);
  return Math.max(...ys) - Math.min(...ys);
}

function extremesOf(spec: ParamSpec): readonly ParamValue[] {
  if (spec.kind === "number") return [spec.min, spec.max];
  return spec.kind === "choice" ? spec.options : [false, true];
}
