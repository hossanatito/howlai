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

/** Fades from `target` to `next` over the block, leaving the result in `target`. */
export function crossfade(target: AudioBlock, next: AudioBlock, frames: number): void {
  target.forEach((channel, index) => {
    for (let i = 0; i < frames; i++) {
      channel[i] += (next[index][i] - channel[i]) * ((i + 1) / frames);
    }
  });
}

/** Stored audio that can be read from any position. */
export interface FrameSource {
  readonly channels: number;
  readonly frames: number;
  /** Fills `output`, using silence for anything before the start or after the end. */
  read(position: number, output: AudioBlock, frames: number): void;
}

/** The same audio, with every sample multiplied by `gain`. */
export function amplify(source: FrameSource, gain: number): FrameSource {
  return {
    channels: source.channels,
    frames: source.frames,
    read: (position, output, frames) => {
      source.read(position, output, frames);
      for (const channel of output) {
        for (let i = 0; i < frames; i++) channel[i] *= gain;
      }
    },
  };
}
