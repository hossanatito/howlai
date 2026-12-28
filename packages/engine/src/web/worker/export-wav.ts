import { createBlock } from "../../core/audio";
import { SAMPLE_RATE } from "../../core/constants";
import { createWavHeader, encodePcm24, PCM24_BYTES, WAV_HEADER_BYTES } from "../../core/wav";
import { toEngineError } from "../errors";
import type { EngineApi } from "../protocol";
import type { CallContext } from "../rpc";
import type { AssetPool } from "./asset-pool";
import { requireSpace, writeFully, type AudioStore } from "./audio-store";
import { openSession } from "./open-session";
import { sweep } from "./sweep";
import { yieldToEvents } from "./yield-to-events";

const FRAMES_PER_STEP = 16_384;
/** Ample time for the browser to copy an export to the person's downloads. */
export const DOWNLOAD_MS = 2 * 60 * 1_000;

interface ExportDeps {
  readonly pool: AssetPool;
  readonly exports: AudioStore;
}

/** Renders to a file step by step, so memory use does not grow with the length of the song. */
export async function exportWav(
  { pool, exports }: ExportDeps,
  { session, mode }: Parameters<EngineApi["exportWav"]>[0],
  { signal, onProgress }: CallContext,
): Promise<{ id: string; clipped: boolean }> {
  await sweep(exports, { olderThanMs: DOWNLOAD_MS });
  const { renderer, close } = await openSession(pool, session, mode);
  try {
    const { channels, totalFrames } = renderer;
    const dataBytes = totalFrames * channels * PCM24_BYTES;
    const fileBytes = WAV_HEADER_BYTES + dataBytes + 1;
    if ((await exports.freeBytes()) < fileBytes) await sweep(exports, { olderThanMs: 0 });
    await requireSpace(exports, fileBytes);

    const id = crypto.randomUUID();
    const file = await exports.create(id);
    let position = 0;
    let clippedSamples = 0;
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
        clippedSamples += encodePcm24(block, frames, bytes);
        append(bytes.subarray(0, frames * channels * PCM24_BYTES));
        onProgress((from + frames) / totalFrames);
        await yieldToEvents();
        signal.throwIfAborted();
      }
      append(new Uint8Array(dataBytes % 2));
      file.close();
      return { id, clipped: clippedSamples > 0 };
    } catch (reason) {
      file.close();
      await exports.remove(id);
      throw toEngineError(reason);
    }
  } finally {
    close();
  }
}
