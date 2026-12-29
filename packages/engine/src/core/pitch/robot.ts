import { createBlock, type AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { settle, SmoothedValue } from "../smoothing";
import { KEY_NAMES, toHz, toNote, type SongKey } from "./melody";

const OCTAVE = 12;
/** The A at 55 Hz. Below it a voice is more of a rattle than a note. */
const LOWEST_NOTE = 33;
/** The C at 131 Hz, for a take in which nothing is sung. */
const NOTE_OF_NOBODY = 48;

/** The lowest note there is, moved down by an octave, has this many frames per period. */
const LONGEST_PERIOD = SAMPLE_RATE / (toHz(LOWEST_NOTE) / 2);
/** How much of the sound goes round again after one period, at the strongest. */
const STRONGEST_FEEDBACK = 0.85;
const GLIDE_FRAMES = 1_920;

/**
 * The one note a robot holds, close to where the take is sung. `name` is a note, or "key" for the
 * root of the song's key; if that is not known, it is the note that is sung most.
 */
export function robotNote(pitch: Float32Array, name: string, key: SongKey | null): number {
  const sung = Float64Array.from(
    pitch.filter((hz) => hz > 0),
    toNote,
  ).sort();
  const middle = sung.length > 0 ? sung[sung.length >> 1] : NOTE_OF_NOBODY;
  const root = name === "key" ? (key?.root ?? mostSung(sung)) : KEY_NAMES.indexOf(name);
  const note = root + OCTAVE * Math.round((middle - root) / OCTAVE);
  const octavesTooLow = Math.ceil((LOWEST_NOTE - note) / OCTAVE);
  return note + OCTAVE * Math.max(0, octavesTooLow);
}

/** From 0, a C, to 11, a B, whatever the octave. */
function mostSung(notes: Float64Array): number {
  const counts = new Uint32Array(OCTAVE);
  for (const note of notes) counts[Math.round(note) % OCTAVE]++;
  return counts.indexOf(Math.max(...counts));
}

/** How much of the sound goes round again, for a buzz from 0 to 1. */
function feedbackOf(amount: number): number {
  return STRONGEST_FEEDBACK * amount;
}

/**
 * How much louder than the voice whatever has no note has to go into the buzz to come out as loud as
 * it was. The buzz keeps the level of its own note, and takes away from everything else.
 */
export function unsungGainFor(amount: number): number {
  const feedback = feedbackOf(amount);
  return Math.sqrt((1 + feedback) / (1 - feedback));
}

/** How long it takes until nothing is left of the lowest note, moved by `shift` semitones. */
export function buzzTailFrames(amount: number, shift: number): number {
  if (amount === 0) return 0;
  const rounds = Math.log(1e4) / -Math.log(feedbackOf(amount));
  return Math.ceil((rounds * SAMPLE_RATE) / toHz(LOWEST_NOTE + shift));
}

/** Gives everything that goes through it one note, by repeating it once per period of that note. */
export class Buzz {
  /** What came out last. */
  private readonly past: AudioBlock;
  private readonly mask: number;
  private readonly period = new SmoothedValue(LONGEST_PERIOD, GLIDE_FRAMES);
  private readonly feedback = new SmoothedValue(0, GLIDE_FRAMES);
  private next = 0;

  constructor(channels: number) {
    const size = 2 ** Math.ceil(Math.log2(LONGEST_PERIOD + 2));
    this.past = createBlock(channels, size);
    this.mask = size - 1;
  }

  /** `amount` goes from 0 to 1. */
  set(hz: number, amount: number): void {
    this.period.setTarget(SAMPLE_RATE / hz);
    if (this.isSilent) this.period.snap();
    this.feedback.setTarget(feedbackOf(amount));
  }

  process(audio: AudioBlock, frames: number): void {
    if (this.isSilent) {
      this.listen(audio, frames);
      return;
    }
    const { feedback, mask, past, period } = this;
    for (let i = 0; i < frames; i++) {
      const back = this.next - period.next();
      const before = Math.floor(back);
      const way = back - before;
      const share = feedback.next();
      for (let c = 0; c < past.length; c++) {
        const ring = past[c];
        const early = ring[before & mask];
        const again = early + (ring[(before + 1) & mask] - early) * way;
        // It is made softer on its way in. On its way out, less feedback would come with a bang.
        const value = settle((1 - share) * audio[c][i] + share * again);
        ring[this.next & mask] = value;
        audio[c][i] = value;
      }
      this.next++;
    }
  }

  reset(): void {
    this.period.snap();
    this.feedback.snap();
    for (const channel of this.past) channel.fill(0);
  }

  private get isSilent(): boolean {
    return this.feedback.settled && this.feedback.value === 0;
  }

  /** Only remembers what goes by, or the first repeat would set in with a click. */
  private listen(audio: AudioBlock, frames: number): void {
    const { mask, next } = this;
    this.past.forEach((ring, c) => {
      for (let i = 0; i < frames; i++) ring[(next + i) & mask] = audio[c][i];
    });
    this.next += frames;
  }
}
