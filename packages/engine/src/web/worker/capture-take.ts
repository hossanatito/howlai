import { SAMPLE_RATE } from "../../core/constants";
import { toEngineError } from "../errors";
import { readPcm } from "../pcm-stream";
import type { CapturedTake, EngineApi, TakeEndReason } from "../protocol";
import { AssetWriter, writeAsset } from "./asset-writer";
import type { AudioStore } from "./audio-store";

/**
 * Stores a take while it is being sung. It resolves when the singing ends or the device is full,
 * whichever comes first; either way, what was sung is kept.
 */
export async function captureTake(
  store: AudioStore,
  { id, sampleRate, port }: Parameters<EngineApi["captureTake"]>[0],
): Promise<CapturedTake> {
  let reason: TakeEndReason = "stopped";
  const asset = await writeAsset(store, id, "vocal", async (writer) => {
    reason = await writeStream(writer, port, sampleRate);
  });
  return { asset, reason };
}

async function writeStream(
  writer: AssetWriter,
  port: MessagePort,
  sampleRate: number,
): Promise<TakeEndReason> {
  const stream = readPcm(port);
  let securedFrames = 0;
  for (;;) {
    const next = await stream.next();
    try {
      if (next.done) {
        writer.end();
        return next.value;
      }
      writer.write(next.value, next.value[0].length, sampleRate);
      if (writer.framesWritten - securedFrames >= SAMPLE_RATE) {
        writer.flush();
        securedFrames = writer.framesWritten;
      }
    } catch (reason) {
      const error = toEngineError(reason);
      if (error.code !== "storage-full" || writer.framesWritten === 0) throw error;
      return error.code;
    }
  }
}
