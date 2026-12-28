/** What a microphone usually takes, for browsers that do not say. */
const TYPICAL_INPUT_SECONDS = 0.02;

/** How long the device takes to make a sample audible. Older browsers report less, or nothing. */
export function outputLatencySeconds({
  baseLatency = 0,
  outputLatency = 0,
}: Partial<Pick<AudioContext, "baseLatency" | "outputLatency">>): number {
  return outputLatency > 0 ? outputLatency : baseLatency;
}

/** How long the device takes to hand over what the microphone heard. */
export function inputLatencySeconds(track: MediaStreamTrack): number {
  // Chromium reports this, but the standard types do not list it.
  const { latency } = track.getSettings() as MediaTrackSettings & { latency?: number };
  return latency ?? TYPICAL_INPUT_SECONDS;
}
