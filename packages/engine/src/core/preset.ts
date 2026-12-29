import type { ModuleRegistry } from "./module";
import { resolveParams, type ParamValues } from "./params";

export interface PresetModule {
  readonly type: string;
  readonly bypass: boolean;
  readonly params: ParamValues;
}

/** A chain of effects as plain data, so it works the same on web and native. */
export interface Preset {
  readonly version: 1;
  readonly id: string;
  readonly name: string;
  /** Makes up for how much louder or quieter the effects make a voice. */
  readonly trimDb: number;
  /** In processing order. */
  readonly modules: readonly PresetModule[];
}

const MAX_TRIM_DB = 12;

export class PresetError extends Error {
  override readonly name = "PresetError";
}

/** Checks untrusted preset data against the effects that exist. */
export function parsePreset(raw: unknown, registry: ModuleRegistry): Preset {
  if (!isRecord(raw)) throw new PresetError("This is not a preset.");
  if (raw.version !== 1) {
    throw new PresetError(`Presets of version ${String(raw.version)} are not supported.`);
  }
  if (!Array.isArray(raw.modules)) throw new PresetError("The preset has no list of modules.");

  const modules = raw.modules.map((module, index) => parseModule(module, index, registry));
  checkVoiceEffects(modules, registry);
  return {
    version: 1,
    id: requireText(raw, "id"),
    name: requireText(raw, "name"),
    trimDb: parseTrim(raw.trimDb),
    modules,
  };
}

/** Voice effects come first, once each, in the order they are registered. */
function checkVoiceEffects(modules: readonly PresetModule[], registry: ModuleRegistry): void {
  const order = [...registry.values()]
    .filter(({ stage }) => stage === "voice")
    .map(({ type }) => type);
  modules.slice(1).forEach(({ type }, index) => {
    const before = modules[index].type;
    if (!order.includes(type)) return;
    if (type === before) throw new PresetError(`The preset uses "${type}" twice.`);
    if (!order.includes(before) || order.indexOf(type) < order.indexOf(before)) {
      throw new PresetError(`In the preset, "${type}" must come before "${before}".`);
    }
  });
}

function parseModule(raw: unknown, index: number, registry: ModuleRegistry): PresetModule {
  if (!isRecord(raw) || typeof raw.type !== "string") {
    throw new PresetError(`Module ${index + 1} in the preset is not valid.`);
  }
  const definition = registry.get(raw.type);
  if (!definition) throw new PresetError(`The preset uses an unknown effect, "${raw.type}".`);

  return {
    type: raw.type,
    bypass: raw.bypass === true,
    params: resolveParams(definition.params, isRecord(raw.params) ? raw.params : {}),
  };
}

function parseTrim(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.min(MAX_TRIM_DB, Math.max(-MAX_TRIM_DB, raw));
}

function requireText(raw: Record<string, unknown>, key: "id" | "name"): string {
  const value = raw[key];
  if (typeof value !== "string" || value === "") throw new PresetError(`The preset has no ${key}.`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
