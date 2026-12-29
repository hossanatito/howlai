import { toNote } from "../pitch/melody";
import { SPECTRUM_FRAMES } from "../voice/real-spectrum";
import { peakOffset } from "./peak-offset";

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
  readonly lowestHz: number;
  readonly highestHz: number;
}

/** Something that stands out of a spectrum. */
export interface Peak {
  /** A MIDI note, with a fraction. */
  readonly note: number;
  readonly strength: number;
}

/** All peaks in a spectrum, each at its place between the bands. */
export function findPeaks(strengths: Float64Array, { rate, lowestHz, highestHz }: NoteRange) {
  const bandsPerHz = SPECTRUM_FRAMES / rate;
  const last = Math.ceil(highestHz * bandsPerHz);
  const peaks: Peak[] = [];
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
    peaks.push({ note: toNote(hz), strength: Math.exp(middle - ((left - right) * offset) / 4) });
  }
  return peaks;
}
