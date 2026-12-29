import { FFT_SIZE, transform } from "../core/voice/fft";

/** The power of a signal between two frequencies, in dB. */
export function powerDb(signal: Float32Array, fromHz: number, toHz: number): number {
  let power = 0;
  for (let at = 0; at + FFT_SIZE <= signal.length; at += FFT_SIZE / 2) {
    const real = Float64Array.from(
      signal.subarray(at, at + FFT_SIZE),
      (value, i) => value * Math.sin((Math.PI * i) / FFT_SIZE) ** 2,
    );
    const imaginary = new Float64Array(FFT_SIZE);
    transform(real, imaginary);
    for (let bin = 0; bin < FFT_SIZE / 2; bin++) {
      const hz = (bin * 48_000) / FFT_SIZE;
      if (hz >= fromHz && hz < toHz) power += real[bin] ** 2 + imaginary[bin] ** 2;
    }
  }
  return 10 * Math.log10(power);
}

/** The third octaves from 300 Hz to 8 kHz, each with its lower and its upper end. */
const THIRD_OCTAVES = Array.from({ length: 15 }, (_, i) => [
  300 * 2 ** (i / 3),
  300 * 2 ** ((i + 1) / 3),
]);

/**
 * How far the tone of one signal is from that of another, in dB, however loud they are. It is the
 * mean of all bands: a single one can hold next to nothing in one of them.
 */
export function toneDifferenceDb(a: Float32Array, b: Float32Array): number {
  const differences = THIRD_OCTAVES.map(
    ([from, to]) => powerDb(a, from, to) - powerDb(b, from, to),
  );
  const mean = differences.reduce((sum, value) => sum + value, 0) / differences.length;
  const distances = differences.map((value) => Math.abs(value - mean));
  return distances.reduce((sum, value) => sum + value, 0) / distances.length;
}
