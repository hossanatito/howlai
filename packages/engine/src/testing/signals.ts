/** Repeatable white noise between -amplitude and +amplitude. */
export function noise(frames: number, amplitude = 0.5, seed = 1): Float32Array {
  let state = seed;
  return Float32Array.from({ length: frames }, () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return (state / 2 ** 31 - 1) * amplitude;
  });
}

export function sine(
  frequency: number,
  frames: number,
  amplitude = 0.5,
  sampleRate = 48_000,
): Float32Array {
  const step = (2 * Math.PI * frequency) / sampleRate;
  return Float32Array.from({ length: frames }, (_, i) => amplitude * Math.sin(step * i));
}

/** A single full-scale sample followed by silence. */
export function impulse(frames: number): Float32Array {
  const signal = new Float32Array(frames);
  signal[0] = 1;
  return signal;
}

/** 80 dB below full scale. */
export const INAUDIBLE = 1e-4;

export function loudest(signal: Float32Array): number {
  return signal.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
}

/** How strong a tone is in a signal. For an exact answer, the signal holds whole periods of it. */
export function amplitudeAt(frequency: number, signal: Float32Array): number {
  const step = (2 * Math.PI * frequency) / 48_000;
  let [re, im] = [0, 0];
  signal.forEach((value, i) => {
    re += value * Math.cos(step * i);
    im += value * Math.sin(step * i);
  });
  return (2 * Math.hypot(re, im)) / signal.length;
}
