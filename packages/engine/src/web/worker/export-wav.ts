import { createBlock } from "../../core/audio";
import { SAMPLE_RATE } from "../../core/constants";
import { createWavHeader, encodePcm24, PCM24_BYTES, WAV_HEADER_BYTES } from "../../core/wav";
import { toEngineError } from "../errors";
import type { EngineApi, ExportMode, RenderSession } from "../protocol";
import type { CallContext } from "../rpc";
import { requireSpace, writeFully, type AudioStore } from "./audio-store";
import { openSession, type SessionDeps } from "./open-session";
import { sweep } from "./sweep";
import { yieldToEvents } from "./yield-to-events";

const FRAMES_PER_STEP = 16_384;
/** Ample time for the browser to copy an export to the person's downloads. */
export const DOWNLOAD_MS = 2 * 60 * 1_000;

/** How much of the progress goes to studying the vocal, if that is not done yet. */
const STUDY_SHARE = 0.5;

interface ExportDeps extends SessionDeps {
  readonly exports: AudioStore;
}

/**
 * Renders to a file step by step, so memory use does not grow with the length of the song. Returns
 * the id of the export.
 */
export async function exportWav(
  { exports, ...deps }: ExportDeps,
  { session, mode }: Parameters<EngineApi["exportWav"]>[0],
  { signal, onProgress }: CallContext,
): Promise<string> {
  await sweep(exports, { olderThanMs: DOWNLOAD_MS });
  let studied = 0;
  const onStudyProgress = (progress: number) => {
    studied = STUDY_SHARE * progress;
    if (!signal.aborted) onProgress(studied);
  };
  const { renderer, close } = await openSession(deps, session, {
    mode,
    isLevelled: !isOriginalAlone(session, mode),
    signal,
    onStudyProgress,
  });
  try {
    const { channels, totalFrames } = renderer;
    const dataBytes = totalFrames * channels * PCM24_BYTES;
    const fileBytes = WAV_HEADER_BYTES + dataBytes + 1;
    if ((await exports.freeBytes()) < fileBytes) await sweep(exports, { olderThanMs: 0 });
    await requireSpace(exports, fileBytes);

    const id = crypto.randomUUID();
    const file = await exports.create(id);
    let position = 0;
    const append = (bytes: Uint8Array<ArrayBuffer>) => {
      writeFully(file, bytes, position);
      position += bytes.length;
    };

    try {
      append(createWavHeader({ sampleRate: SAMPLE_RATE, channels, frames: totalFrames }));
      const block = createBlock(channels, FRAMES_PER_STEP);
      const bytes = new Uint8Array(FRAMES_PER_STEP * channels * PCM24_BYTES);
      for (let from = 0; from < totalFrames; from += FRAMES_PER_STEP) {
        const frames = Math.min(FRAMES_PER_STEP, totalFrames - from);
        renderer.render(block, frames);
        encodePcm24(block, frames, bytes);
        append(bytes.subarray(0, frames * channels * PCM24_BYTES));
        onProgress(studied + ((1 - studied) * (from + frames)) / totalFrames);
        await yieldToEvents();
        signal.throwIfAborted();
      }
      append(new Uint8Array(dataBytes % 2));
      file.close();
      return id;
    } catch (reason) {
      file.close();
      await exports.remove(id);
      throw toEngineError(reason);
    }
  } finally {
    close();
  }
}

/** The recording with nothing done to it and nothing added comes out sample for sample. */
function isOriginalAlone({ beat, modules }: RenderSession, mode: ExportMode): boolean {
  return (mode === "vocal" || !beat) && modules.every(({ bypass }) => bypass);
}
