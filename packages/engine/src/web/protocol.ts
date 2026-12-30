import type { BeatStudy } from "../core/beat/study-beat";
import type { PitchReference, Singing } from "../core/pitch/singing";
import type { SungKey } from "../core/pitch/sung-key";
import type { PresetModule } from "../core/preset";
import type { MixSettings, RenderMode } from "../core/renderer";
import type { VoiceTone } from "../core/tone/voice-tone";
import type { PcmEndReason } from "./pcm-stream";

export type TrackKind = "vocal" | "beat";

/** A stored piece of audio: 48 kHz, 32-bit float. */
export interface AudioAsset {
  readonly id: string;
  readonly channels: 1 | 2;
  readonly frames: number;
  /** The loudest sample of every 1,024 frames, for drawing the waveform. */
  readonly peaks: Float32Array;
  /** In LUFS, or null if there is nothing to hear. */
  readonly loudness: number | null;
}

/** Points at a stored asset. */
export type AssetRef = Pick<AudioAsset, "id" | "channels" | "frames">;

/**
 * A stored asset to play. Its loudness decides how much louder or quieter it is played, and the peaks
 * of a vocal when the beat makes room for it.
 */
export type TrackRef = AssetRef & Pick<AudioAsset, "loudness" | "peaks">;

/** Everything that decides how a project sounds. */
export interface RenderSession {
  readonly vocal: TrackRef | null;
  readonly beat: TrackRef | null;
  readonly mix: MixSettings;
  readonly modules: readonly PresetModule[];
}

export type ExportMode = Extract<RenderMode, "mix" | "vocal">;

export type ExportFormat = "mp3" | "m4a" | "wav";

export interface ExportParams {
  readonly session: RenderSession;
  readonly mode: ExportMode;
  readonly format: ExportFormat;
}

/** "storage-failed" is trouble with the disk other than lack of space. */
export type TakeEndReason = PcmEndReason | "storage-full" | "storage-failed";

export interface CapturedTake {
  readonly asset: AudioAsset;
  readonly reason: TakeEndReason;
}

export type ImportResult =
  | { readonly status: "imported"; readonly asset: AudioAsset }
  /** The file is fine, but the worker has no decoder for it. */
  | { readonly status: "needs-fallback"; readonly seconds: number };

export interface StartPreviewParams {
  readonly session: RenderSession;
  readonly mode: RenderMode;
  readonly fromFrame: number;
  /** Where to stop, or null to play to the end. */
  readonly toFrame: number | null;
  /** Whether to begin with the vocal as it was sung, without its effects. */
  readonly hearsOriginal: boolean;
  /** The rate the audio is played at. */
  readonly sampleRate: number;
  /** How much to keep rendered ahead of what is being heard. */
  readonly leadSeconds: number;
  /** Leads to the player worklet. */
  readonly port: MessagePort;
}

/** What can change while a preview plays. */
export type PreviewSettings = Pick<RenderSession, "mix" | "modules"> &
  Pick<StartPreviewParams, "hearsOriginal">;

/** What a recording tells about another voice. */
export interface HeardVoice {
  /** Null if there is hardly any singing. */
  readonly tone: VoiceTone | null;
  /** Whether there seems to be more in it than a voice. */
  readonly isWholeSong: boolean;
}

/** What the engine worker does for the page. */
export interface EngineApi {
  importFile(params: { id: string; kind: TrackKind; file: File }): ImportResult;
  importPcm(params: {
    id: string;
    kind: TrackKind;
    sampleRate: number;
    port: MessagePort;
  }): AudioAsset;
  /** Resolves when the recording has ended and is stored. */
  captureTake(params: { id: string; sampleRate: number; port: MessagePort }): CapturedTake;
  /**
   * Gets to know a vocal, so that voice effects can start at once. Whatever needs that does it by
   * itself, but then has to wait. Fails with "cancelled" when another vocal comes first.
   */
  prepareVoice(vocal: AssetRef): void;
  /**
   * The key a vocal is sung in, or null if that is not clear. Gets to know the vocal first, and fails
   * like `prepareVoice`.
   */
  hearKey(vocal: AssetRef): SungKey | null;
  /** Finds the notes of a vocal, and where they were missed. Needs what `hearKey` needs. */
  studySinging(params: { vocal: AssetRef; reference: PitchReference }): Singing;
  /** Listens to a recording of another voice. Fails like `prepareVoice`. */
  learnVoice(vocal: AssetRef): HeardVoice;
  /**
   * The tone of a session's vocal with its effects, but without `vocalTone`. Null if there is hardly any
   * singing. Fails like `prepareVoice`.
   */
  measureSound(session: RenderSession): VoiceTone | null;
  /** Listens to a beat. Takes seconds, and lets other work come in between. */
  studyBeat(beat: AssetRef): BeatStudy;
  /** Resolves once enough is rendered to start playing. */
  startPreview(params: StartPreviewParams): void;
  /** Returns false if playback has to be restarted for the change to take effect. */
  updatePreview(settings: PreviewSettings): boolean;
  /** The file lives on disk, so holding on to it costs no memory. It is removed after a while. */
  exportSong(params: ExportParams): File;
  /** What this browser can make. MP3 and WAV are always among them. */
  exportFormats(): readonly ExportFormat[];
  /** Measures audio that was stored before loudness was kept with it. */
  measureLoudness(asset: AssetRef): number | null;
  recoverTake(id: string): AudioAsset | null;
  deleteAssets(ids: readonly string[]): void;
  sweepAssets(keep: readonly string[]): void;
  deleteExports(): void;
  freeBytes(): number;
}
