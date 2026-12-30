import { SAMPLE_RATE } from "../constants";
import { settle } from "../smoothing";

export type FilterShape = "lowCut" | "highCut" | "lowShelf" | "highShelf" | "bell";

export interface FilterSettings {
  readonly shape: FilterShape;
  readonly hz: number;
  /** For shelves and bells. */
  readonly db?: number;
  /** How narrow a bell is. The other shapes are as steep as they can be without a bump. */
  readonly q?: number;
}

export interface FilterCoefficients {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/** An analogue filter whose frequency is 1. */
interface Model {
  /** Frequency and damping of its pair of poles. */
  readonly pole: number;
  readonly damping: number;
  /** The square of its gain at `r` times its frequency. */
  readonly power: (r: number) => number;
}

const NYQUIST_HZ = SAMPLE_RATE / 2;
/** How far a filter has to fade to be silent: by 80 dB. */
const FADED = 1e-4;

/**
 * Works out a filter that sounds like its analogue model, also close to half the sample rate, where
 * the usual method goes wrong. It rings like the model and is exactly as loud at 0 Hz, at its own
 * frequency and at half the sample rate.
 */
export function designFilter({ shape, hz, db = 0, q }: FilterSettings): FilterCoefficients {
  const boost = matchModel(modelOf(shape, Math.abs(db), q), hz);
  return db < 0 ? invert(boost) : boost;
}

function modelOf(shape: FilterShape, db: number, q = Math.SQRT1_2): Model {
  const a = 10 ** (db / 40);
  const root = Math.sqrt(a);
  /** The square of |c0 + c1 · s + c2 · s²|. */
  const at = (r: number, c0: number, c1: number, c2: number) =>
    (c0 - c2 * r * r) ** 2 + (c1 * r) ** 2;
  const damping = 1 / (2 * q);
  switch (shape) {
    case "lowCut":
      return { pole: 1, damping, power: (r) => r ** 4 / at(r, 1, 1 / q, 1) };
    case "highCut":
      return { pole: 1, damping, power: (r) => 1 / at(r, 1, 1 / q, 1) };
    case "bell":
      return {
        pole: 1,
        damping: damping / a,
        power: (r) => at(r, 1, a / q, 1) / at(r, 1, 1 / (a * q), 1),
      };
    case "lowShelf":
      return {
        pole: 1 / root,
        damping,
        power: (r) => (a * a * at(r, a, root / q, 1)) / at(r, 1, root / q, a),
      };
    case "highShelf":
      return {
        pole: root,
        damping,
        power: (r) => (a * a * at(r, 1, root / q, a)) / at(r, a, root / q, 1),
      };
  }
}

function matchModel({ pole, damping, power }: Model, hz: number): FilterCoefficients {
  const w = (Math.PI * hz * pole) / NYQUIST_HZ;
  const swing =
    damping < 1
      ? Math.cos(w * Math.sqrt(1 - damping ** 2))
      : Math.cosh(w * Math.sqrt(damping ** 2 - 1));
  const a1 = -2 * Math.exp(-damping * w) * swing;
  const a2 = Math.exp(-2 * damping * w);

  // The squared gain of a filter is a mix of three parts, which depend on the frequency alone.
  const p1 = Math.sin((Math.PI * hz) / SAMPLE_RATE) ** 2;
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const lowest = (1 + a1 + a2) ** 2 * power(0);
  const highest = (1 - a1 + a2) ** 2 * power(NYQUIST_HZ / hz);
  const poles = (1 + a1 + a2) ** 2 * p0 + (1 - a1 + a2) ** 2 * p1 - 4 * a2 * p2;
  const bend = (power(1) * poles - lowest * p0 - highest * p1) / p2;

  const half = (Math.sqrt(lowest) + Math.sqrt(highest)) / 2;
  const b0 = (half + Math.sqrt(Math.max(0, half ** 2 + bend))) / 2;
  const b1 = (Math.sqrt(lowest) - Math.sqrt(highest)) / 2;
  return { b0, b1, b2: -bend / (4 * b0), a1, a2 };
}

/** The filter that undoes another one. */
function invert({ b0, b1, b2, a1, a2 }: FilterCoefficients): FilterCoefficients {
  return { b0: 1 / b0, b1: a1 / b0, b2: a2 / b0, a1: b1 / b0, a2: b2 / b0 };
}

/** The square of a filter's gain at a frequency. */
export function filterPower({ b0, b1, b2, a1, a2 }: FilterCoefficients, hz: number): number {
  const w = (2 * Math.PI * hz) / SAMPLE_RATE;
  const power = (c0: number, c1: number, c2: number) =>
    (c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w)) ** 2 +
    (c1 * Math.sin(w) + c2 * Math.sin(2 * w)) ** 2;
  return power(b0, b1, b2) / power(1, a1, a2);
}

/** For how many frames a filter can still be heard when its input stops. */
export function ringingFrames({ a1, a2 }: FilterCoefficients): number {
  const spread = a1 ** 2 - 4 * a2;
  const slowest = spread < 0 ? Math.sqrt(a2) : (Math.abs(a1) + Math.sqrt(spread)) / 2;
  return Math.ceil(Math.log(FADED) / Math.log(slowest));
}

/** A filter at work on one channel. */
export class FilterRun {
  private first = 0;
  private second = 0;

  constructor(private readonly coefficients: FilterCoefficients) {}

  next(sample: number): number {
    const { b0, b1, b2, a1, a2 } = this.coefficients;
    const output = b0 * sample + this.first;
    this.first = settle(b1 * sample - a1 * output + this.second);
    this.second = settle(b2 * sample - a2 * output);
    return output;
  }

  /** Filters samples in place. In one go it is much faster than one by one. */
  process(samples: Float64Array, frames: number): void {
    const { b0, b1, b2, a1, a2 } = this.coefficients;
    let { first, second } = this;
    for (let i = 0; i < frames; i++) {
      const sample = samples[i];
      const output = b0 * sample + first;
      first = settle(b1 * sample - a1 * output + second);
      second = settle(b2 * sample - a2 * output);
      samples[i] = output;
    }
    this.first = first;
    this.second = second;
  }

  reset(): void {
    this.first = 0;
    this.second = 0;
  }
}
