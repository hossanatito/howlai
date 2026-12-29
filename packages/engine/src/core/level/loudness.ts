import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { Ears, toLufs } from "./ears";

const HOP_FRAMES = SAMPLE_RATE / 10;
const HOPS_PER_BLOCK = 4;
const SILENCE_LUFS = -70;
/** Blocks this much quieter than the rest are pauses, and do not count. */
const PAUSE_LU = 10;

/**
 * Measures how loud audio sounds, in LUFS, the way ITU-R BS.1770-4 defines it. It is heard from two
 * speakers, so mono audio counts twice.
 */
export class LoudnessMeter {
  private readonly ears = new Ears();
  /** The energy of every 100 ms. */
  private readonly hops: number[] = [];
  private framesInHop = 0;

  add(block: AudioBlock, frames: number): void {
    let from = 0;
    while (from < frames) {
      const to = Math.min(frames, from + HOP_FRAMES - this.framesInHop);
      this.ears.add(block, from, to);
      this.framesInHop += to - from;
      from = to;
      if (this.framesInHop === HOP_FRAMES) this.closeHop();
    }
  }

  /** The loudness of everything added, or null if there is nothing to hear in it. Call this last. */
  finish(): number | null {
    const heard = this.blockPowers().filter((power) => toLufs(power) > SILENCE_LUFS);
    const threshold = toLufs(mean(heard)) - PAUSE_LU;
    const loudness = toLufs(mean(heard.filter((power) => toLufs(power) > threshold)));
    return Number.isFinite(loudness) ? loudness : null;
  }

  private closeHop(): void {
    this.hops.push(this.ears.takeEnergy());
    this.framesInHop = 0;
  }

  /** The power of overlapping blocks of 400 ms. Shorter audio makes one block. */
  private blockPowers(): number[] {
    const { hops } = this;
    if (hops.length < HOPS_PER_BLOCK) {
      const frames = hops.length * HOP_FRAMES + this.framesInHop;
      return [(sum(hops) + this.ears.takeEnergy()) / frames];
    }
    return hops
      .slice(HOPS_PER_BLOCK - 1)
      .map((_, at) => sum(hops.slice(at, at + HOPS_PER_BLOCK)) / (HOPS_PER_BLOCK * HOP_FRAMES));
  }
}

function mean(values: readonly number[]): number {
  return sum(values) / values.length;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
