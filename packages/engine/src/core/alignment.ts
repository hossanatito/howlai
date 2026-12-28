export interface RoundTripLatency {
  /** From the engine playing a sample to the singer hearing it. */
  readonly outputSeconds: number;
  /** From the singer making a sound to the engine receiving it. */
  readonly inputSeconds: number;
}

/**
 * Where a take belongs against the beat it was sung to, when both started on the same frame. The
 * singer heard the beat late and was recorded late, so the take has to move earlier.
 */
export function vocalOffsetFrames(latency: RoundTripLatency, sampleRate: number): number {
  const delayFrames = Math.round((latency.outputSeconds + latency.inputSeconds) * sampleRate);
  return delayFrames === 0 ? 0 : -delayFrames;
}
