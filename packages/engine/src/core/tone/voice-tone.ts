import type { FrameSource } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { quantile } from "../level/room";
import { VOICE_HOP_FRAMES, type VoiceAnalysis } from "../voice/analysis";
import { BandPowers, thirdOctaves } from "../voice/band-powers";
import { SPECTRUM_FRAMES } from "../voice/real-spectrum";

/** From 100 Hz to 10 kHz. */
export const TONE_HZ = thirdOctaves(100, 21);
/** How far up a band reaches from its middle. */
const BAND_REACH = 2 ** (1 / 6);

/** How the notes of a voice sound on average, as plain data. */
export interface VoiceTone {
  /** The mean power of every band in dB, over the time in which the note reaches down to it. */
  readonly db: readonly number[];
  /** The share of the singing in which it does, from 0 to 1. */
  readonly evidence: readonly number[];
}

/** Notes that fade away say little about a voice. */
const NOTE_RANGE_DB = 25;
const MIN_SUNG_HOPS = (0.5 * SAMPLE_RATE) / VOICE_HOP_FRAMES;

/** Of a long take, this many stretches are enough. */
const STRETCHES = 8;
const STRETCH_HOPS = (4 * SAMPLE_RATE) / VOICE_HOP_FRAMES;

const STEP_HOPS = 2;
const STEP_FRAMES = STEP_HOPS * VOICE_HOP_FRAMES;
const SPECTRA_PER_YIELD = 10;
/** A band without any power at all. */
const NOTHING = 1e-12;

/**
 * Measures the tone of the notes in a take. The source can also be the take with its effects: it is
 * read from front to back, a few seconds at a time. Yields progress from 0 to 1, and returns null if
 * there is hardly any singing.
 */
export function* measureTone(
  source: FrameSource,
  study: Pick<VoiceAnalysis, "pitch" | "level">,
): Generator<number, VoiceTone | null, void> {
  const notes = findNotes(study);
  if (countNotes(notes) < MIN_SUNG_HOPS) return null;

  const mean = new ToneMean();
  const spectra = new Spectra(source);
  const stretches = chooseStretches(notes);
  for (const [i, { from, to }] of stretches.entries()) {
    spectra.start(from);
    const steps = Math.floor(((to - from) * VOICE_HOP_FRAMES - SPECTRUM_FRAMES) / STEP_FRAMES) + 1;
    for (let step = 0; step < steps; step++) {
      if (step > 0) spectra.advance();
      const hz = notes[from + step * STEP_HOPS + MIDDLE_HOP];
      if (hz > 0) mean.add(spectra.read(), hz);
      if (step % SPECTRA_PER_YIELD === 0) yield (i + step / steps) / stretches.length;
    }
  }
  return mean.finish();
}

/** The hop in the middle of a spectrum, counted from its start. */
const MIDDLE_HOP = Math.floor(SPECTRUM_FRAMES / 2 / VOICE_HOP_FRAMES);

/** The pitch of a take where a note is loud enough to tell something, and 0 elsewhere. */
function findNotes({ pitch, level }: Pick<VoiceAnalysis, "pitch" | "level">): Float32Array {
  const softest = level.length > 0 ? quantile(level, 0.95) - NOTE_RANGE_DB : 0;
  return pitch.map((hz, hop) => (level[hop] > softest ? hz : 0));
}

function countNotes(notes: Float32Array): number {
  return notes.reduce((count, hz) => (hz > 0 ? count + 1 : count), 0);
}

/** The part with the most singing in each eighth of a long take, and all of a short one. */
function chooseStretches(notes: Float32Array): readonly { from: number; to: number }[] {
  const hops = notes.length;
  if (hops <= STRETCHES * STRETCH_HOPS) return [{ from: 0, to: hops }];
  return Array.from({ length: STRETCHES }, (_, i) => {
    const start = Math.floor((i * hops) / STRETCHES);
    const end = Math.floor(((i + 1) * hops) / STRETCHES);
    let sung = countNotes(notes.subarray(start, start + STRETCH_HOPS));
    let best = { from: start, sung };
    for (let from = start + 1; from + STRETCH_HOPS <= end; from++) {
      if (notes[from - 1] > 0) sung--;
      if (notes[from + STRETCH_HOPS - 1] > 0) sung++;
      if (sung > best.sung) best = { from, sung };
    }
    return { from: best.from, to: best.from + STRETCH_HOPS };
  });
}

/** Adds up the power of every band while a note reaches down to it. */
class ToneMean {
  private readonly sums = new Float64Array(TONE_HZ.length);
  private readonly counts = new Float64Array(TONE_HZ.length);
  private spectra = 0;

  add(powers: Float64Array, noteHz: number): void {
    this.spectra++;
    TONE_HZ.forEach((hz, band) => {
      if (hz * BAND_REACH < noteHz) return;
      this.sums[band] += powers[band];
      this.counts[band]++;
    });
  }

  finish(): VoiceTone | null {
    if (this.spectra === 0) return null;
    return {
      db: Array.from(this.sums, (sum, band) =>
        toDb(sum / Math.max(1, this.counts[band]) + NOTHING),
      ),
      evidence: Array.from(this.counts, (count) => count / this.spectra),
    };
  }
}

/** The powers of all bands at one place after the other, as a mean of all channels. */
class Spectra {
  private readonly bands = new BandPowers(TONE_HZ, SPECTRUM_FRAMES);
  private readonly powers = new Float64Array(TONE_HZ.length);
  private readonly window: Float32Array[];
  private readonly newest: Float32Array[];
  private position = 0;

  constructor(private readonly source: FrameSource) {
    this.window = Array.from({ length: source.channels }, () => new Float32Array(SPECTRUM_FRAMES));
    this.newest = this.window.map((channel) => channel.subarray(-STEP_FRAMES));
  }

  start(hop: number): void {
    this.position = hop * VOICE_HOP_FRAMES;
    this.readNext(this.window, SPECTRUM_FRAMES);
  }

  advance(): void {
    for (const channel of this.window) channel.copyWithin(0, STEP_FRAMES);
    this.readNext(this.newest, STEP_FRAMES);
  }

  /** Only valid until the next call. */
  read(): Float64Array {
    this.powers.fill(0);
    for (const channel of this.window) {
      this.bands.read(channel);
      this.bands.powers.forEach((power, band) => {
        this.powers[band] += power / this.window.length;
      });
    }
    return this.powers;
  }

  private readNext(output: Float32Array[], frames: number): void {
    this.source.read(this.position, output, frames);
    this.position += frames;
  }
}

function toDb(power: number): number {
  return 10 * Math.log10(power);
}
