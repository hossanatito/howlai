import type { ParamValues, Preset, PresetModule } from "@howlsai/engine";

export type Pack = "Clean vocal" | "Tuned" | "Fun voices";

/** A preset the way the studio offers it. */
export interface SoundCard extends Preset {
  /** The original belongs to none: it is there in every pack. */
  readonly pack: Pack | null;
  /** What it does, in a few words. */
  readonly hint: string;
}

/** What is not given stays at the effect's default. */
export function effect(type: string, params: ParamValues): PresetModule {
  return { type, bypass: false, params };
}

/** The key is left open here: it belongs to the song. */
export function tune(params: ParamValues): PresetModule {
  return effect("pitch", { amount: 100, root: "nearest", scale: "major", ...params });
}

/** Takes away noise, gently enough to leave the voice alone. */
export const cleanup = effect("cleanup", { amount: 9 });

/** Turns down what lies between the words. */
export function gate(depthDb: number): PresetModule {
  return effect("gate", { sensitivityDb: 12, depthDb });
}
