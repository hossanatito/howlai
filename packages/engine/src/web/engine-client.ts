import type { BeatStudy } from "../core/beat/study-beat";
import type { PitchReference, Singing } from "../core/pitch/singing";
import type { SungKey } from "../core/pitch/sung-key";
import { EngineError } from "./errors";
import { decodeWholeFile, sendPcm } from "./fallback-decoder";
import { EnginePlayer, type Player } from "./player";
import type {
  AssetRef,
  AudioAsset,
  EngineApi,
  ExportFormat,
  ExportMode,
  RenderSession,
  TrackKind,
} from "./protocol";
import { EngineRecorder, type Recorder } from "./recorder";
import { createRpcClient, type CallOptions, type RpcClient } from "./rpc";

/** Songs above this length are heavy to decode in one go: 5 minutes of stereo take 115 MB. */
const HEAVY_SECONDS = 5 * 60;
/** Takes are stored in mono. */
const BYTES_PER_FRAME = Float32Array.BYTES_PER_ELEMENT;

export type TaskOptions = Pick<CallOptions, "signal" | "onProgress">;

export interface ImportOptions extends TaskOptions {
  /** Called when a long file has to be loaded whole, which a small phone may not manage. */
  readonly onHeavyFile?: () => void;
}

/** The engine as the app sees it. Everything heavy happens in a worker. */
export interface EngineClient {
  /** Decodes an audio file and stores it on the device. */
  importFile(file: File, kind: TrackKind, options?: ImportOptions): Promise<AudioAsset>;
  /**
   * Gets to know a vocal, so that voice effects can start at once. Fails with "cancelled" when
   * another vocal comes first.
   */
  prepareVoice(vocal: AssetRef, options?: Pick<TaskOptions, "onProgress">): Promise<void>;
  /**
   * The key a vocal is sung in, or null if that is not clear. Gets to know the vocal first, and fails
   * like `prepareVoice`.
   */
  hearKey(vocal: AssetRef, options?: Pick<TaskOptions, "signal">): Promise<SungKey | null>;
  /** Finds the notes of a vocal, and where they were missed. Needs what `hearKey` needs. */
  studySinging(
    vocal: AssetRef,
    reference: PitchReference,
    options?: Pick<TaskOptions, "signal">,
  ): Promise<Singing>;
  /** Listens to a beat. Takes seconds, and can be called off. */
  studyBeat(beat: AssetRef, options?: TaskOptions): Promise<BeatStudy>;
  createPlayer(): Player;
  createRecorder(): Recorder;
  /** Renders the project to a file in the given format. A WAV has 24 bits and 48 kHz. */
  exportSong(
    session: RenderSession,
    mode: ExportMode,
    format: ExportFormat,
    options?: TaskOptions,
  ): Promise<File>;
  /** What this browser can make. MP3 and WAV are always among them. */
  exportFormats(): Promise<readonly ExportFormat[]>;
  /** Measures audio that was stored before loudness was kept with it, in LUFS. */
  measureLoudness(asset: AssetRef, options?: Pick<TaskOptions, "signal">): Promise<number | null>;
  /** Rebuilds a take whose recording was cut off, or returns null if too little was captured. */
  recoverTake(assetId: string): Promise<AudioAsset | null>;
  deleteAssets(ids: readonly string[]): Promise<void>;
  /** Removes stored audio that is not in `keep` and has not been touched for an hour. */
  sweepAssets(keep: readonly string[]): Promise<void>;
  /** Removes every export. They are copies, but private ones. */
  deleteExports(): Promise<void>;
  /** How many frames of a take still fit on this device, by the browser's estimate. */
  freeTakeFrames(): Promise<number>;
}

export function createEngineClient(): EngineClient {
  const rpc = startWorker();
  return {
    importFile: (file, kind, options) => importFile(rpc, file, kind, options),
    prepareVoice: (vocal, options) => rpc.call("prepareVoice", vocal, options),
    hearKey: (vocal, options) => rpc.call("hearKey", vocal, options),
    studySinging: (vocal, reference, options) =>
      rpc.call("studySinging", { vocal, reference }, options),
    studyBeat: (beat, options) => rpc.call("studyBeat", beat, options),
    createPlayer: () => new EnginePlayer(rpc),
    createRecorder: () => new EngineRecorder(rpc),
    exportSong: (session, mode, format, options) =>
      rpc.call("exportSong", { session, mode, format }, options),
    exportFormats: () => rpc.call("exportFormats", undefined),
    measureLoudness: (asset, options) => rpc.call("measureLoudness", asset, options),
    recoverTake: (id) => rpc.call("recoverTake", id),
    deleteAssets: (ids) => rpc.call("deleteAssets", ids),
    sweepAssets: (keep) => rpc.call("sweepAssets", keep),
    deleteExports: () => rpc.call("deleteExports", undefined),
    freeTakeFrames: async () => (await rpc.call("freeBytes", undefined)) / BYTES_PER_FRAME,
  };
}

function startWorker(): RpcClient<EngineApi> {
  const worker = new Worker(new URL("./worker/engine.worker.ts", import.meta.url), {
    type: "module",
    name: "howlsai-engine",
  });
  const rpc = createRpcClient<EngineApi>(worker);
  worker.addEventListener("error", ({ message }) => {
    rpc.fail(new EngineError("internal", message || "The audio engine could not start"));
  });
  return rpc;
}

async function importFile(
  rpc: RpcClient<EngineApi>,
  file: File,
  kind: TrackKind,
  options?: ImportOptions,
): Promise<AudioAsset> {
  const id = crypto.randomUUID();
  const result = await rpc.call("importFile", { id, kind, file }, options);
  if (result.status === "imported") return result.asset;

  if (result.seconds > HEAVY_SECONDS) options?.onHeavyFile?.();
  const signal = options?.signal;
  const buffer = await decodeWholeFile(file);
  signal?.throwIfAborted();
  const { port1, port2 } = new MessageChannel();
  const params = { id, kind, sampleRate: buffer.sampleRate, port: port2 };
  const [asset] = await Promise.all([
    rpc.call("importPcm", params, { signal, transfer: [port2] }),
    sendPcm(buffer, port1, signal),
  ]);
  return asset;
}
