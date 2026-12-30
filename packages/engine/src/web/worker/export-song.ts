import { createBlock } from "../../core/audio";
import { toEngineError } from "../errors";
import type { ExportParams } from "../protocol";
import type { CallContext } from "../rpc";
import { requireSpace, type AudioStore } from "./audio-store";
import { openSession, type SessionDeps } from "./open-session";
import { bytesFor, createSongWriter, type SongWriter } from "./song-writers";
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
export async function exportSong(
  { exports, ...deps }: ExportDeps,
  params: ExportParams,
  { signal, onProgress }: CallContext,
): Promise<string> {
  const { session, mode, format } = params;
  await sweep(exports, { olderThanMs: DOWNLOAD_MS });
  let studied = 0;
  const onStudyProgress = (progress: number) => {
    studied = STUDY_SHARE * progress;
    if (!signal.aborted) onProgress(studied);
  };
  const { renderer, close } = await openSession(deps, session, {
    mode,
    isLevelled: !isExactCopy(params),
    signal,
    onStudyProgress,
  });
  try {
    const { channels, totalFrames } = renderer;
    const shape = { channels, frames: totalFrames };
    const fileBytes = bytesFor(format, shape);
    if ((await exports.freeBytes()) < fileBytes) await sweep(exports, { olderThanMs: 0 });
    await requireSpace(exports, fileBytes);

    const id = crypto.randomUUID();
    const file = await exports.create(id);
    let writer: SongWriter | null = null;
    try {
      writer = await createSongWriter(format, file, shape, signal);
      const block = createBlock(channels, FRAMES_PER_STEP);
      for (let from = 0; from < totalFrames; from += FRAMES_PER_STEP) {
        const frames = Math.min(FRAMES_PER_STEP, totalFrames - from);
        renderer.render(block, frames);
        await writer.add(block, frames);
        onProgress(studied + ((1 - studied) * (from + frames)) / totalFrames);
        await yieldToEvents();
        signal.throwIfAborted();
      }
      await writer.finish();
      file.close();
      return id;
    } catch (reason) {
      // It may have failed itself, and then has nothing to add.
      await writer?.cancel().catch(() => undefined);
      file.close();
      await exports.remove(id);
      throw toEngineError(reason);
    }
  } finally {
    close();
  }
}

/** Only a WAV can hold a recording sample for sample, and only the Original has nothing done to it. */
function isExactCopy({ session: { beat, mix, modules }, mode, format }: ExportParams): boolean {
  const isAlone = mode === "vocal" || !beat;
  const isOriginal = modules.length === 0 && mix.vocalTrimDb === 0 && !mix.vocalTone;
  return format === "wav" && isAlone && isOriginal;
}
