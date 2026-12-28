/** A stretch of audio: one array of samples per channel. */
export type AudioBlock = readonly Float32Array[];

export function createBlock(channels: number, frames: number): Float32Array[] {
  return Array.from({ length: channels }, () => new Float32Array(frames));
}

/** Copies `source` into `target`. A mono source fills every target channel. */
export function copyBlock(source: AudioBlock, target: AudioBlock, frames: number): void {
  target.forEach((channel, index) => {
    channel.set(source[Math.min(index, source.length - 1)].subarray(0, frames));
  });
}
