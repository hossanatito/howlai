import {
  followsTempo,
  tuningFor,
  type BeatStudy,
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

/** A key that was picked comes first, then the one of the beat, then the one of the singing. */
export function songKey(project: Project): KnownKey {
  const { pickedKey, isHeard, vocal } = project;
  if (pickedKey) return { key: pickedKey === "nearest" ? null : pickedKey, from: "picked" };
  // What was heard can have the right notes and the wrong name, and a robot holds the name.
  if (isHeard && !isRobot(project)) {
    const beatKey = studyOf(project)?.key;
    if (beatKey) return { key: beatKey, from: "beat" };
    if (vocal?.sungKey) return { key: vocal.sungKey, from: "singing" };
  }
  return { key: null, from: null };
}

export function songTempo(project: Project): number | null {
  return project.pickedTempo ?? studyOf(project)?.tempo ?? null;
}

/** What a voice in this song is tuned to. */
export function songTuning(project: Project): SongTuning {
  const { key, from } = songKey(project);
  const study = studyOf(project);
  return { key, isPicked: from === "picked", tuningCents: study ? tuningFor(key, study) : 0 };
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
