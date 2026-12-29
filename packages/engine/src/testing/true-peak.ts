/** How many points are worked out for every sample, and how many samples each is made from. */
const POINTS = 16;
const TAPS = 64;
const WINDOW_BETA = 8;

const filters = Array.from({ length: POINTS }, (_, point) =>
  Float64Array.from({ length: TAPS }, (__, tap) => {
    const distance = tap - TAPS / 2 + 1 - point / POINTS;
    const edge = Math.max(0, 1 - (distance / (TAPS / 2)) ** 2);
    const window = besselI0(WINDOW_BETA * Math.sqrt(edge)) / besselI0(WINDOW_BETA);
    const angle = Math.PI * distance;
    return distance === 0 ? 1 : (window * Math.sin(angle)) / angle;
  }),
);

/**
 * The highest point of the curve through all samples, in dB. It is worked out much more finely than
 * a live meter could, and shares no code with the engine, so that it can catch the engine's mistakes.
 */
export function truePeakDb(signal: Float32Array): number {
  const padded = new Float32Array(signal.length + 2 * TAPS);
  padded.set(signal, TAPS);
  let peak = 0;
  for (let start = 0; start + TAPS <= padded.length; start++) {
    for (const filter of filters) {
      let value = 0;
      for (let tap = 0; tap < TAPS; tap++) value += filter[tap] * padded[start + tap];
      peak = Math.max(peak, Math.abs(value));
    }
  }
  return 20 * Math.log10(peak);
}

/** By its integral, which needs no series. */
function besselI0(x: number): number {
  const steps = 200;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += Math.exp(x * Math.cos((Math.PI * (i + 0.5)) / steps));
  return sum / steps;
}
