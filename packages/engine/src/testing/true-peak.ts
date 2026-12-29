/** How many points are worked out for every sample, and how many samples each is made from. */
const POINTS = 16;
const TAPS = 64;
const WINDOW_BETA = 8;
/** The points lie between this one of the samples and the next. */
const BEFORE = TAPS / 2 - 1;

const filters = Array.from({ length: POINTS }, (_, point) =>
  Float64Array.from({ length: TAPS }, (__, tap) => {
    const distance = tap - BEFORE - point / POINTS;
    const edge = Math.max(0, 1 - (distance / (TAPS / 2)) ** 2);
    const window = besselI0(WINDOW_BETA * Math.sqrt(edge)) / besselI0(WINDOW_BETA);
    const angle = Math.PI * distance;
    return distance === 0 ? 1 : (window * Math.sin(angle)) / angle;
  }),
);

/** Between the points of the first look, no curve gets more than 3 dB higher. */
const NEAR_PEAK = 0.7;

/**
 * The highest point of the curve through all samples, in dB. It is worked out much more finely than
 * a live meter could, and shares no code with the engine, so that it can catch the engine's mistakes.
 */
export function truePeakDb(signal: Float32Array): number {
  const padded = new Float32Array(signal.length + 2 * TAPS);
  padded.set(signal, TAPS);
  const starts = padded.length - TAPS;

  // The samples and the points halfway between them show where a closer look is worth it.
  const halfway = new Float32Array(starts);
  let peak = 0;
  for (let start = 0; start < starts; start++) {
    halfway[start] = heightAt(padded, start, filters[POINTS / 2]);
    peak = Math.max(peak, halfway[start], Math.abs(padded[start]));
  }
  const line = NEAR_PEAK * peak;
  for (let start = 0; start < starts; start++) {
    const before = Math.abs(padded[start + BEFORE]);
    const after = Math.abs(padded[start + BEFORE + 1]);
    if (before < line && halfway[start] < line && after < line) continue;
    for (const filter of filters) peak = Math.max(peak, heightAt(padded, start, filter));
  }
  return 20 * Math.log10(peak);
}

/** How far from zero the curve is at one point, made from the samples around it. */
function heightAt(samples: Float32Array, start: number, filter: Float64Array): number {
  let value = 0;
  for (let tap = 0; tap < TAPS; tap++) value += filter[tap] * samples[start + tap];
  return Math.abs(value);
}

/** By its integral, which needs no series. */
function besselI0(x: number): number {
  const steps = 200;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += Math.exp(x * Math.cos((Math.PI * (i + 0.5)) / steps));
  return sum / steps;
}
