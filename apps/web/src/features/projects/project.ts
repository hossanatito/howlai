import {
  effects,
  hasSameNotes,
  MAX_NUDGE_MS,
  parsePreset,
  PresetError,
  sameSound,
  SAMPLE_RATE,
  songKeyUse,
  withSongTuning,
  withTempo,
  type BeatStudy,
  type KeyUse,
  type Modules,
  type PresetModule,
  type SongKey,
  type SungKey,
  type VoiceTone,
} from "@howlsai/engine";
import type { AudioAsset, RenderSession } from "@howlsai/engine/web";
import { presets } from "@howlsai/presets";
import { clampTempo } from "../../lib/tempo-text";
import { isSameKey } from "./same-key";
import { original, presetOf, soundOf } from "./chosen-sound";
import { songTempo, songTuning } from "./song-facts";
import { vocalTone, type MissingTone } from "./song-tone";

export const MIN_BEAT_GAIN_DB = -30;
export const MAX_BEAT_GAIN_DB = 6;
export const MAX_DUCK_DB = 12;

const DEFAULT_NAME = "Untitled take";
const DEFAULT_DUCK_DB = 3;
/** Two voices are never quite alike, so all the way often goes too far. */
const DEFAULT_MATCH_AMOUNT = 0.7;
const FRAMES_PER_MS = SAMPLE_RATE / 1_000;

export interface Beat extends AudioAsset {
  readonly name: string;
  /** Missing until somebody has listened to it. */
  readonly study?: BeatStudy;
}

/** How many notes of a take were off, and what they were compared with. */
export interface OffNotes {
  readonly count: number;
  readonly key: SongKey | null;
  readonly beatId: string | null;
}

/** What a sound makes of the tone of a voice. */
export interface SoundTone {
  /** The effects of the sound at that time. We may improve them, and then the tone no longer counts. */
  readonly modules: Modules;
  /** Null when there was hardly any singing. */
  readonly tone: VoiceTone | null;
}

export interface Vocal extends AudioAsset {
  /** Missing until somebody has listened for it, and null when that did not make it clear. */
  readonly sungKey?: SungKey | null;
  /** Missing until somebody has looked at the notes. */
  readonly offNotes?: OffNotes;
  /** By the id of the preset. Missing until somebody has measured it. */
  readonly soundTones?: Readonly<Partial<Record<string, SoundTone>>>;
}

/** The voice of a recording that this one should sound like. */
export interface ToneMatch {
  readonly name: string;
  readonly tone: VoiceTone;
  /** How far to go, up to 1. */
  readonly amount: number;
  readonly isOn: boolean;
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
  readonly vocal: Vocal | null;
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
  /** The effects of each preset that was changed by hand, by the id of the preset. */
  readonly edits: Readonly<Partial<Record<string, Modules>>>;
  readonly toneMatch: ToneMatch | null;
  /** The key somebody chose, which can also be none: then each note goes to the nearest one. */
  readonly pickedKey: SongKey | "nearest" | null;
  /** The tempo somebody typed, in beats a minute. */
  readonly pickedTempo: number | null;
  /** The key of a new beat that differs from the picked one, until somebody decides. */
  readonly offeredKey: SongKey | null;
  /**
   * Whether the key and the tempo that were heard count. They do not in projects from before the
   * studio could listen, until their audio changes, so that they keep their sound.
   */
  readonly isHeard: boolean;
  /** Those of the take before this one, or null if nobody looked at them. */
  readonly lastOffNotes: OffNotes | null;
  readonly pendingTake: PendingTake | null;
}

/** Before the studio could listen, a project had the one key that was picked. */
type StoredProject = Project & { readonly key?: SongKey | null };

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
    presetId: original.id,
    edits: {},
    toneMatch: null,
    pickedKey: null,
    pickedTempo: null,
    offeredKey: null,
    isHeard: true,
    lastOffNotes: null,
    pendingTake: null,
  };
}

/** Fills in what a project from an older version does not have, and drops what is no longer valid. */
export function completeProject(stored: StoredProject): Project {
  const { key, ...project } = stored;
  const { duckDb, edits, toneMatch, lastOffNotes } = project as Partial<Project>;
  return {
    ...(isFromBeforeListening(project)
      ? { ...project, pickedKey: key ?? null, pickedTempo: null, offeredKey: null, isHeard: false }
      : project),
    duckDb: duckDb ?? DEFAULT_DUCK_DB,
    edits: validEdits(edits ?? {}),
    toneMatch: toneMatch ?? null,
    lastOffNotes: lastOffNotes ?? null,
  };
}

function isFromBeforeListening(project: Partial<Project>): boolean {
  return project.pickedKey === undefined;
}

/** Changes that cannot be used any more are left out, so that the preset plays as it is. */
function validEdits(stored: object): Project["edits"] {
  return Object.fromEntries(
    Object.entries(stored).flatMap(([id, modules]) => {
      const edited = parseEdit(id, modules);
      return edited ? [[id, edited]] : [];
    }),
  );
}

function parseEdit(presetId: string, modules: unknown): Modules | null {
  const preset = presets.find(({ id }) => id === presetId);
  if (!preset || preset === original) return null;
  try {
    const parsed = parsePreset({ ...preset, modules }, effects).modules;
    const isEachThereOnce = new Set(parsed.map(({ type }) => type)).size === parsed.length;
    return isEachThereOnce && !sameSound(parsed, preset.modules) ? parsed : null;
  } catch (reason) {
    if (reason instanceof PresetError) return null;
    throw reason;
  }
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
    isHeard: true,
    lastOffNotes: project.vocal?.offNotes ?? null,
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
    isHeard: true,
    lastOffNotes: null,
    isSungToBeat: false,
    vocalOffsetFrames: 0,
    nudgeMs: 0,
  };
}

