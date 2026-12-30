import type { AudioBlock } from "../audio";
import { SmoothedValue } from "../smoothing";
import { VOICE_HOP_FRAMES } from "./analysis";

const GLIDE_FRAMES = 480;

/** Plays a take with a gain for each of its hops. The gains can change meanwhile. */
export class HopGains {
  private gains: Float32Array = new Float32Array(0);
  /** The frame of the take that comes in next. */
  private position = 0;
  /** What is left of a jump from the last gains to these. */
  private jump = new SmoothedValue(0, GLIDE_FRAMES);

  /** Glides to other gains. Without any, a take passes unchanged. */
  change(gains: Float32Array): void {
    const before = this.gainAt(this.position) + this.jump.value;
    this.gains = gains;
    this.jump = new SmoothedValue(before - this.gainAt(this.position), GLIDE_FRAMES);
    this.jump.setTarget(0);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++, this.position++) {
      const gain = this.gainAt(this.position) + this.jump.next();
      for (let c = 0; c < input.length; c++) output[c][i] = input[c][i] * gain;
    }
  }

  /** The next input frame is `frame` of the take. */
  reset(frame: number): void {
    this.position = frame;
    this.jump.snap();
  }

  /** In a straight line from one hop to the next. */
  private gainAt(frame: number): number {
    const last = this.gains.length - 1;
    if (last < 0) return 1;
    const place = Math.min(last, Math.max(0, frame / VOICE_HOP_FRAMES));
    const hop = Math.floor(place);
    const gain = this.gains[hop];
    return hop === last ? gain : gain + (this.gains[hop + 1] - gain) * (place - hop);
  }
}
