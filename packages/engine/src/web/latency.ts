/** How long the device takes to make a sample audible. Older browsers report less, or nothing. */
export function outputLatencySeconds(
  context: Partial<Pick<AudioContext, "baseLatency" | "outputLatency">>,
): number {
  return context.outputLatency || context.baseLatency || 0;
}
