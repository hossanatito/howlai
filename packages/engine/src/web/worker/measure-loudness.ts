import { createBlock } from "../../core/audio";
import { SAMPLE_RATE } from "../../core/constants";
import { LoudnessMeter } from "../../core/level/loudness";
import type { AssetRef } from "../protocol";
import type { AssetPool } from "./asset-pool";
import { yieldToEvents } from "./yield-to-events";

const FRAMES_PER_STEP = SAMPLE_RATE;

/** The loudness of audio that is already stored, in LUFS, or null if there is nothing to hear. */
export async function measureLoudness(
  pool: AssetPool,
  asset: AssetRef,
  signal: AbortSignal,
): Promise<number | null> {
  const opened = await pool.open(asset);
  try {
    const meter = new LoudnessMeter();
    const block = createBlock(asset.channels, FRAMES_PER_STEP);
    for (let from = 0; from < asset.frames; from += FRAMES_PER_STEP) {
      signal.throwIfAborted();
      const frames = Math.min(FRAMES_PER_STEP, asset.frames - from);
      opened.source.read(from, block, frames);
      meter.add(block, frames);
      await yieldToEvents();
    }
    return meter.finish();
  } finally {
    opened.release();
  }
}
