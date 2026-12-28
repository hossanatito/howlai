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
  /** In processing order. */
  readonly modules: readonly PresetModule[];
}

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

  return {
    version: 1,
    id: requireText(raw, "id"),
    name: requireText(raw, "name"),
    modules: raw.modules.map((module, index) => parseModule(module, index, registry)),
  };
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

function requireText(raw: Record<string, unknown>, key: "id" | "name"): string {
  const value = raw[key];
  if (typeof value !== "string" || value === "") throw new PresetError(`The preset has no ${key}.`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
