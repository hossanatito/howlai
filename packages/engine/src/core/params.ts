export type ParamSpec =
  | {
      kind: "number";
      label: string;
      min: number;
      max: number;
      default: number;
      unit?: string;
    }
  | { kind: "choice"; label: string; options: readonly string[]; default: string }
  | { kind: "switch"; label: string; default: boolean };

export type ParamSchema = Readonly<Record<string, ParamSpec>>;
export type ParamValue = number | string | boolean;
export type ParamValues = Readonly<Record<string, ParamValue>>;

/** Turns untrusted values into a complete, in-range set for the schema. */
export function resolveParams(
  schema: ParamSchema,
  raw: Readonly<Record<string, unknown>>,
): ParamValues {
  return Object.fromEntries(
    Object.entries(schema).map(([name, spec]) => [name, resolveParam(spec, raw[name])]),
  );
}

/** Whether two complete sets for the same schema are equal. */
export function sameValues(a: ParamValues, b: ParamValues): boolean {
  return Object.keys(a).every((name) => a[name] === b[name]);
}

function resolveParam(spec: ParamSpec, value: unknown): ParamValue {
  switch (spec.kind) {
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? Math.min(spec.max, Math.max(spec.min, value))
        : spec.default;
    case "choice":
      return typeof value === "string" && spec.options.includes(value) ? value : spec.default;
    case "switch":
      return typeof value === "boolean" ? value : spec.default;
  }
}