export function withBeat(project: Project, beat: Beat): Project {
  return { ...withoutBeat(project), name: nameAfter(project, beat.name), beat, isHeard: true };
}

/** The slider stays for the next beat, unless it counted from the level of one never measured. */
export function withoutBeat(project: Project): Project {
  const { beat, beatGainDb } = project;
  return {
    ...project,
    beat: null,
    beatGainDb: beat && !isMeasured(beat) ? 0 : beatGainDb,
    pickedTempo: null,
    offeredKey: null,
  };
}

/** Adds what was heard about a beat. A key that was picked stays, and the one heard is offered. */
export function withBeatStudy(project: Project, beatId: string, study: BeatStudy): Project {
  const { beat, pickedKey } = project;
  if (beat?.id !== beatId) return project;
  const { key } = study;
  const isNews =
    key !== null &&
    pickedKey !== null &&
    (pickedKey === "nearest" || !hasSameNotes(key, pickedKey));
  return { ...project, beat: { ...beat, study }, offeredKey: isNews ? key : null };
}

/** Adds the key that was sung, or null if it is not clear. */
export function withSungKey(project: Project, vocalId: string, sungKey: SungKey | null): Project {
  const { vocal } = project;
  return vocal?.id === vocalId ? { ...project, vocal: { ...vocal, sungKey } } : project;
}

export function withOffNotes(project: Project, vocalId: string, offNotes: OffNotes): Project {
  const { vocal } = project;
  return vocal?.id === vocalId ? { ...project, vocal: { ...vocal, offNotes } } : project;
}

/** Adds the tone that a preset gives to a vocal, or null if there was hardly any singing. */
export function withVocalTone(
  project: Project,
  { vocal: { id }, presetId, modules }: MissingTone,
  tone: VoiceTone | null,
): Project {
  const { vocal } = project;
  if (vocal?.id !== id) return project;
  const soundTones = { ...vocal.soundTones, [presetId]: { modules, tone } };
  return { ...project, vocal: { ...vocal, soundTones } };
}

/** Matches another voice from now on, as far as the one before. */
export function withToneMatch(
  project: Project,
  { name, tone }: Pick<ToneMatch, "name" | "tone">,
): Project {
  const amount = project.toneMatch?.amount ?? DEFAULT_MATCH_AMOUNT;
  return { ...project, toneMatch: { name, tone, amount, isOn: true } };
}

/** How many notes were off in the take before, if that was compared with the same key and beat. */
export function lastCount({ beat, lastOffNotes }: Project, key: SongKey | null): number | null {
  if (!lastOffNotes) return null;
  const isComparable =
    isSameKey(key, lastOffNotes.key) && (beat?.id ?? null) === lastOffNotes.beatId;
  return isComparable ? lastOffNotes.count : null;
}

/** Whoever picks a key has also answered the offer of another one. */
export function withPickedKey(project: Project, pickedKey: SongKey | "nearest"): Project {
  return { ...project, pickedKey, offeredKey: null };
}

export function withPickedTempo(project: Project, tempo: number): Project {
  return { ...project, pickedTempo: clampTempo(tempo) };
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
  const { vocal, beat, beatGainDb, beatMuted, duckDb } = project;
  const sound = soundOf(project);
  const tuned = withSongTuning(sound.modules, songTuning(project));
  const modules = withTempo(tuned, songTempo(project));
  return {
    vocal,
    beat,
    mix: {
      vocalOffsetFrames: vocalStart(project),
      beatGainDb,
      beatMuted,
      duckDb,
      vocalTrimDb: sound.trimDb,
      vocalTone: isVoiceKnown ? vocalTone(project) : null,
    },
    modules: isVoiceKnown ? modules : modules.filter((module) => !isVoiceEffect(module)),
  };
}

/** The song with its preset as we made it, for whatever should not change with every edit. */
export function untouchedSession(project: Project): RenderSession {
  return toRenderSession(withoutEdit(project), true);
}

export function usesVoiceEffects(project: Project): boolean {
  return soundOf(project).modules.some(isVoiceEffect);
}

/** What the chosen sound uses the key of the song for. */
export function keyUse(project: Project): KeyUse {
  return songKeyUse(soundOf(project).modules);
}

/** Changes the effects of the chosen preset. Once nothing differs from it, it counts as unchanged. */
export function withEdit(project: Project, change: (modules: Modules) => Modules): Project {
  const preset = presetOf(project);
  if (preset === original) return project;
  const modules = change(soundOf(project).modules);
  if (sameSound(modules, preset.modules)) return withoutEdit(project);
  return { ...project, edits: { ...project.edits, [preset.id]: modules } };
}

/** Brings the chosen preset back to how it was. */
export function withoutEdit(project: Project): Project {
  const { id } = presetOf(project);
  const others = Object.entries(project.edits).filter(([presetId]) => presetId !== id);
  return { ...project, edits: Object.fromEntries(others) };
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

export function clampAmount(amount: number): number {
  return clamp(amount, 0, 1);
}

export function clampDuck(decibels: number): number {
  return clamp(decibels, 0, MAX_DUCK_DB);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
