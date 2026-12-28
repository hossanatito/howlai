/** How long the device takes to make a sample audible. Older browsers report less, or nothing. */
export function outputLatencySeconds({
  baseLatency = 0,
  outputLatency = 0,
}: Partial<Pick<AudioContext, "baseLatency" | "outputLatency">>): number {
  return outputLatency > 0 ? outputLatency : baseLatency;
}
