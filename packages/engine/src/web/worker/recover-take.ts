import { SAMPLE_RATE } from "../../core/constants";
import { LoudnessMeter } from "../../core/level/loudness";
import { PeakBuilder } from "../../core/peaks";
import { toEngineError } from "../errors";
import type { AudioAsset } from "../protocol";
import { BYTES_PER_SAMPLE } from "./asset-writer";
import type { AudioStore } from "./audio-store";

const SHORTEST_TAKE_FRAMES = SAMPLE_RATE / 2;
const FRAMES_PER_READ = SAMPLE_RATE;

/** Rebuilds a take whose recording was cut off. Returns null if there is not enough to keep. */
export async function recoverTake(store: AudioStore, id: string): Promise<AudioAsset | null> {
  const file = await store.open(id).catch((reason: unknown) => {
    const error = toEngineError(reason);
    if (error.code === "asset-missing") return null;
    throw error;
  });
  if (!file) return null;

  const frames = Math.floor(file.getSize() / BYTES_PER_SAMPLE);
  const peaks = new PeakBuilder();
  const meter = new LoudnessMeter();
  const buffer = new Float32Array(FRAMES_PER_READ);
  for (let from = 0; from < frames; from += FRAMES_PER_READ) {
    const count = Math.min(FRAMES_PER_READ, frames - from);
    file.read(buffer.subarray(0, count), { at: from * BYTES_PER_SAMPLE });
    peaks.add([buffer], count);
    meter.add([buffer], count);
  }
  file.close();

  if (frames < SHORTEST_TAKE_FRAMES) {
    await store.remove(id);
    return null;
  }
  return { id, channels: 1, frames, peaks: peaks.finish(), loudness: meter.finish() };
}
