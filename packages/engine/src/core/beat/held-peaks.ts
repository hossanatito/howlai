import { toNote } from "../pitch/melody";
import { SPECTRUM_FRAMES } from "../voice/real-spectrum";
import { findPeaks, type NoteRange, type Peak } from "./note-peaks";
import { SlidingSpectrum } from "./sliding-spectrum";

/** A peak may move by 20 cents and is still the same note. */
const STEPS_PER_NOTE = 10;
const REACH_STEPS = 2;
/** A window that is much quieter than the loud ones is measured against this share of them. */
const QUIET = 0.03;
const LOUD = 0.9;

export const CENTS_PER_OCTAVE = 1_200;
const WINDOWS_PER_STEP = 256;

export interface HeldRange extends NoteRange {
  /** Samples from one window to the next. */
  readonly hop: number;
  /** For how many windows a note has to last. */
  readonly span: number;
  /** Notes that are weaker than this against the loudest one at the time do not count. */
  readonly floor: number;
}

export interface Held {
  /** How much there is of every pitch, for each cent from C up. All octaves are one. */
  readonly octave: Float64Array;
  /** How much of the sound holds its pitch, from 0 to 1. */
  readonly share: number;
}

interface Window {
  readonly peaks: readonly Peak[];
  /** How strong each pitch is, a little to both sides of it as well. */
  readonly strengths: Float64Array;
}

/**
 * Finds what holds its pitch. A peak is only as strong as it is all the time in the `span` windows
 * before it, or in those after it. A drum is there for one window and gone in the next.
 */
export class HeldPeaks {
  private readonly spectra: SlidingSpectrum;
  private readonly lowest: number;
  private readonly places: number;
  /** The one that is looked at next, with its neighbours on both sides. */
  private readonly around: Window[];
  /** The loud peaks of each window, and the loudest of them. */
  private readonly held: { readonly peaks: readonly Peak[]; readonly loudest: number }[] = [];
  private windows = 0;
  private allStrength = 0;
  private heldStrength = 0;

  constructor(private readonly range: HeldRange) {
    this.lowest = toNote(range.lowestHz);
    this.places = this.placeOf(toNote(range.highestHz)) + REACH_STEPS + 1;
    this.around = Array.from({ length: range.span }, () => this.windowOf([]));
    this.spectra = new SlidingSpectrum(range.hop, (strengths) => {
      this.windows++;
      this.push(findPeaks(strengths, range));
    });
  }

  /** Takes the next stretch of sound, at the rate of the range. */
  add(sound: Float32Array): void {
    this.spectra.add(sound);
  }

  /**
   * Adds up what can be heard next to the loudest note at the time, measured against that note.
   * Takes a break now and then.
   */
  *finish(): Generator<undefined, Held, void> {
    // Even a short sound gets one window.
    if (this.windows === 0) this.spectra.add(new Float32Array(SPECTRUM_FRAMES));
    for (let i = 0; i < this.range.span; i++) this.push([]);

    const sorted = Float64Array.from(this.held, ({ loudest }) => loudest).sort();
    const quiet = QUIET * sorted[Math.floor(LOUD * (sorted.length - 1))];
    const octave = new Float64Array(CENTS_PER_OCTAVE);
    for (const [i, { peaks, loudest }] of this.held.entries()) {
      if (i % WINDOWS_PER_STEP === 0) yield;
      const reference = Math.max(loudest, quiet);
      for (const { note, strength } of peaks) {
        if (strength <= this.range.floor * reference) continue;
        octave[Math.round(100 * note) % CENTS_PER_OCTAVE] += strength / reference;
      }
    }
    return { octave, share: this.heldStrength / Math.max(this.allStrength, Number.EPSILON) };
  }

  private push(peaks: readonly Peak[]): void {
    const { around } = this;
    const { span, floor } = this.range;
    around.push(this.windowOf(peaks));
    if (around.length <= 2 * span) return;
    const held = around[span].peaks.map(({ note, strength }) => {
      const place = this.placeOf(note);
      const lasting = Math.max(this.weakest(place, 0), this.weakest(place, span + 1));
      return { note, strength: Math.min(strength, lasting) };
    });
    around.shift();
    for (const { strength } of held) this.heldStrength += strength;
    const loudest = held.reduce((most, { strength }) => Math.max(most, strength), 0);
    // Most are far too quiet to count in the end, and a song has hundreds of thousands.
    this.held.push({ peaks: held.filter(({ strength }) => strength > floor * loudest), loudest });
  }

  /** How strong a pitch is in the weakest of `span` neighbours. */
  private weakest(place: number, first: number): number {
    let weakest = Infinity;
    for (let i = first; i < first + this.range.span; i++) {
      weakest = Math.min(weakest, this.around[i].strengths[place]);
    }
    return weakest;
  }

  private windowOf(peaks: readonly Peak[]): Window {
    const strengths = new Float64Array(this.places);
    for (const { note, strength } of peaks) {
      this.allStrength += strength;
      const place = this.placeOf(note);
      for (let i = place - REACH_STEPS; i <= place + REACH_STEPS; i++) {
        strengths[i] = Math.max(strengths[i], strength);
      }
    }
    return { peaks, strengths };
  }

  private placeOf(note: number): number {
    return Math.round((note - this.lowest) * STEPS_PER_NOTE) + REACH_STEPS;
  }
}
