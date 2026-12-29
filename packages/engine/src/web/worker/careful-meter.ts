import type { AudioBlock } from "../../core/audio";
import { LoudnessMeter } from "../../core/level/loudness";

/** Measures audio while it is being stored. The audio is worth more, so this never fails. */
export class CarefulMeter {
  private meter: LoudnessMeter | null = new LoudnessMeter();

  add(block: AudioBlock, frames: number): void {
    this.attempt((meter) => {
      meter.add(block, frames);
    });
  }

  /** In LUFS, or null if there is nothing to hear or measuring went wrong. Call this last. */
  finish(): number | null {
    return this.attempt((meter) => meter.finish()) ?? null;
  }

  private attempt<T>(step: (meter: LoudnessMeter) => T): T | undefined {
    try {
      return this.meter ? step(this.meter) : undefined;
    } catch {
      this.meter = null;
      return undefined;
    }
  }
}
