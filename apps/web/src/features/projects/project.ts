import {
  effects,
  MAX_NUDGE_MS,
  pitchEffect,
  SAMPLE_RATE,
  withSongKey,
  type Preset,
  type PresetModule,
  type SongKey,
} from "@howlsai/engine";
import type { AudioAsset, RenderSession } from "@howlsai/engine/web";
import { presets } from "@howlsai/presets";

export const MIN_BEAT_GAIN_DB = -30;
export const MAX_BEAT_GAIN_DB = 6;
export const MAX_DUCK_DB = 12;

const DEFAULT_NAME = "Untitled take";
const DEFAULT_DUCK_DB = 3;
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
  /** How far the beat goes down while there is a voice. */
  readonly duckDb: number;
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
    duckDb: DEFAULT_DUCK_DB,
    presetId: presets[0].id,
    key: null,
    pendingTake: null,
  };
}

/** Fills in what a project from an older version does not have. */
export function completeProject(stored: Project): Project {
  const { key, duckDb } = stored as Partial<Project>;
  return { ...stored, key: key ?? null, duckDb: duckDb ?? DEFAULT_DUCK_DB };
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
  return { ...withoutBeat(project), name: nameAfter(project, beat.name), beat };
}

/** The slider stays for the next beat, unless it counted from the level of one never measured. */
export function withoutBeat(project: Project): Project {
  const { beat, beatGainDb } = project;
  return { ...project, beat: null, beatGainDb: beat && !isMeasured(beat) ? 0 : beatGainDb };
}

/** Adds the loudness of audio that was stored before loudness was kept with it. */
export function withLoudness(project: Project, assetId: string, loudness: number | null): Project {
  const { vocal, beat } = project;
  if (vocal?.id === assetId) return { ...project, vocal: { ...vocal, loudness } };
  // Until now, the slider counted from the beat's own level.
  if (beat?.id === assetId) return { ...project, beat: { ...beat, loudness }, beatGainDb: 0 };
  return project;
}

export function isMeasured(asset: AudioAsset): boolean {
  return "loudness" in asset;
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
  const { vocal, beat, beatGainDb, beatMuted, duckDb, key } = project;
  const preset = presetOf(project);
  const modules = withSongKey(preset.modules, key);
  return {
    vocal,
    beat,
    mix: {
      vocalOffsetFrames: vocalStart(project),
      beatGainDb,
      beatMuted,
      duckDb,
      vocalTrimDb: preset.trimDb,
    },
    modules: isVoiceKnown ? modules : modules.filter((module) => !isVoiceEffect(module)),
  };
}

export function usesVoiceEffects(project: Project): boolean {
  return presetOf(project).modules.some(isVoiceEffect);
}

/** Whether the key of the song makes a difference to how it sounds. */
export function usesKey(project: Project): boolean {
  return presetOf(project).modules.some(({ type }) => type === pitchEffect.type);
}

/** The untouched vocal if the chosen preset is no longer there. */
function presetOf({ presetId }: Project): Preset {
  return presets.find(({ id }) => id === presetId) ?? presets[0];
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

export function clampDuck(decibels: number): number {
  return clamp(decibels, 0, MAX_DUCK_DB);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
