import { EngineError, type EngineErrorCode } from "../errors";
import { createRpcClient } from "../rpc";
import { writeFully, type AudioFile } from "./audio-store";
import type { FilePiece, Mp3Api } from "./mp3-api";
import type { SongWriter } from "./song-writers";
import { unlessAborted } from "./unless-aborted";

/** A connection that has not brought the worker by then is as good as none. */
const LOAD_LIMIT_MS = 30_000;

/**
 * Makes an MP3 in a worker of its own. The code for it is large and most people never need it, so it
 * is fetched on the spot. A worker stands still while it loads code. In this one, that would hold up
 * the whole engine, and nobody could call the export off.
 */
export async function createMp3Writer(file: AudioFile, signal?: AbortSignal): Promise<SongWriter> {
  const worker = new Worker(new URL("./mp3.worker.ts", import.meta.url), {
    type: "module",
    name: "howlsai-mp3",
  });
  const rpc = createRpcClient<Mp3Api>(worker);
  const fail = (code: EngineErrorCode, message: string) => {
    rpc.fail(new EngineError(code, message));
  };
  let isLoaded = false;
  worker.addEventListener("error", (event) => {
    // Otherwise it goes on to whoever started this worker, and the whole engine counts as broken.
    event.preventDefault();
    const code = isLoaded ? "internal" : "encoder-missing";
    fail(code, event.message || "The MP3 worker stopped");
  });
  const timer = setTimeout(() => {
    fail("encoder-missing", "The MP3 worker took too long to load");
  }, LOAD_LIMIT_MS);
  try {
    await unlessAborted(rpc.call("start", undefined), signal);
    isLoaded = true;
  } catch (reason) {
    worker.terminate();
    throw reason;
  } finally {
    clearTimeout(timer);
  }

  const write = (pieces: readonly FilePiece[]) => {
    for (const { data, position } of pieces) writeFully(file, data, position);
  };
  return {
    add: async (block, frames) => {
      const channels = block.map((channel) => channel.slice(0, frames));
      const transfer = channels.map(({ buffer }) => buffer);
      write(await rpc.call("add", channels, { transfer }));
    },
    finish: async () => {
      write(await rpc.call("finish", undefined));
      worker.terminate();
    },
    cancel: () => {
      worker.terminate();
      return Promise.resolve();
    },
  };
}
