import { copyBlock, createBlock, type AudioBlock } from "./audio";

/** Delays audio by a fixed number of frames. */
export class DelayLine {
  private readonly history: Float32Array[];
  private position = 0;

  constructor(
    channels: number,
    private readonly delayFrames: number,
  ) {
    this.history = createBlock(channels, delayFrames);
  }

  /** A mono line fills every output channel. */
  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    if (this.delayFrames === 0) {
      copyBlock(input, output, frames);
      return;
    }
    output.forEach((target, index) => {
      const history = this.history[Math.min(index, this.history.length - 1)];
      for (let i = 0; i < frames; i++) {
        const age = this.delayFrames - i;
        target[i] =
          age > 0
            ? history[(this.position + i) % this.delayFrames]
            : input[Math.min(index, input.length - 1)][i - this.delayFrames];
      }
    });
    this.history.forEach((history, index) => {
      for (let i = Math.max(0, frames - this.delayFrames); i < frames; i++) {
        history[(this.position + i) % this.delayFrames] = input[index][i];
      }
    });
    this.position = (this.position + frames) % this.delayFrames;
  }

  reset(): void {
    for (const channel of this.history) channel.fill(0);
    this.position = 0;
  }
}
