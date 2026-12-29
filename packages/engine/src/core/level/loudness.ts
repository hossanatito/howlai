import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";

const HOP_FRAMES = SAMPLE_RATE / 10;
const HOPS_PER_BLOCK = 4;
const SILENCE_LUFS = -70;
/** Blocks this much quieter than the rest are pauses, and do not count. */
const PAUSE_LU = 10;
/** Far below anything that could be heard. */
const NOTHING = 1e-30;

/**
 * Measures how loud audio sounds, in LUFS, the way ITU-R BS.1770-4 defines it. It is heard from two
 * speakers, so mono audio counts twice.
 */
export class LoudnessMeter {
  private readonly filters = [new EarFilter(), new EarFilter()];
  /** The energy of every 100 ms. */
  private readonly hops: number[] = [];
  private framesInHop = 0;
  private speakersPerChannel = 1;

  add(block: AudioBlock, frames: number): void {
    this.speakersPerChannel = 2 / block.length;
    let from = 0;
    while (from < frames) {
      const to = Math.min(frames, from + HOP_FRAMES - this.framesInHop);
      block.forEach((channel, index) => {
        this.filters[index].add(channel, from, to);
      });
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
    this.hops.push(this.takeEnergy());
    this.framesInHop = 0;
  }

  private takeEnergy(): number {
    return this.speakersPerChannel * sum(this.filters.map((filter) => filter.takeEnergy()));
  }

  /** The power of overlapping blocks of 400 ms. Shorter audio makes one block. */
  private blockPowers(): number[] {
    const { hops } = this;
    if (hops.length < HOPS_PER_BLOCK) {
      const frames = hops.length * HOP_FRAMES + this.framesInHop;
      return [(sum(hops) + this.takeEnergy()) / frames];
    }
    return hops
      .slice(HOPS_PER_BLOCK - 1)
      .map((_, at) => sum(hops.slice(at, at + HOPS_PER_BLOCK)) / (HOPS_PER_BLOCK * HOP_FRAMES));
  }
}

/** Weighs frequencies by how loud they seem. The numbers are the standard's, for 48 kHz. */
class EarFilter {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private z1 = 0;
  private z2 = 0;
  private energy = 0;

  add(input: Float32Array, from: number, to: number): void {
    // Local copies make this several times faster.
    let { x1, x2, y1, y2, z1, z2, energy } = this;
    for (let i = from; i < to; i++) {
      const x = input[i];
      // A head in the way makes high frequencies louder.
      const y =
        1.53512485958697 * x -
        2.69169618940638 * x1 +
        1.19839281085285 * x2 +
        1.69065929318241 * y1 -
        0.73248077421585 * y2;
      // Ears are weak at low ones.
      const z = y - 2 * y1 + y2 + 1.99004745483398 * z1 - 0.99007225036621 * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      energy += z * z;
    }
    Object.assign(this, { x1, x2, y1, y2, z1, z2, energy });
  }

  /** The energy that has come out of the filter since the last call. */
  takeEnergy(): number {
    const { energy } = this;
    this.energy = 0;
    // In silence these fade towards 0 forever, and some processors are slow with tiny numbers.
    for (const name of ["y1", "y2", "z1", "z2"] as const) {
      if (Math.abs(this[name]) < NOTHING) this[name] = 0;
    }
    return energy;
  }
}

function toLufs(power: number): number {
  return -0.691 + 10 * Math.log10(power);
}

function mean(values: readonly number[]): number {
  return sum(values) / values.length;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
