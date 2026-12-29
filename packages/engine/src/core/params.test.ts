import { describe, expect, it } from "vitest";
import { nearestStep, resolveParams, sameValues, type ParamSchema } from "./params";

const schema = {
  gain: { kind: "number", label: "Gain", min: -12, max: 12, default: 0, unit: "dB", step: 0.5 },
  mode: { kind: "choice", label: "Mode", options: ["soft", "hard"], default: "soft" },
  glide: { kind: "switch", label: "Glide", default: true },
} satisfies ParamSchema;

describe("resolveParams", () => {
  it("keeps valid values", () => {
    const values = { gain: 3, mode: "hard", glide: false };
    expect(resolveParams(schema, values)).toEqual(values);
  });

  it("clamps numbers to the allowed range", () => {
    expect(resolveParams(schema, { gain: 99 }).gain).toBe(12);
    expect(resolveParams(schema, { gain: -99 }).gain).toBe(-12);
  });

  it.each([
    ["missing values", {}],
    ["wrong types", { gain: "3", mode: 7, glide: "yes" }],
    ["values that are not finite", { gain: NaN }],
    ["unknown choices", { mode: "medium" }],
  ])("uses defaults for %s", (_, raw) => {
    expect(resolveParams(schema, raw)).toEqual({ gain: 0, mode: "soft", glide: true });
  });

  it("drops parameters the effect does not have", () => {
    expect(resolveParams(schema, { gain: 1, extra: 5 })).not.toHaveProperty("extra");
  });
});

it("knows whether two sets of values are the same", () => {
  const values = resolveParams(schema, {});
  expect(sameValues(values, { ...values })).toBe(true);
  expect(sameValues(values, { ...values, gain: 1 })).toBe(false);
  expect(sameValues(values, {})).toBe(false);
});

describe("nearestStep", () => {
  it("finds the nearest value that a control can show", () => {
    expect(nearestStep(schema.gain, 3.3)).toBe(3.5);
    expect(nearestStep(schema.gain, -0.1)).toBe(0);
    expect(nearestStep(schema.gain, 99)).toBe(12);
    // Neither 0.3 nor 0.1 have an exact form, which must not show.
    expect(nearestStep({ ...schema.gain, min: 0.3, max: 6, step: 0.1 }, 1.71)).toBe(1.7);
  });

  it("keeps three digits of what is heard in ratios", () => {
    const hz = { ...schema.gain, min: 20, max: 20_000, step: 1, scale: "log" as const };
    const near = [20.4, 199.6, 1_234, 12_345].map((value) => nearestStep(hz, value));
    expect(near).toEqual([20, 200, 1_230, 12_300]);
  });
});
