import type { AudioBlock } from "../core/audio";
import { LoudnessMeter } from "../core/level/loudness";

/** The loudness of a whole signal in LUFS, or NaN if there is nothing to hear in it. */
export function loudnessOf(signal: AudioBlock): number {
  const meter = new LoudnessMeter();
  meter.add(signal, signal[0].length);
  return meter.finish() ?? NaN;
}
