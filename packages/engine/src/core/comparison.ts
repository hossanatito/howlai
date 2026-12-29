import { createBlock, crossfade, type AudioBlock, type FrameSource } from "./audio";
import { LoudnessMatch } from "./level/loudness-match";
import { SmoothedValue } from "./smoothing";

const FADE_FRAMES = 480;
const GAIN_GLIDE_FRAMES = 2_400;

/**
 * Lets people hear what they sang in place of what the effects made of it. The effects go on
 * underneath, so that they are where they should be when they come back. The original is played as loud
 * as the effects are, because louder always sounds better.
 */
export class Comparison {
  private readonly original: AudioBlock;
  private readonly moved: AudioBlock;
  private readonly match = new LoudnessMatch();
  private readonly gain = new SmoothedValue(1, GAIN_GLIDE_FRAMES);
  /** From 0 to 1: how much of what is heard is the original. */
  private readonly share = new SmoothedValue(0, FADE_FRAMES);
  /** The frame of the take that comes next, unless the take is moved. */
  private nextFrame: number | null = null;

  /** Blocks are never longer than `maxFrames`. */
  constructor(
    private readonly take: FrameSource,
    maxFrames: number,
  ) {
    this.original = createBlock(take.channels, maxFrames);
    this.moved = createBlock(take.channels, maxFrames);
  }

  hearOriginal(isOn: boolean): void {
    this.share.setTarget(isOn ? 1 : 0);
  }

  settingsChanged(): void {
    this.match.settingsChanged();
  }

  /** The next audio comes from somewhere else in the song. */
  reset(): void {
    this.nextFrame = null;
    this.match.skip();
    this.share.snap();
    this.gain.setTarget(this.match.gain);
    this.gain.snap();
  }

  /**
   * Puts the original in place of the processed voice, as far as that is wanted. The two begin at the
   * same frame of the take.
   */
  mix(processed: AudioBlock, takeFrame: number, frames: number): void {
    this.readOriginal(takeFrame, frames);
    for (let from = 0; from < frames;) {
      // The gain may only change at the same frames whatever the blocks are.
      const count = Math.min(frames - from, this.match.framesLeftInHop);
      this.gain.setTarget(this.match.gain);
      this.match.add(this.original, processed, from, count);
      this.fade(processed, from, from + count);
      from += count;
    }
  }

  private readOriginal(takeFrame: number, frames: number): void {
    const expected = this.nextFrame ?? takeFrame;
    this.take.read(expected, this.original, frames);
    if (expected !== takeFrame) {
      this.take.read(takeFrame, this.moved, frames);
      crossfade(this.original, this.moved, frames);
    }
    this.nextFrame = takeFrame + frames;
  }

  private fade(processed: AudioBlock, from: number, to: number): void {
    const { original } = this;
    for (let i = from; i < to; i++) {
      const gain = this.gain.next();
      const share = this.share.next();
      if (share === 0) continue;
      for (let c = 0; c < processed.length; c++) {
        const sample = original[Math.min(c, original.length - 1)][i] * gain;
        processed[c][i] += (sample - processed[c][i]) * share;
      }
    }
  }
}
