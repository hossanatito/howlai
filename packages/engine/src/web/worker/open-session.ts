import { effects } from "../../core/effects";
import { chooseLevels } from "../../core/level/levels";
import { createRenderer, type Renderer, type RenderMode } from "../../core/renderer";
import { NO_VOICE } from "../../core/voice/analysis";
import { EngineError } from "../errors";
import type { RenderSession } from "../protocol";
import type { AssetPool, OpenAsset } from "./asset-pool";
import type { VoiceLibrary } from "./voice-library";

export interface OpenSession {
  readonly renderer: Renderer;
  readonly close: () => void;
}

export interface SessionDeps {
  readonly pool: AssetPool;
  readonly voices: VoiceLibrary;
}

interface OpenOptions {
  readonly mode: RenderMode;
  /** Whether to bring each track to its standard loudness, or to leave the audio as it is. */
  readonly isLevelled: boolean;
  /** Whether the original can be heard in place of the effects. */
  readonly canCompare?: boolean;
  readonly signal?: AbortSignal;
  /** Called from 0 to 1 while a vocal has to be studied first. */
  readonly onStudyProgress?: (progress: number) => void;
}

/** Opens a project's audio and gets it ready to render. */
export async function openSession(
  { pool, voices }: SessionDeps,
  { vocal, beat, mix, modules }: RenderSession,
  { mode, isLevelled, canCompare, signal, onStudyProgress }: OpenOptions,
): Promise<OpenSession> {
  const opened: OpenAsset[] = [];
  const close = () => {
    for (const asset of opened) asset.release();
  };
  try {
    // Even an effect that is switched off counts, so that switching it on works right away.
    const needsVoice =
      mode !== "beat" && modules.some(({ type }) => effects.get(type)?.stage === "voice");
    const voice =
      vocal && needsVoice
        ? await unlessAborted(voices.prepare(vocal, onStudyProgress), signal)
        : NO_VOICE;
    const sources = { vocal: null as OpenAsset | null, beat: null as OpenAsset | null };
    if (vocal) opened.push((sources.vocal = await pool.open(vocal)));
    if (beat) opened.push((sources.beat = await pool.open(beat)));
    const renderer = await createRenderer({
      vocal: sources.vocal?.source ?? null,
      voice,
      beat: sources.beat?.source ?? null,
      mix,
      modules,
      registry: effects,
      mode,
      levels: isLevelled ? chooseLevels(vocal, beat) : null,
      vocalPeaks: vocal?.peaks ?? null,
      canCompare,
    });
    return { renderer, close };
  } catch (reason) {
    close();
    throw reason;
  }
}

/** Stops waiting on abort. The work itself goes on, since others may be waiting for it too. */
function unlessAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      reject(new EngineError("cancelled"));
    };
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort);
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}
