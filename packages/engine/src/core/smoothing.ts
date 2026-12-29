import { SAMPLE_RATE } from "./constants";

/** Less than this is nothing. It is far below what can be heard, or even stored. */
const NOTHING = 1e-20;

/**
 * Lets a value that fades away end at 0. Without it, it would go on shrinking, and some processors are
 * up to 50 times slower with the tiny numbers that come before 0. It also ends what is no number or
 * without end, which would otherwise go round in a filter or an echo forever.
 */
export function settle(value: number): number {
  const size = Math.abs(value);
  return size >= NOTHING && size < Infinity ? value : 0;
}

/**
 * For a value that goes a part of the way to its target with every frame: how large that part is, if
 * 63% of the way are to take this long.
 */
export function shareFor(ms: number): number {
  return 1 - Math.exp(-1_000 / (ms * SAMPLE_RATE));
}

/** A value that glides to its target in a straight line, one step per sample. */
export class SmoothedValue {
  private current: number;
  private target: number;
  private step = 0;
  private remaining = 0;

  constructor(
    initial: number,
    private readonly rampFrames: number,
  ) {
    this.current = initial;
    this.target = initial;
  }

  get value(): number {
    return this.current;
  }

  get settled(): boolean {
    return this.remaining === 0;
  }

  setTarget(target: number): void {
    if (target === this.target) return;
    this.target = target;
    this.remaining = this.rampFrames;
    this.step = (target - this.current) / this.rampFrames;
  }

  next(): number {
    if (this.remaining > 0) {
      this.remaining--;
      // Landing exactly on the target stops rounding errors from building up.
      this.current = this.remaining === 0 ? this.target : this.current + this.step;
    }
    return this.current;
  }

  /** Jumps straight to the target. */
  snap(): void {
    this.current = this.target;
    this.remaining = 0;
  }
}

/** Several values that glide to their targets together, in straight lines. */
export class SmoothedValues {
  private readonly current: Float64Array;
  private readonly targets: Float64Array;
  private remaining = 0;

  constructor(
    count: number,
    private readonly rampFrames: number,
  ) {
    this.current = new Float64Array(count);
    this.targets = new Float64Array(count);
  }

  setTargets(targets: readonly number[]): void {
    if (targets.every((target, i) => target === this.targets[i])) return;
    this.targets.set(targets);
    this.remaining = this.rampFrames;
  }

  /** The values for the next frame. They are only valid until this is called again. */
  next(): Float64Array {
    if (this.remaining > 0) {
      for (let i = 0; i < this.current.length; i++) {
        this.current[i] += (this.targets[i] - this.current[i]) / this.remaining;
      }
      this.remaining--;
    }
    return this.current;
  }

  /** Jumps straight to the targets. */
  snap(): void {
    this.current.set(this.targets);
    this.remaining = 0;
  }
}
