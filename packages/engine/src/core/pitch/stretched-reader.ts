import { createSincFilter } from "../sinc-filter";

/** How many frames to either side of a place are used to work out what lies there. */
const REACH = 8;
const FASTEST = 2;
/** A place between two frames is rounded to this many steps. */
const STEPS = 512;

/** Reads recorded sound faster or slower than it was, which moves everything in it up or down. */
export class StretchedReader {
  /** The weights of the frames around a place, for every step between two frames. */
  private readonly weights = new Float32Array((STEPS + 1) * 2 * REACH * FASTEST);
  private reach = REACH;

  constructor() {
    this.setRatio(1);
  }

  /** How many frames further on the next place to read will be, up to 2. */
  setRatio(ratio: number): void {
    // What would end up above half the sample rate has to go, or it would come back as a false tone.
    // The faster it is read, the closer together that has to happen.
    this.reach = Math.ceil(REACH * Math.max(1, ratio));
    const cutoff = Math.min(1, 0.95 / ratio);
    for (let step = 0; step <= STEPS; step++) {
      const options = { fraction: step / STEPS, reach: this.reach, cutoff, beta: 5.5 };
      this.weights.set(createSincFilter(options), step * 2 * this.reach);
    }
  }

  /** What lies at a place in a ring buffer, which may be between two of its frames. */
  read(ring: Float32Array, mask: number, at: number): number {
    const { weights } = this;
    const taps = 2 * this.reach;
    const before = Math.floor(at);
    const row = Math.round((at - before) * STEPS) * taps;
    const first = before - this.reach + 1;
    let value = 0;
    for (let tap = 0; tap < taps; tap++) value += weights[row + tap] * ring[(first + tap) & mask];
    return value;
  }
}
