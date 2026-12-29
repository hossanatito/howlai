import {
  followsTempo,
  isSureOfTuning,
  tuningFor,
  tuningNear,
  type BeatStudy,
  type PitchReference,
  type SongKey,
  type SongTuning,
} from "@howlsai/engine";
import { soundOf } from "./chosen-sound";
import type { Project } from "./project";

/** The key in use, and who said so. */
export interface KnownKey {
  readonly key: SongKey | null;
  readonly from: "picked" | "beat" | "singing" | null;
}

const NO_KEY: KnownKey = { key: null, from: null };

/** A key that was picked comes first, then what was heard. */
export function songKey(project: Project): KnownKey {
  const { pickedKey } = project;
  if (pickedKey) return { key: pickedKey === "nearest" ? null : pickedKey, from: "picked" };
  // What was heard can have the right notes and the wrong name, and a robot holds the name.
  return isRobot(project) ? NO_KEY : heardKey(project);
}

/** The key of the beat, or else the one of the singing. */
export function heardKey(project: Project): KnownKey {
  const beatKey = studyOf(project)?.key;
  if (beatKey) return { key: beatKey, from: "beat" };
  const sung = project.isHeard && project.vocal?.sungKey;
  return sung ? { key: sung.key, from: "singing" } : NO_KEY;
}

export function songTempo(project: Project): number | null {
  return project.pickedTempo ?? studyOf(project)?.tempo ?? null;
}

/** What a voice in this song is tuned to. */
export function songTuning(project: Project): SongTuning {
  const { key, from } = songKey(project);
  return { key, isPicked: from === "picked", tuningCents: tuningCents(project, key, from) };
}

function tuningCents(project: Project, key: SongKey | null, from: KnownKey["from"]): number {
  const study = studyOf(project);
  // Studies from before could take the ring of drums for a pitch.
  if (!study || !isSureOfTuning(study)) return 0;
  const sung = project.vocal?.sungKey;
  return from === "singing" && sung
    ? tuningNear(study.tuningCents, sung.cents)
    : tuningFor(key, study);
}

/**
 * What a singer is compared with: the beat if its pitch is clear, or else their own pitch. A key counts
 * here even while a robot does not use it.
 */
export function pitchReference(project: Project): PitchReference {
  const { key, from } = project.pickedKey ? songKey(project) : heardKey(project);
  const study = studyOf(project);
  if (study && isSureOfTuning(study)) {
    return { key, cents: tuningCents(project, key, from), isOwn: false };
  }
  const sung = project.vocal?.sungKey;
  const cents = sung ? tuningFor(key, { likelyKey: sung.key, tuningCents: sung.cents }) : 0;
  return { key, cents, isOwn: true };
}

/** Whether there is nothing more to hear, and still no key. */
export function isUnsureOfKey(project: Project): boolean {
  const { pickedKey, isHeard, beat, vocal } = project;
  if (!isHeard || pickedKey !== null || !(beat ?? vocal)) return false;
  return (!beat || beat.study?.key === null) && (!vocal || vocal.sungKey === null);
}

/** Whether the tempo makes a difference to this song. */
export function usesTempo(project: Project): boolean {
  return project.beat !== null && followsTempo(soundOf(project).modules);
}

/** What was heard about the beat, if it counts. */
function studyOf({ isHeard, beat }: Project): BeatStudy | null {
  return isHeard ? (beat?.study ?? null) : null;
}

function isRobot(project: Project): boolean {
  return soundOf(project).modules.some(
    ({ type, bypass, params }) => type === "pitch" && !bypass && params.robot === true,
  );
}
