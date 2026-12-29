export const FFT_SIZE = 1_024;

const BITS = Math.log2(FFT_SIZE);
/** The turns by 0 to three quarters of a circle, in steps of one part in `FFT_SIZE`. */
const TURNS = (3 * FFT_SIZE) / 4;
const COSINES = Float64Array.from({ length: TURNS }, (_, i) =>
  Math.cos((2 * Math.PI * i) / FFT_SIZE),
);
const SINES = Float64Array.from({ length: TURNS }, (_, i) =>
  Math.sin((2 * Math.PI * i) / FFT_SIZE),
);
const REVERSED = Uint16Array.from({ length: FFT_SIZE }, (_, i) => reverseBits(i));

/**
 * Replaces a complex signal of `FFT_SIZE` values with its spectrum. Every round makes one spectrum out
 * of four that are a quarter as long, so the size has to be a power of 4.
 */
export function transform(real: Float64Array, imaginary: Float64Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const other = REVERSED[i];
    if (i < other) {
      swap(real, i, other);
      swap(imaginary, i, other);
    }
  }
  for (let quarter = 1; quarter < FFT_SIZE; quarter *= 4) {
    const stride = FFT_SIZE / 4 / quarter;
    for (let k = 0; k < quarter; k++) {
      const cosine1 = COSINES[k * stride];
      const sine1 = SINES[k * stride];
      const cosine2 = COSINES[2 * k * stride];
      const sine2 = SINES[2 * k * stride];
      const cosine3 = COSINES[3 * k * stride];
      const sine3 = SINES[3 * k * stride];
      for (let a = k; a < FFT_SIZE; a += 4 * quarter) {
        // In this order, the second quarter holds what has to be turned by twice the angle.
        const b = a + quarter;
        const c = b + quarter;
        const d = c + quarter;
        const bReal = real[b] * cosine2 + imaginary[b] * sine2;
        const bImaginary = imaginary[b] * cosine2 - real[b] * sine2;
        const cReal = real[c] * cosine1 + imaginary[c] * sine1;
        const cImaginary = imaginary[c] * cosine1 - real[c] * sine1;
        const dReal = real[d] * cosine3 + imaginary[d] * sine3;
        const dImaginary = imaginary[d] * cosine3 - real[d] * sine3;

        const evenSumReal = real[a] + bReal;
        const evenSumImaginary = imaginary[a] + bImaginary;
        const evenGapReal = real[a] - bReal;
        const evenGapImaginary = imaginary[a] - bImaginary;
        const oddSumReal = cReal + dReal;
        const oddSumImaginary = cImaginary + dImaginary;
        const oddGapReal = cReal - dReal;
        const oddGapImaginary = cImaginary - dImaginary;

        real[a] = evenSumReal + oddSumReal;
        imaginary[a] = evenSumImaginary + oddSumImaginary;
        real[b] = evenGapReal + oddGapImaginary;
        imaginary[b] = evenGapImaginary - oddGapReal;
        real[c] = evenSumReal - oddSumReal;
        imaginary[c] = evenSumImaginary - oddSumImaginary;
        real[d] = evenGapReal - oddGapImaginary;
        imaginary[d] = evenGapImaginary + oddGapReal;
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
