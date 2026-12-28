import type { FrameSource } from "../core/renderer";

/** Audio held in memory, with silence on either side like any other source. */
export function arraySource(...channels: Float32Array[]): FrameSource {
  return {
    channels: channels.length,
    frames: channels[0].length,
    read: (position, output, frames) => {
      output.forEach((target, index) => {
        for (let i = 0; i < frames; i++) target[i] = channels[index][position + i] ?? 0;
      });
    },
  };
}
