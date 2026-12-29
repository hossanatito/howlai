import { nearestStep, type NumberSpec, type ParamSpec, type ParamValue } from "@howlsai/engine";

export interface SliderRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** How finely a slider divides what is heard in ratios, like pitch and time. */
const LOG_STEPS = 100;

/** What a slider for this control goes through: its values, or the numbers of its stops. */
export function sliderRange(spec: NumberSpec): SliderRange {
  if (spec.scale !== "log") return { min: spec.min, max: spec.max, step: spec.step };
  return { min: 0, max: stopsOf(spec).length - 1, step: 1 };
}

/** Where the handle is for a value, which can be between two stops. */
export function toPosition(spec: NumberSpec, value: number): number {
  if (spec.scale !== "log") return value;
  const stops = stopsOf(spec);
  const next = stops.findIndex((stop) => stop >= value);
  if (next <= 0) return next === 0 ? 0 : stops.length - 1;
  const before = stops[next - 1];
  return next - 1 + Math.log(value / before) / Math.log(stops[next] / before);
}

export function toValue(spec: NumberSpec, position: number): number {
  if (spec.scale !== "log") return nearestStep(spec, position);
  const stops = stopsOf(spec);
  const before = stops[Math.floor(position)];
  const next = stops[Math.ceil(position)];
  return nearestStep(spec, before * (next / before) ** (position % 1));
}

/** Evenly spread for the ear. Each differs from the one before, so that every key press counts. */
function stopsOf(spec: NumberSpec): number[] {
  const { min, max } = spec;
  return Array.from({ length: LOG_STEPS + 1 }, (_, i) =>
    nearestStep(spec, min * (max / min) ** (i / LOG_STEPS)),
  ).filter((stop, i, all) => stop !== all[i - 1]);
}

/** A value the way people read it, with its unit. */
export function toText(spec: ParamSpec, value: ParamValue): string {
  if (spec.kind === "switch") return value === true ? "On" : "Off";
  if (spec.kind === "choice") return spec.optionLabels?.[String(value)] ?? String(value);

  const number = Number(value);
  const size = Math.abs(number);
  if (spec.ends) {
    return number === 0 ? "Middle" : `${size}${spec.unit ?? ""} ${spec.ends[number < 0 ? 0 : 1]}`;
  }
  const goesBothWays = spec.min < 0 && spec.max > 0;
  const sign = number < 0 ? "−" : goesBothWays && number > 0 ? "+" : "";
  return `${sign}${withUnit(size, spec.unit)}`;
}

function withUnit(size: number, unit?: string): string {
  if (!unit) return String(size);
  if (unit === "%") return `${size}%`;
  if (unit === "Hz" && size >= 1_000) return `${size / 1_000} kHz`;
  if (unit === "semitones" && size === 1) return "1 semitone";
  return `${size} ${unit}`;
}
