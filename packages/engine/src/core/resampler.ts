import { createBlock, type AudioBlock } from "./audio";

/** How many zero crossings the filter reaches to each side. More means a sharper cut-off. */
const ZERO_CROSSINGS = 48;
/** Where the cut-off sits below the highest frequency both rates can carry. */
const ROLLOFF = 0.95;
/** Kaiser window shape: about 90 dB of rejection. */
const KAISER_BETA = 9;

export interface Resampler {
  /** Takes in audio and returns whatever is ready, which may be `input` itself. */
  process(input: AudioBlock, frames: number): Float32Array[];
  /** Returns the rest once all audio is in. */
  flush(): Float32Array[];
}

export interface ResamplerOptions {
  readonly fromRate: number;
  readonly toRate: number;
  readonly channels: number;
}

export function createResampler({ fromRate, toRate, channels }: ResamplerOptions): Resampler {
  return fromRate === toRate
    ? new PassThrough(channels)
    : new SincResampler(fromRate, toRate, channels);
}

class PassThrough implements Resampler {
  constructor(private readonly channels: number) {}

  process(input: AudioBlock, frames: number): Float32Array[] {
    return input.map((channel) => channel.subarray(0, frames));
  }

  flush(): Float32Array[] {
    return createBlock(this.channels, 0);
  }
}

/**
 * Output frame `n` sits at input position `n * down / up`. The position's fraction can only take `up`
 * different values, so the filter for each is worked out once, up front.
 */
class SincResampler implements Resampler {
  private readonly up: number;
  private readonly down: number;
  /** Input frames the filter reaches to each side. */
  private readonly reach: number;
  private readonly filters: readonly Float32Array[];

  /** Input still needed by upcoming output, starting at input frame `pendingStart`. */
  private pending: Float32Array[];
  private pendingStart: number;
  private framesIn = 0;
  private framesOut = 0;

  constructor(
    fromRate: number,
    toRate: number,
    private readonly channels: number,
  ) {
    const divisor = greatestCommonDivisor(fromRate, toRate);
    this.up = toRate / divisor;
    this.down = fromRate / divisor;
    const cutoff = Math.min(1, toRate / fromRate) * ROLLOFF;
    this.reach = Math.ceil(ZERO_CROSSINGS / cutoff);
    this.filters = Array.from({ length: this.up }, (_, phase) =>
      createFilter(phase / this.up, this.reach, cutoff),
    );
    this.pending = createBlock(channels, this.reach);
    this.pendingStart = -this.reach;
  }

  process(input: AudioBlock, frames: number): Float32Array[] {
    this.append(input, frames);
    this.framesIn += frames;
    const lastUsable = this.framesIn - 1 - this.reach;
    return this.produceUntil(Math.floor((lastUsable * this.up + this.up - 1) / this.down) + 1);
  }

  flush(): Float32Array[] {
    this.append(createBlock(this.channels, this.reach + 1), this.reach + 1);
    return this.produceUntil(Math.ceil((this.framesIn * this.up) / this.down));
  }

  private append(input: AudioBlock, frames: number): void {
    this.pending = this.pending.map((pending, index) => {
      const joined = new Float32Array(pending.length + frames);
      joined.set(pending);
      joined.set(input[index].subarray(0, frames), pending.length);
      return joined;
    });
  }

  private produceUntil(end: number): Float32Array[] {
    const count = Math.max(0, end - this.framesOut);
    const output = this.pending.map((pending) => this.filterChannel(pending, count));
    this.framesOut += count;

    const firstNeeded = Math.floor((this.framesOut * this.down) / this.up) - this.reach + 1;
    const spent = Math.max(0, firstNeeded - this.pendingStart);
    this.pending = this.pending.map((pending) => pending.slice(spent));
    this.pendingStart += spent;
    return output;
  }

  private filterChannel(pending: Float32Array, count: number): Float32Array {
    const output = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const position = (this.framesOut + i) * this.down;
      const filter = this.filters[position % this.up];
      const first = Math.floor(position / this.up) - this.reach + 1 - this.pendingStart;
      let sum = 0;
      for (let tap = 0; tap < filter.length; tap++) sum += filter[tap] * pending[first + tap];
      output[i] = sum;
    }
    return output;
  }
}

/** A windowed sinc centred `fraction` of a frame after its middle, scaled so silence stays level. */
function createFilter(fraction: number, reach: number, cutoff: number): Float32Array {
  const taps = Array.from({ length: reach * 2 }, (_, tap) => {
    const distance = tap - reach + 1 - fraction;
    return sinc(distance * cutoff) * kaiser(distance / reach);
  });
  const sum = taps.reduce((total, value) => total + value, 0);
  return Float32Array.from(taps, (value) => value / sum);
}

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

function kaiser(x: number): number {
  return Math.abs(x) >= 1 ? 0 : bessel(KAISER_BETA * Math.sqrt(1 - x * x)) / bessel(KAISER_BETA);
}

/** Modified Bessel function of the first kind, order zero, by its power series. */
function bessel(x: number): number {
  let term = 1;
  let sum = 1;
  for (let k = 1; term > sum * 1e-12; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}
