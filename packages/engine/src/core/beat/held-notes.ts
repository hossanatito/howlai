import { SAMPLE_RATE } from "../constants";
import { createResampler, type Resampler } from "../resampler";
import { HeldPeaks, type HeldRange } from "./held-peaks";

const NOTES = 12;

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

/** How exactly a pitch has to be on a note. */
const PRECISION_CENTS = 20;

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
  private readonly middle = new HeldPeaks(MIDDLE);
  private readonly bass = new HeldPeaks(BASS);
  private readonly toMiddle = slowDown(SAMPLE_RATE, MIDDLE.rate);
  /** Goes on from there, which is much less work than from the start. */
  private readonly toBass = slowDown(MIDDLE.rate, BASS.rate);

  /** Takes the next stretch of mono sound. */
  add(sound: Float32Array): void {
    this.hear(this.toMiddle.process([sound], sound.length)[0]);
  }

  /** Takes a break now and then. */
  *finish(): Generator<undefined, HeldNotes, void> {
    this.hear(this.toMiddle.flush()[0]);
    this.bass.add(this.toBass.flush()[0]);
    const { octave, share } = yield* this.middle.finish();
    const bass = yield* this.bass.finish();
    const tuning = tuningOf(octave);
    return {
      middle: sharesOf(octave, tuning.offset),
      bass: sharesOf(bass.octave, tuning.offset),
      tuningCents: tuning.offset,
      tuningSureness: tuning.sureness,
      heldShare: share,
    };
  }

  private hear(sound: Float32Array): void {
    this.middle.add(sound);
    this.bass.add(this.toBass.process([sound], sound.length)[0]);
  }
}

function slowDown(fromRate: number, toRate: number): Resampler {
  return createResampler({ fromRate, toRate, channels: 1 });
}

/**
 * How far off the notes are, in cents. Each is an arrow that turns once from one semitone to the next.
 * If they agree, they add up to a long one.
 */
function tuningOf(octave: Float64Array): { offset: number; sureness: number } {
  let [x, y] = [0, 0];
  octave.forEach((strength, cents) => {
    x += strength * Math.cos((2 * Math.PI * cents) / 100);
    y += strength * Math.sin((2 * Math.PI * cents) / 100);
  });
  return {
    offset: (100 * Math.atan2(y, x)) / (2 * Math.PI),
    sureness: shareOf(Math.hypot(x, y), sumOf(octave)),
  };
}

function sharesOf(octave: Float64Array, offset: number): Float64Array {
  const sums = new Float64Array(NOTES);
  octave.forEach((strength, cents) => {
    const nearest = Math.round((cents - offset) / 100);
    const miss = cents - offset - 100 * nearest;
    sums[(nearest + NOTES) % NOTES] += strength * Math.exp(-((miss / PRECISION_CENTS) ** 2));
  });
  const total = sumOf(sums);
  return sums.map((value) => shareOf(value, total));
}

function sumOf(values: Float64Array): number {
  return values.reduce((sum, value) => sum + value, 0);
}

function shareOf(part: number, whole: number): number {
  return whole > 0 ? part / whole : 0;
}
