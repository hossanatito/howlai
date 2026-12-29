import {
  effects,
  MAX_NUDGE_MS,
  pitchEffect,
  SAMPLE_RATE,
  withSongKey,
  type PresetModule,
  type SongKey,
} from "@howlsai/engine";
import type { AssetRef, AudioAsset, RenderSession } from "@howlsai/engine/web";
import { presets } from "@howlsai/presets";

export const MIN_BEAT_GAIN_DB = -30;
export const MAX_BEAT_GAIN_DB = 6;

const DEFAULT_NAME = "Untitled take";
const FRAMES_PER_MS = SAMPLE_RATE / 1_000;

export interface Beat extends AudioAsset {
  readonly name: string;
}

/** A recording that has been started. It stays on the project until the take is safely saved. */
export interface PendingTake {
  readonly assetId: string;
  readonly vocalOffsetFrames: number;
}

/** Everything about a song except its audio, which is stored separately. */
export interface Project {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly vocal: AudioAsset | null;
  readonly beat: Beat | null;
  /** Where the vocal starts, counted from the start of the beat, by the device's own reckoning. */
  readonly vocalOffsetFrames: number;
  /** The singer's correction on top of that. */
  readonly nudgeMs: number;
  /** Whether the vocal was recorded over the beat, which makes its nudge typical for the device. */
  readonly isSungToBeat: boolean;
  readonly beatGainDb: number;
  readonly beatMuted: boolean;
  readonly presetId: string;
  /** The key to tune to, or null for the nearest note, whichever that is. */
  readonly key: SongKey | null;
  readonly pendingTake: PendingTake | null;
}

export function createProject(now = Date.now()): Project {
  return {
    id: crypto.randomUUID(),
    name: DEFAULT_NAME,
    createdAt: now,
    updatedAt: now,
    vocal: null,
    beat: null,
    vocalOffsetFrames: 0,
    nudgeMs: 0,
    isSungToBeat: false,
    beatGainDb: 0,
    beatMuted: false,
    presetId: presets[0].id,
    key: null,
    pendingTake: null,
  };
}

/** Fills in what a project from an older version does not have. */
export function completeProject(stored: Project): Project {
  return { ...stored, key: (stored as Partial<Project>).key ?? null };
}

/** Puts in a new take, placed by the given offset and nudge if it was sung to the beat. */
export function withTake(
  project: Project,
  vocal: AudioAsset,
  vocalOffsetFrames: number,
  nudgeMs: number,
): Project {
  const isSungToBeat = project.beat !== null;
  return {
    ...project,
    vocal,
    isSungToBeat,
    vocalOffsetFrames: isSungToBeat ? vocalOffsetFrames : 0,
    nudgeMs: isSungToBeat ? nudgeMs : 0,
  };
}

/** Puts in a vocal from a file. It starts together with the beat. */
export function withUploadedVocal(project: Project, vocal: AudioAsset, fileName: string): Project {
  return {
    ...project,
    name: nameAfter(project, titleOf(fileName)),
    vocal,
    isSungToBeat: false,
    vocalOffsetFrames: 0,
    nudgeMs: 0,
  };
}

export function withBeat(project: Project, beat: Beat): Project {
  return { ...project, name: nameAfter(project, beat.name), beat };
}

/** Measures audio from before loudness was kept with it. Returns the same project if there is none. */
export async function withLoudness(
  project: Project,
  measure: (asset: AssetRef) => Promise<number | null>,
): Promise<Project> {
  const { vocal, beat, beatGainDb } = project;
  if (isMeasured(vocal) && isMeasured(beat)) return project;
  const measured = async <T extends AudioAsset>(asset: T | null) =>
    asset && !isMeasured(asset) ? { ...asset, loudness: await measure(asset) } : asset;
  return {
    ...project,
    vocal: await measured(vocal),
    beat: await measured(beat),
    // Until now, this counted from the beat's own level.
    beatGainDb: isMeasured(beat) ? beatGainDb : 0,
  };
}

function isMeasured(asset: AudioAsset | null): boolean {
  return !asset || "loudness" in asset;
}

/** A file's name without its extension. */
export function titleOf(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, "").trim();
}

function nameAfter({ name }: Project, title: string): string {
  return name === DEFAULT_NAME && title ? title : name;
}

/** Voice effects are left out while the voice is not known, as they would have to wait for it. */
export function toRenderSession(project: Project, isVoiceKnown: boolean): RenderSession {
  const { vocal, beat, beatGainDb, beatMuted, key } = project;
  const modules = withSongKey(presetModules(project), key);
  return {
    vocal,
    beat,
    mix: { vocalOffsetFrames: vocalStart(project), beatGainDb, beatMuted },
    modules: isVoiceKnown ? modules : modules.filter((module) => !isVoiceEffect(module)),
  };
}

export function usesVoiceEffects(project: Project): boolean {
  return presetModules(project).some(isVoiceEffect);
}

/** Whether the key of the song makes a difference to how it sounds. */
export function usesKey(project: Project): boolean {
  return presetModules(project).some(({ type }) => type === pitchEffect.type);
}

function presetModules({ presetId }: Project): readonly PresetModule[] {
  return presets.find(({ id }) => id === presetId)?.modules ?? [];
}

function isVoiceEffect({ type }: PresetModule): boolean {
  return effects.get(type)?.stage === "voice";
}

/** Where the vocal starts, counted from the start of the project. */
export function vocalStart({ beat, vocalOffsetFrames, nudgeMs }: Project): number {
  return beat ? vocalOffsetFrames + nudgeMs * FRAMES_PER_MS : 0;
}

export function lengthInFrames(project: Project): number {
  const { vocal, beat } = project;
  return Math.max(0, vocal ? vocalStart(project) + vocal.frames : 0, beat?.frames ?? 0);
}

/** The stored audio a project depends on. */
export function assetIdsOf({ vocal, beat, pendingTake }: Project): string[] {
  return [vocal?.id, beat?.id, pendingTake?.assetId].filter((id) => id !== undefined);
}

export function clampNudge(milliseconds: number): number {
  return clamp(Math.round(milliseconds), -MAX_NUDGE_MS, MAX_NUDGE_MS);
}

export function clampBeatGain(decibels: number): number {
  return clamp(decibels, MIN_BEAT_GAIN_DB, MAX_BEAT_GAIN_DB);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
