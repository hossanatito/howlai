import { SILENT_LEVEL_DB, VOICE_HOP_FRAMES } from "./analysis";

/** Measures how loud every hop of a vocal is, as it comes in. */
export class HopLevels {
  private readonly levels: number[] = [];
  private energy = 0;
  private framesInHop = 0;

  add(audio: Float32Array, frames: number): void {
    for (let i = 0; i < frames; i++) {
      this.energy += audio[i] * audio[i];
      if (++this.framesInHop === VOICE_HOP_FRAMES) this.closeHop();
    }
  }

  finish(): Float32Array {
    if (this.framesInHop > 0) this.closeHop();
    return Float32Array.from(this.levels);
  }

  private closeHop(): void {
    const level = 10 * Math.log10(this.energy / this.framesInHop);
    this.levels.push(Math.max(SILENT_LEVEL_DB, level));
    this.energy = 0;
    this.framesInHop = 0;
  }
}
