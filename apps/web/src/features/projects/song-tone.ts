import {
  sameSound,
  toneCurve,
  type Modules,
  type ToneCurve,
  type VoiceTone,
} from "@howlsai/engine";
import type { SoundCard } from "@howlsai/presets";
import { presetOf } from "./chosen-sound";
import type { Project, Vocal } from "./project";

/** A tone that nobody has measured yet. */
export interface MissingTone {
  readonly vocal: Vocal;
  readonly presetId: string;
  /** What the voice has to be measured through. */
  readonly modules: Modules;
}

/** The original stays as it is, and fun voices are not meant to sound like anybody. */
export function takesToneMatch({ pack }: SoundCard): boolean {
  return pack === "Clean vocal" || pack === "Tuned";
}

/** What brings the voice closer to the one it is matched with, or null if there is nothing to do. */
export function vocalTone(project: Project): ToneCurve | null {
  const { toneMatch } = project;
  const own = ownTone(project);
  if (!own || !toneMatch || !isMatched(project)) return null;
  return toneCurve(own, toneMatch.tone, toneMatch.amount);
}

export function missingTone(project: Project): MissingTone | null {
  const { vocal } = project;
  if (!vocal || !isMatched(project) || ownTone(project) !== undefined) return null;
  const { id: presetId, modules } = presetOf(project);
  return { vocal, presetId, modules };
}

/** Undefined if nobody has measured the voice through the chosen sound as it is now. */
function ownTone(project: Project): VoiceTone | null | undefined {
  const { id, modules } = presetOf(project);
  const heard = project.vocal?.soundTones?.[id];
  return heard && sameSound(heard.modules, modules) ? heard.tone : undefined;
}

/** Whether a match counts for the chosen sound. */
export function isMatched(project: Project): boolean {
  return project.toneMatch?.isOn === true && takesToneMatch(presetOf(project));
}
