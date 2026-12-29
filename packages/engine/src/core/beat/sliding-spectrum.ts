import { BANDS, RealSpectrum, SPECTRUM_FRAMES, SPECTRUM_WINDOW } from "../voice/real-spectrum";

/** Fades both ends of a window out completely, so that a steady tone stays narrow. */
const HANN = SPECTRUM_WINDOW.map((value) => value * value);

/** The strength of every band in one window of sound. The array is used again for the next one. */
type Look = (strengths: Float64Array) => void;

/** Looks at sound that comes in bit by bit, through windows that start `hop` samples apart. */
export class SlidingSpectrum {
  private readonly spectrum = new RealSpectrum();
  private readonly window = new Float32Array(SPECTRUM_FRAMES);
  private readonly faded = new Float64Array(SPECTRUM_FRAMES);
  private readonly strengths = new Float64Array(BANDS);

  /** `filled` is how much of the first window is silence from before the sound. */
  constructor(
    private readonly hop: number,
    private readonly look: Look,
    private filled = 0,
  ) {}

  add(samples: Float32Array): void {
    const { window, hop } = this;
    for (let from = 0; from < samples.length;) {
      const next = samples.subarray(from, from + SPECTRUM_FRAMES - this.filled);
      window.set(next, this.filled);
      this.filled += next.length;
      from += next.length;
      if (this.filled === SPECTRUM_FRAMES) {
        this.analyse();
        window.copyWithin(0, hop);
        this.filled -= hop;
      }
    }
  }

  private analyse(): void {
    const { spectrum, window, faded, strengths } = this;
    for (let i = 0; i < SPECTRUM_FRAMES; i++) faded[i] = window[i] * HANN[i];
    spectrum.analyse(faded);
    const { real, imaginary } = spectrum;
    for (let band = 0; band < BANDS; band++) {
      // Much faster than Math.hypot, and there are millions of these in a song.
      strengths[band] = Math.sqrt(real[band] * real[band] + imaginary[band] * imaginary[band]);
    }
    this.look(strengths);
  }
}
