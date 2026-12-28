export const FFT_SIZE = 1_024;

const BITS = Math.log2(FFT_SIZE);
const COSINES = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) =>
  Math.cos((2 * Math.PI * i) / FFT_SIZE),
);
const SINES = Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) =>
  Math.sin((2 * Math.PI * i) / FFT_SIZE),
);
const REVERSED = Uint16Array.from({ length: FFT_SIZE }, (_, i) => reverseBits(i));

/** Replaces a complex signal of `FFT_SIZE` values with its spectrum. */
export function transform(real: Float64Array, imaginary: Float64Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const other = REVERSED[i];
    if (i < other) {
      swap(real, i, other);
      swap(imaginary, i, other);
    }
  }
  for (let half = 1; half < FFT_SIZE; half *= 2) {
    const stride = FFT_SIZE / 2 / half;
    for (let start = 0; start < FFT_SIZE; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const cosine = COSINES[k * stride];
        const sine = SINES[k * stride];
        const a = start + k;
        const b = a + half;
        const turnedReal = real[b] * cosine + imaginary[b] * sine;
        const turnedImaginary = imaginary[b] * cosine - real[b] * sine;
        real[b] = real[a] - turnedReal;
        imaginary[b] = imaginary[a] - turnedImaginary;
        real[a] += turnedReal;
        imaginary[a] += turnedImaginary;
      }
    }
  }
}

function reverseBits(value: number): number {
  let reversed = 0;
  for (let bit = 0; bit < BITS; bit++) reversed |= ((value >> bit) & 1) << (BITS - 1 - bit);
  return reversed;
}

function swap(values: Float64Array, a: number, b: number): void {
  const kept = values[a];
  values[a] = values[b];
  values[b] = kept;
}
