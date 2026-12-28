import type { AudioBlock } from "./audio";
import { FRAMES_PER_PEAK } from "./constants";

/** Boils audio down to the loudest sample of every 1,024 frames, for drawing a waveform. */
export class PeakBuilder {
  private readonly peaks: number[] = [];
  private peak = 0;
  private framesInPeak = 0;

  add(input: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      for (const channel of input) this.peak = Math.max(this.peak, Math.abs(channel[i]));
      if (++this.framesInPeak === FRAMES_PER_PEAK) this.closePeak();
    }
  }

  finish(): Float32Array {
    if (this.framesInPeak > 0) this.closePeak();
    return Float32Array.from(this.peaks);
  }

  private closePeak(): void {
    this.peaks.push(this.peak);
    this.peak = 0;
    this.framesInPeak = 0;
  }
}
