export interface SincFilterOptions {
  /** How far after its middle frame the filter looks, from 0 to 1. */
  readonly fraction: number;
  /** How many frames it reaches to each side. */
  readonly reach: number;
  /** The highest frequency to let through, as a share of the highest there is. */
  readonly cutoff: number;
  /** Kaiser window shape: a higher number rejects more, but cuts off less sharply. */
  readonly beta: number;
}

/**
 * Works out the value between two samples from those around it. The frame before that point is at
 * index `reach - 1`. The filter is scaled so that silence stays level.
 */
export function createSincFilter({
  fraction,
  reach,
  cutoff,
  beta,
}: SincFilterOptions): Float32Array {
  const taps = Array.from({ length: reach * 2 }, (_, tap) => {
    const distance = tap - reach + 1 - fraction;
    return sinc(distance * cutoff) * kaiser(distance / reach, beta);
  });
  const sum = taps.reduce((total, value) => total + value, 0);
  return Float32Array.from(taps, (value) => value / sum);
}

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}

function kaiser(x: number, beta: number): number {
  return Math.abs(x) >= 1 ? 0 : bessel(beta * Math.sqrt(1 - x * x)) / bessel(beta);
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
