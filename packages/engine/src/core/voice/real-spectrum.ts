import { FFT_SIZE, transform } from "./fft";

export const SPECTRUM_FRAMES = 2 * FFT_SIZE;
/** From 0 Hz up to half the sample rate, both included. */
export const BANDS = FFT_SIZE + 1;

const COSINES = Float64Array.from({ length: BANDS }, (_, k) =>
  Math.cos((2 * Math.PI * k) / SPECTRUM_FRAMES),
);
const SINES = Float64Array.from({ length: BANDS }, (_, k) =>
  Math.sin((2 * Math.PI * k) / SPECTRUM_FRAMES),
);

/**
 * The spectrum of `SPECTRUM_FRAMES` samples, and the way back. Samples have no imaginary part, so
 * they fit into a transform of half their number: the even ones as its real part, the odd ones as its
 * imaginary part. Afterwards the two are told apart again.
 */
export class RealSpectrum {
  readonly real = new Float64Array(BANDS);
  readonly imaginary = new Float64Array(BANDS);
  private readonly packedReal = new Float64Array(FFT_SIZE);
  private readonly packedImaginary = new Float64Array(FFT_SIZE);

  analyse(samples: Float64Array): void {
    const { real, imaginary, packedReal, packedImaginary } = this;
    for (let i = 0; i < FFT_SIZE; i++) {
      packedReal[i] = samples[2 * i];
      packedImaginary[i] = samples[2 * i + 1];
    }
    transform(packedReal, packedImaginary);
    for (let k = 0; k < BANDS; k++) {
      const a = k % FFT_SIZE;
      const b = (FFT_SIZE - k) % FFT_SIZE;
      const evenReal = (packedReal[a] + packedReal[b]) / 2;
      const evenImaginary = (packedImaginary[a] - packedImaginary[b]) / 2;
      const oddReal = (packedImaginary[a] + packedImaginary[b]) / 2;
      const oddImaginary = (packedReal[b] - packedReal[a]) / 2;
      real[k] = evenReal + oddReal * COSINES[k] + oddImaginary * SINES[k];
      imaginary[k] = evenImaginary + oddImaginary * COSINES[k] - oddReal * SINES[k];
    }
  }

  synthesise(samples: Float64Array): void {
    const { real, imaginary, packedReal, packedImaginary } = this;
    for (let k = 0; k < FFT_SIZE; k++) {
      const mirrored = FFT_SIZE - k;
      const evenReal = (real[k] + real[mirrored]) / 2;
      const evenImaginary = (imaginary[k] - imaginary[mirrored]) / 2;
      const turnedReal = (real[k] - real[mirrored]) / 2;
      const turnedImaginary = (imaginary[k] + imaginary[mirrored]) / 2;
      const oddReal = turnedReal * COSINES[k] - turnedImaginary * SINES[k];
      const oddImaginary = turnedReal * SINES[k] + turnedImaginary * COSINES[k];
      // A transform of the mirror image is the way back.
      packedReal[k] = evenReal - oddImaginary;
      packedImaginary[k] = -(evenImaginary + oddReal);
    }
    transform(packedReal, packedImaginary);
    for (let i = 0; i < FFT_SIZE; i++) {
      samples[2 * i] = packedReal[i] / FFT_SIZE;
      samples[2 * i + 1] = -packedImaginary[i] / FFT_SIZE;
    }
  }
}

/** Fades frames in before they are analysed. Used on the way out as well, neighbours add up evenly. */
export const SPECTRUM_WINDOW = Float64Array.from({ length: SPECTRUM_FRAMES }, (_, i) =>
  Math.sin((Math.PI * (i + 0.5)) / SPECTRUM_FRAMES),
);
