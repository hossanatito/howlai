import { toneCurve, type ToneCurve } from "@howlsai/engine";
import type { SoundCard } from "@howlsai/presets";
import { presetOf } from "./chosen-sound";
import type { Project, Vocal } from "./project";

/** A tone that nobody has measured yet. */
export interface MissingTone {
  readonly vocal: Vocal;
  readonly presetId: string;
}

/** The original stays as it is, and fun voices are not meant to sound like anybody. */
export function takesToneMatch({ pack }: SoundCard): boolean {
  return pack === "Clean vocal" || pack === "Tuned";
}

/** What brings the voice closer to the one it is matched with, or null if there is nothing to do. */
export function vocalTone(project: Project): ToneCurve | null {
  const { vocal, toneMatch } = project;
  const own = vocal?.tones?.[presetOf(project).id];
  if (!own || !toneMatch || !isMatched(project)) return null;
  return toneCurve(own, toneMatch.tone, toneMatch.amount);
}

export function missingTone(project: Project): MissingTone | null {
  const { vocal } = project;
  const { id: presetId } = presetOf(project);
  if (!vocal || !isMatched(project) || vocal.tones?.[presetId] !== undefined) return null;
  return { vocal, presetId };
}

/** Whether a match counts for the chosen sound. */
export function isMatched(project: Project): boolean {
  return project.toneMatch?.isOn === true && takesToneMatch(presetOf(project));
}
