import { toGain } from "../decibels";
import type { VoiceAnalysis } from "../voice/analysis";

/** A breath and the sound next to it overlap a little, so its ends stay as they are. */
const UNTOUCHED_HOPS = 2;
const FADE_HOPS = 8;

/** The gain of a take at every hop, with its breaths turned down. */
export function breathCurve({ level, breaths }: VoiceAnalysis, turnDownDb: number): Float32Array {
  const gains = new Float32Array(level.length).fill(1);
  for (let i = 0; i < breaths.length; i += 2) {
    const [from, to] = breaths.subarray(i, i + 2);
    for (let hop = from; hop < to; hop++) {
      const inside = Math.min(hop - from, to - 1 - hop) - UNTOUCHED_HOPS;
      const share = Math.min(1, Math.max(0, inside / FADE_HOPS));
      gains[hop] = toGain(-turnDownDb * share);
    }
  }
  return gains;
}
