export type TrackKind = "vocal" | "beat";

/** A stored piece of audio: 48 kHz, 32-bit float. */
export interface AudioAsset {
  readonly id: string;
  readonly channels: 1 | 2;
  readonly frames: number;
  /** The loudest sample of every 1,024 frames, for drawing the waveform. */
  readonly peaks: Float32Array;
}

export type ImportResult =
  | { readonly status: "imported"; readonly asset: AudioAsset }
  /** The file is fine, but the worker has no decoder for it. */
  | { readonly status: "needs-fallback" };

/** What the engine worker does for the page. */
export interface EngineApi {
  importFile(params: { id: string; kind: TrackKind; file: File }): ImportResult;
  importPcm(params: {
    id: string;
    kind: TrackKind;
    sampleRate: number;
    port: MessagePort;
  }): AudioAsset;
  recoverTake(id: string): AudioAsset | null;
  deleteAssets(ids: readonly string[]): void;
  sweepAssets(keep: readonly string[]): void;
}
