export const FFT_SIZE = 1_024;

/** Replaces a complex signal with its spectrum. */
export type Transform = (real: Float64Array, imaginary: Float64Array) => void;

/**
 * Prepares to transform signals of `size` values. Every round makes one spectrum out of four that are
 * a quarter as long, so the size has to be a power of 4.
 */
export function createTransform(size: number): Transform {
  // The turns by 0 to three quarters of a circle, in steps of one part in `size`.
  const turns = Array.from({ length: (3 * size) / 4 }, (_, i) => (2 * Math.PI * i) / size);
  const cosines = Float64Array.from(turns, Math.cos);
  const sines = Float64Array.from(turns, Math.sin);
  const bits = Math.log2(size);
  const reversed = Uint32Array.from({ length: size }, (_, i) => reverseBits(i, bits));

  return (real, imaginary) => {
    for (let i = 0; i < size; i++) {
      const other = reversed[i];
      if (i < other) {
        swap(real, i, other);
        swap(imaginary, i, other);
      }
    }
    for (let quarter = 1; quarter < size; quarter *= 4) {
      const stride = size / 4 / quarter;
      for (let k = 0; k < quarter; k++) {
        const cosine1 = cosines[k * stride];
        const sine1 = sines[k * stride];
        const cosine2 = cosines[2 * k * stride];
        const sine2 = sines[2 * k * stride];
        const cosine3 = cosines[3 * k * stride];
        const sine3 = sines[3 * k * stride];
        for (let a = k; a < size; a += 4 * quarter) {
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
  };
}

/** For signals of `FFT_SIZE` values. */
export const transform = createTransform(FFT_SIZE);

function reverseBits(value: number, bits: number): number {
  let reversed = 0;
  for (let bit = 0; bit < bits; bit++) reversed |= ((value >> bit) & 1) << (bits - 1 - bit);
  return reversed;
}

function swap(values: Float64Array, a: number, b: number): void {
  const kept = values[a];
  values[a] = values[b];
  values[b] = kept;
}
