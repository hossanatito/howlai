import { SAMPLE_RATE } from "../../core/constants";
import { EngineError, toEngineError } from "../errors";
import { readPcm, type PcmEndReason } from "../pcm-stream";
import type { CapturedTake, EngineApi, TakeEndReason } from "../protocol";
import { AssetWriter, type StoredListener } from "./asset-writer";
import type { AudioStore } from "./audio-store";

/**
 * Stores a take while it is being sung. It resolves when the singing ends or the device cannot
 * store any more, whichever comes first. A take cannot be sung again, so whatever goes wrong, the
 * audio that is on disk by then is kept.
 */
export async function captureTake(
  store: AudioStore,
  { id, sampleRate, port }: Parameters<EngineApi["captureTake"]>[0],
  onStored?: StoredListener,
): Promise<CapturedTake> {
  const file = await store.create(id);
  const writer = new AssetWriter(file, "vocal", onStored);
  let reason: TakeEndReason;
  let failure = new EngineError("empty-file", "Nothing was recorded");
  try {
    reason = await writeStream(writer, port, sampleRate);
  } catch (error) {
    failure = toEngineError(error);
    reason = failure.code === "storage-full" ? "storage-full" : "storage-failed";
  }
  file.close();
  if (writer.storedFrames > 0) return { asset: writer.toAsset(id), reason };
  await store.remove(id);
  throw failure;
}

async function writeStream(
  writer: AssetWriter,
  port: MessagePort,
  sampleRate: number,
): Promise<PcmEndReason> {
  const stream = readPcm(port);
  let securedFrames = 0;
  for (;;) {
    const next = await stream.next();
    if (next.done) {
      writer.end();
      return next.value;
    }
    writer.write(next.value, next.value[0].length, sampleRate);
    if (writer.framesWritten - securedFrames >= SAMPLE_RATE) {
      writer.flush();
      securedFrames = writer.framesWritten;
    }
  }
}
