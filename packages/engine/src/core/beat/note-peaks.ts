import { SAMPLE_RATE } from "../constants";
import { toNote } from "../pitch/melody";
import { createResampler, type Resampler } from "../resampler";
import { SPECTRUM_FRAMES } from "../voice/real-spectrum";
import { peakOffset } from "./peak-offset";
import { SlidingSpectrum } from "./sliding-spectrum";

/** Weaker peaks are nothing but rounding. */
const SILENT = 1e-5;
/** How strong a tone at full level comes out of the window. */
const FULL_LEVEL = SPECTRUM_FRAMES / 4;
/** Keeps the logarithm of nothing finite. */
const TINY = 1e-9;

/** A part of what can be heard, looked at slowly enough to tell its notes apart. */
export interface NoteRange {
  /** Samples a second. Low ones make the windows long. */
  readonly rate: number;
  /** Samples from one window to the next. */
  readonly hop: number;
  readonly lowestHz: number;
  readonly highestHz: number;
}

/** What stands out of the spectrum in one window. */
export interface Peak {
  readonly window: number;
  /** A MIDI note, with a fraction. */
  readonly note: number;
  readonly strength: number;
}

/** Collects all peaks in one range of the sound. */
export class PeakListener {
  readonly peaks: Peak[] = [];
  windows = 0;
  private readonly resampler: Resampler;
  private readonly spectra: SlidingSpectrum;

  constructor(private readonly range: NoteRange) {
    this.resampler = createResampler({ fromRate: SAMPLE_RATE, toRate: range.rate, channels: 1 });
    this.spectra = new SlidingSpectrum(range.hop, (strengths) => {
      this.collect(strengths);
    });
  }

  /** Takes the next stretch of mono sound. */
  add(sound: Float32Array): void {
    this.spectra.add(this.resampler.process([sound], sound.length)[0]);
  }

  finish(): void {
    this.spectra.add(this.resampler.flush()[0]);
    // Even a short sound gets one window.
    if (this.windows === 0) this.spectra.add(new Float32Array(SPECTRUM_FRAMES));
  }

  private collect(strengths: Float64Array): void {
    const { rate, lowestHz, highestHz } = this.range;
    const bandsPerHz = SPECTRUM_FRAMES / rate;
    const last = Math.ceil(highestHz * bandsPerHz);
    for (let k = Math.floor(lowestHz * bandsPerHz); k <= last; k++) {
      const isPeak =
        strengths[k] > SILENT * FULL_LEVEL &&
        strengths[k] > strengths[k - 1] &&
        strengths[k] >= strengths[k + 1];
      if (!isPeak) continue;
      const [left, middle, right] = [k - 1, k, k + 1].map((band) =>
        Math.log(strengths[band] / FULL_LEVEL + TINY),
      );
      const offset = peakOffset(left, middle, right);
      const hz = (k + offset) / bandsPerHz;
      if (hz < lowestHz || hz >= highestHz) continue;
      const strength = Math.exp(middle - ((left - right) * offset) / 4);
      this.peaks.push({ window: this.windows, note: toNote(hz), strength });
    }
    this.windows++;
  }
}
