import { SAMPLE_RATE } from "../constants";
import { BANDS, SPECTRUM_FRAMES } from "../voice/real-spectrum";
import { SlidingSpectrum } from "./sliding-spectrum";

/** How many times a second the sound is looked at. */
export const ONSET_RATE = 100;
const HOP_FRAMES = SAMPLE_RATE / ONSET_RATE;

/** Where one range ends and the next begins: from kick drums up to hats. */
const EDGES = [20, 150, 400, 1_000, 3_000, 7_000, 16_000].map((hz) =>
  Math.round((hz * SPECTRUM_FRAMES) / SAMPLE_RATE),
);
export const ONSET_BANDS = EDGES.length - 1;

/** Notes when sound gets stronger, which is what a beat is made of. */
export class OnsetListener {
  private readonly onsets: number[] = [];
  private before = new Float64Array(BANDS);
  private now = new Float64Array(BANDS);
  private framesIn = 0;
  /** Each window has its moment in the middle, so the first one starts with silence. */
  private readonly spectra = new SlidingSpectrum(
    HOP_FRAMES,
    (strengths) => {
      this.compare(strengths);
    },
    SPECTRUM_FRAMES / 2,
  );

  /** Takes the next stretch of mono sound. */
  add(sound: Float32Array): void {
    this.framesIn += sound.length;
    this.spectra.add(sound);
  }

  /** How much stronger each of the `ONSET_BANDS` ranges got, for each hundredth of a second. */
  finish(): Float32Array {
    this.spectra.add(new Float32Array(SPECTRUM_FRAMES / 2));
    const moments = Math.floor(this.framesIn / HOP_FRAMES);
    return Float32Array.from(this.onsets.slice(0, moments * ONSET_BANDS));
  }

  private compare(strengths: Float64Array): void {
    const isFirst = this.onsets.length === 0;
    const { before, now } = this;
    // The ear hears ratios, down to where it hears nothing.
    for (let k = EDGES[0]; k < EDGES[ONSET_BANDS]; k++) now[k] = Math.log1p(3.125 * strengths[k]);
    for (let range = 0; range < ONSET_BANDS; range++) {
      let rise = 0;
      for (let k = EDGES[range]; k < EDGES[range + 1]; k++) rise += Math.max(0, now[k] - before[k]);
      this.onsets.push(isFirst ? 0 : rise / (EDGES[range + 1] - EDGES[range]));
    }
    this.before = now;
    this.now = before;
  }
}
