interface SpecBase {
  readonly label: string;
  /** Controls of the same group belong together. Their labels only have to differ within it. */
  readonly group?: string;
  /** Values of other controls that each leave this one with nothing to do. */
  readonly idleWhen?: Readonly<Record<string, ParamValue>>;
  /** The song decides, so there is no control for it. */
  readonly isFromSong?: true;
  /** Shown only while the sound follows a tempo (true), or only while it does not (false). */
  readonly isInTime?: boolean;
}

export interface NumberSpec extends SpecBase {
  readonly kind: "number";
  readonly min: number;
  readonly max: number;
  readonly default: number;
  readonly unit?: string;
  /** What lies at both ends, if the middle is neither. */
  readonly ends?: readonly [string, string];
  /** The smallest change that makes sense. */
  readonly step: number;
  /** For what is heard in ratios, like pitch and time. Such values have three digits. */
  readonly scale?: "log";
}

export interface ChoiceSpec extends SpecBase {
  readonly kind: "choice";
  readonly options: readonly string[];
  readonly default: string;
  /** How options are shown that cannot be shown as they are. */
  readonly optionLabels?: Readonly<Record<string, string>>;
}

export interface SwitchSpec extends SpecBase {
  readonly kind: "switch";
  readonly default: boolean;
}

export type ParamSpec = NumberSpec | ChoiceSpec | SwitchSpec;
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

/** Whether a control has nothing to do, because of what others are set to. */
export function isIdle({ idleWhen = {} }: ParamSpec, values: ParamValues): boolean {
  return Object.entries(idleWhen).some(([name, value]) => values[name] === value);
}

/** The value nearest to this one that a control can show. */
export function nearestStep({ min, max, step, scale }: NumberSpec, value: number): number {
  const [from, rounded] = scale === "log" ? [0, Number(value.toPrecision(3))] : [min, value];
  const onStep = from + Math.round((rounded - from) / step) * step;
  // Steps like 0.1 have no exact form, so a few of them do not add up exactly.
  return Math.min(max, Math.max(min, Number(onStep.toFixed(4))));
}

/** The control for a share of the whole. */
export function percent(label: string, preset: number, group?: string): NumberSpec {
  return { kind: "number", label, group, min: 0, max: 100, default: preset, unit: "%", step: 1 };
}

/** The control for a frequency. */
export function hertz(
  label: string,
  [min, max]: readonly [number, number],
  preset: number,
  group?: string,
): NumberSpec {
  const range = { min, max, default: preset, unit: "Hz", step: 1, scale: "log" } as const;
  return { kind: "number", label, group, ...range };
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
