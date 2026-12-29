import { describe, expect, it } from "vitest";
import { resolveParams, sameValues, type ParamSchema } from "./params";

const schema = {
  gain: { kind: "number", label: "Gain", min: -12, max: 12, default: 0, unit: "dB" },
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
