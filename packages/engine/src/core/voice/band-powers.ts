import { SAMPLE_RATE } from "../constants";
import { BANDS as BINS, RealSpectrum, SPECTRUM_FRAMES } from "./real-spectrum";

const HZ_PER_BIN = SAMPLE_RATE / SPECTRUM_FRAMES;
const BANDS_PER_OCTAVE = 3;

/** Which bins of a spectrum lie in a band, and how much of each. */
interface Band {
  readonly firstBin: number;
  readonly shares: Float64Array;
}

/** The middles of neighbouring third octaves, from the lowest to the highest. */
export function thirdOctaves(lowestHz: number, count: number): readonly number[] {
  return Array.from({ length: count }, (_, i) => lowestHz * 2 ** (i / BANDS_PER_OCTAVE));
}

/** Measures how strong short stretches of audio are in every band. */
export class BandPowers {
  /** The mean power of the stretch that was read last, as a full sine wave has 0.5. */
  readonly powers: Float64Array;
  private readonly bands: readonly Band[];
  private readonly window: Float64Array;
  private readonly scale: number;
  private readonly windowed = new Float64Array(SPECTRUM_FRAMES);
  private readonly spectrum = new RealSpectrum();

  /** `hz` are third octaves. A stretch has `frames` frames, at most `SPECTRUM_FRAMES`. */
  constructor(
    hz: readonly number[],
    private readonly frames: number,
  ) {
    this.powers = new Float64Array(hz.length);
    this.bands = hz.map(findBand);
    this.window = Float64Array.from(
      { length: frames },
      (_, i) => Math.sin((Math.PI * (i + 0.5)) / frames) ** 2,
    );
    const windowPower = this.window.reduce((sum, value) => sum + value ** 2, 0);
    this.scale = 2 / (SPECTRUM_FRAMES * windowPower);
  }

  read(samples: Float32Array): void {
    const { windowed, window, spectrum, powers } = this;
    for (let i = 0; i < this.frames; i++) windowed[i] = samples[i] * window[i];
    spectrum.analyse(windowed);
    const { real, imaginary } = spectrum;
    this.bands.forEach(({ firstBin, shares }, band) => {
      let power = 0;
      for (let i = 0; i < shares.length; i++) {
        const bin = firstBin + i;
        power += shares[i] * (real[bin] ** 2 + imaginary[bin] ** 2);
      }
      powers[band] = power * this.scale;
    });
  }
}

/** A bin that reaches over the edge of a band counts in part, so that no band is ever empty. */
function findBand(hz: number): Band {
  const reach = 2 ** (0.5 / BANDS_PER_OCTAVE);
  // A bin reaches half its width to either side.
  const from = hz / reach / HZ_PER_BIN + 0.5;
  const to = Math.min((hz * reach) / HZ_PER_BIN + 0.5, BINS);
  const firstBin = Math.floor(from);
  const shares = Float64Array.from({ length: Math.ceil(to) - firstBin }, (_, i) => {
    const bin = firstBin + i;
    return Math.min(to, bin + 1) - Math.max(from, bin);
  });
  return { firstBin, shares };
}
