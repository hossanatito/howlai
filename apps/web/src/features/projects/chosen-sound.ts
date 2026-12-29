import { presets, type SoundCard } from "@howlsai/presets";
import type { Project } from "./project";

/** The untouched vocal. There is nothing about it to change. */
export const original = presets[0];

/** The untouched vocal if the chosen preset is no longer there. */
export function presetOf({ presetId }: Pick<Project, "presetId">): SoundCard {
  return presets.find(({ id }) => id === presetId) ?? original;
}

/** The chosen preset with the changes made to it. */
export function soundOf(project: Pick<Project, "presetId" | "edits">): SoundCard {
  const preset = presetOf(project);
  const modules = project.edits[preset.id];
  return modules ? { ...preset, modules } : preset;
}

export function isChanged({ edits }: Pick<Project, "edits">, presetId: string): boolean {
  return edits[presetId] !== undefined;
}
