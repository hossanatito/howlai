import { SAMPLE_RATE } from "../core/constants";
import { EngineError } from "./errors";
import type { PcmMessage } from "./pcm-stream";

const FRAMES_PER_MESSAGE = SAMPLE_RATE;

/**
 * Decodes a file in one go with the browser's own decoder. This needs the whole song in memory, so
 * it is only for browsers that cannot decode piece by piece.
 */
export async function decodeWholeFile(file: File): Promise<AudioBuffer> {
  const context = new OfflineAudioContext({ length: 1, sampleRate: SAMPLE_RATE });
  try {
    return await context.decodeAudioData(await file.arrayBuffer());
  } catch (reason) {
    throw new EngineError("unsupported-file", String(reason));
  }
}

/** Sends decoded audio through a port in pieces, letting the page breathe in between. */
export async function sendPcm(
  buffer: AudioBuffer,
  port: MessagePort,
  signal?: AbortSignal,
): Promise<void> {
  for (let from = 0; from < buffer.length && !signal?.aborted; from += FRAMES_PER_MESSAGE) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel).slice(from, from + FRAMES_PER_MESSAGE),
    );
    const message: PcmMessage = { type: "audio", channels };
    port.postMessage(
      message,
      channels.map((channel) => channel.buffer),
    );
    await new Promise((resolve) => setTimeout(resolve));
  }
  port.postMessage({ type: "end", reason: "stopped" } satisfies PcmMessage);
}
