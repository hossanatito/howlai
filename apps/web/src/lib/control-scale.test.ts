import { effects, nearestStep, type NumberSpec, type ParamSpec } from "@howlsai/engine";
import { presets } from "@howlsai/presets";
import { describe, expect, it } from "vitest";
import { sliderRange, toPosition, toText, toValue } from "./control-scale";

const controls = [...effects.values()].flatMap(({ type, params }) =>
  Object.entries(params).map(([name, spec]) => ({ type, name, spec })),
);
const sliders = controls.flatMap(({ type, name, spec }) =>
  spec.kind === "number" ? [{ type, name, spec }] : [],
);
const specOf = (type: string, name: string): ParamSpec => {
  const spec = effects.get(type)?.params[name];
  if (!spec) throw new Error(`${type} has no ${name}`);
  return spec;
};

/** Every value a control can have. Those of a "log" control have three digits. */
function valuesOf(spec: NumberSpec): number[] {
  const values = new Set<number>();
  for (let value = spec.min; value <= spec.max; value += spec.step) {
    values.add(nearestStep(spec, value));
  }
  return [...values, spec.max];
}

describe("sliders", () => {
  it.each(sliders)("go there and back for every value of $type $name", ({ type, name, spec }) => {
    const inPresets = presets.flatMap(({ modules }) =>
      modules
        .filter((module) => module.type === type && name in module.params)
        .map(({ params }) => params[name]),
    );
    const { min, max } = sliderRange(spec);
    for (const value of [...valuesOf(spec), ...inPresets]) {
      const position = toPosition(spec, Number(value));
      if (position < min || position > max) expect.fail(`${value} is at ${position}`);
      if (toValue(spec, position) !== value) {
        expect.fail(`${value} becomes ${toValue(spec, position)}`);
      }
    }
  });

  it.each(sliders)(
    "move $type $name with every press of a key, all the way to both ends",
    ({ spec }) => {
      const { min, max, step } = sliderRange(spec);
      const press = (value: number, direction: -1 | 1) => {
        // What the slider does with the value it was given.
        const at = (toPosition(spec, value) - min) / step;
        const isOnStep = Math.abs(at - Math.round(at)) < 1e-9;
        const between = direction > 0 ? Math.ceil(at) : Math.floor(at);
        const steps = isOnStep ? Math.round(at) + direction : between;
        return toValue(spec, Math.min(max, Math.max(min, min + steps * step)));
      };
      for (const [direction, end] of [
        [1, spec.max],
        [-1, spec.min],
      ] as const) {
        let value = spec.default;
        for (let presses = 0; value !== end; presses++) {
          const next = press(value, direction);
          if ((next - value) * direction <= 0) expect.fail(`stuck at ${value}`);
          if (presses > 1_000) expect.fail("It takes too long");
          value = next;
        }
      }
    },
  );

  it("give low frequencies as much room as high ones", () => {
    const lowCut = specOf("eq", "lowCutHz") as NumberSpec;
    const { min, max } = sliderRange(lowCut);
    const middle = toValue(lowCut, Math.round((min + max) / 2));
    expect(middle).toBeGreaterThan(80);
    expect(middle).toBeLessThan(100);
  });
});

describe("values", () => {
  it.each([
    ["eq", "bell1Db", -2, "−2 dB"],
    ["eq", "bell1Db", 2.5, "+2.5 dB"],
    ["eq", "bell1Db", 0, "0 dB"],
    ["eq", "bell1Q", 0.7, "0.7"],
    ["eq", "bell1Hz", 300, "300 Hz"],
    ["de-esser", "hz", 5_500, "5.5 kHz"],
    ["compressor", "thresholdDb", -22, "−22 dB"],
    ["compressor", "ratio", 2.5, "2.5 : 1"],
    ["reverb", "mix", 35, "35%"],
    ["reverb", "seconds", 3, "3 s"],
    ["delay", "timeMs", 380, "380 ms"],
    ["delay", "pingPong", true, "On"],
    ["pitch", "shift", 1, "+1 semitone"],
    ["pitch", "shift", -12, "−12 semitones"],
    ["pitch", "harmony1", "third above", "Third above"],
    ["pitch", "harmony1Side", -60, "60% left"],
    ["pitch", "harmony1Side", 100, "100% right"],
    ["pitch", "harmony1Side", 0, "Middle"],
    ["pitch", "robotNote", "key", "The song's key"],
  ])("are written the way people read them (%s %s %s)", (type, name, value, text) => {
    expect(toText(specOf(type, name), value)).toBe(text);
  });
});
