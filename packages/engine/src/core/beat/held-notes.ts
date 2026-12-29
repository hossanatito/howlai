import { PeakListener, type NoteRange, type Peak } from "./note-peaks";

const NOTES = 12;

interface HeldRange extends NoteRange {
  /** For how many windows a note has to last. */
  readonly span: number;
  /** Notes that are weaker than this against the loudest one at the time do not count. */
  readonly floor: number;
}

const MIDDLE: HeldRange = {
  rate: 6_000,
  hop: 1_024,
  lowestHz: 200,
  highestHz: 2_200,
  span: 3,
  floor: 0.03,
};
const BASS: HeldRange = {
  rate: 2_000,
  hop: 512,
  lowestHz: 32,
  highestHz: 280,
  span: 1,
  floor: 0.2,
};

/** A peak may move by 20 cents and is still the same note. */
const STEPS_PER_NOTE = 10;
const REACH_STEPS = 2;
/** A window that is much quieter than the loud ones is measured against this share of them. */
const QUIET = 0.03;
const LOUD = 0.9;
/** How exactly a peak has to be on a note, in semitones. */
const PRECISION = 0.2;

export interface HeldNotes {
  /** The share of each of the twelve notes, C first. They add up to 1, or are 0 without any. */
  readonly middle: Float64Array;
  readonly bass: Float64Array;
  /** How far the notes are from concert pitch, from −50 to 50. */
  readonly tuningCents: number;
  /** How much they agree on that, from 0 to 1. */
  readonly tuningSureness: number;
  /** How much of the sound in the middle holds its pitch, from 0 to 1. */
  readonly heldShare: number;
}

/** Finds out how much there is of each note. Drums hardly count, as they hold no pitch. */
export class NoteListener {
  private readonly middle = new PeakListener(MIDDLE);
  private readonly bass = new PeakListener(BASS);

  /** Takes the next stretch of mono sound. */
  add(sound: Float32Array): void {
    this.middle.add(sound);
    this.bass.add(sound);
  }

  finish(): HeldNotes {
    this.middle.finish();
    this.bass.finish();
    const middle = heldPeaks(this.middle, MIDDLE);
    const middleNotes = clearNotes(middle, MIDDLE.floor);
    const bassNotes = clearNotes(heldPeaks(this.bass, BASS), BASS.floor);
    const tuning = tuningOf(middleNotes);
    return {
      middle: sharesOf(middleNotes, tuning.offset),
      bass: sharesOf(bassNotes, tuning.offset),
      tuningCents: 100 * tuning.offset,
      tuningSureness: tuning.sureness,
      heldShare: shareOf(strengthOf(middle), strengthOf(this.middle.peaks)),
    };
  }
}

/**
 * The same peaks, each only as strong as it is all the time in the `span` windows before it, or in
 * those after it. A drum is there for one window and gone in the next.
 */
function heldPeaks({ peaks, windows }: PeakListener, { span }: HeldRange): Peak[] {
  if (peaks.length === 0) return [];
  const lowest = peaks.reduce((low, { note }) => Math.min(low, note), Infinity);
  const highest = peaks.reduce((high, { note }) => Math.max(high, note), -Infinity);
  const placeOf = (note: number) => Math.round((note - lowest) * STEPS_PER_NOTE) + REACH_STEPS;
  const places = placeOf(highest) + REACH_STEPS + 1;

  /** How strong each pitch is in each window, a little to both sides of it as well. */
  const strengths = new Float64Array(windows * places);
  for (const { window, note, strength } of peaks) {
    const at = window * places + placeOf(note);
    for (let i = at - REACH_STEPS; i <= at + REACH_STEPS; i++) {
      strengths[i] = Math.max(strengths[i], strength);
    }
  }
  const weakestOf = (window: number, place: number, direction: 1 | -1) => {
    let weakest = Infinity;
    for (let i = 1; i <= span; i++) {
      weakest = Math.min(weakest, strengths[(window + direction * i) * places + place] ?? 0);
    }
    return weakest;
  };
  return peaks.map((peak) => {
    const place = placeOf(peak.note);
    const lasting = Math.max(weakestOf(peak.window, place, -1), weakestOf(peak.window, place, 1));
    return { ...peak, strength: Math.min(peak.strength, lasting) };
  });
}

/** What can be heard next to the loudest note at the time, measured against that note. */
function clearNotes(peaks: readonly Peak[], floor: number): Peak[] {
  const windows = peaks.reduce((last, { window }) => Math.max(last, window + 1), 0);
  const loudest = new Float64Array(windows);
  for (const { window, strength } of peaks) loudest[window] = Math.max(loudest[window], strength);
  const quiet = QUIET * (loudest.toSorted()[Math.floor(LOUD * (windows - 1))] ?? 0);
  return peaks.flatMap((peak) => {
    const strength = shareOf(peak.strength, Math.max(loudest[peak.window], quiet));
    return strength > floor ? [{ ...peak, strength }] : [];
  });
}

/**
 * How far off the notes are, in semitones. Each is an arrow that turns once from one semitone to the
 * next. If they agree, they add up to a long one.
 */
function tuningOf(peaks: readonly Peak[]): { offset: number; sureness: number } {
  let [x, y] = [0, 0];
  for (const { note, strength } of peaks) {
    x += strength * Math.cos(2 * Math.PI * note);
    y += strength * Math.sin(2 * Math.PI * note);
  }
  return {
    offset: Math.atan2(y, x) / (2 * Math.PI),
    sureness: shareOf(Math.hypot(x, y), strengthOf(peaks)),
  };
}

function sharesOf(peaks: readonly Peak[], offset: number): Float64Array {
  const sums = new Float64Array(NOTES);
  for (const { note, strength } of peaks) {
    const nearest = Math.round(note - offset);
    sums[nearest % NOTES] += strength * Math.exp(-(((note - offset - nearest) / PRECISION) ** 2));
  }
  const total = sums.reduce((sum, value) => sum + value, 0);
  return sums.map((value) => shareOf(value, total));
}

function strengthOf(peaks: readonly Peak[]): number {
  return peaks.reduce((sum, { strength }) => sum + strength, 0);
}

function shareOf(part: number, whole: number): number {
  return whole > 0 ? part / whole : 0;
}
