import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { randomAt } from "../random";
import { MAX_PULSE_GAP_FRAMES, VOICE_HOP_FRAMES, type VoiceAnalysis } from "../voice/analysis";
import { StretchedReader } from "./stretched-reader";

/** The latest that a voice may come in after the first one. */
export const LATEST_VOICE_FRAMES = 1_200;

/**
 * How late the output is. Before a frame can go out, every copy that touches it must be in, and the
 * last of those can need sound from two and a half pulses further on.
 */
export const SHIFTER_LATENCY_FRAMES = 2_400;

/** A pulse never lands further than this from where it was. */
export const SHIFTER_TAIL_FRAMES = MAX_PULSE_GAP_FRAMES / 2;

/** Samples used to work out what lies between two samples. */
const TAPS = 8;

/**
 * After this many pulses in a row that are not sung, it no longer matters what was sung before. At
 * the slowest, a voice skips six of them before it is back in step with the take.
 */
const PAUSE_PULSES = 10;
/** Where in such a pause to begin. */
const IN_STEP_PULSES = 7;
/** Nobody sings for longer without a pause. Looking further back could hold up the sound. */
const LONGEST_NOTE_FRAMES = 30 * SAMPLE_RATE;

/** How far from its place a copy of what is not sung may be read. */
const SCATTER_FRAMES = 120;

/** The last few thousand frames of a take. Every voice that is made from the take reads them here. */
export class TakeWindow {
  /** A frame's place is its lowest bits. */
  readonly channels: readonly Float32Array[];
  readonly mask: number;
  /** The frame of the take that comes in next. */
  private next = 0;

  constructor(
    channels: number,
    readonly maxFrames: number,
  ) {
    const reach =
      SHIFTER_LATENCY_FRAMES + 2 * MAX_PULSE_GAP_FRAMES + LATEST_VOICE_FRAMES + maxFrames;
    const size = 2 ** Math.ceil(Math.log2(reach));
    this.mask = size - 1;
    this.channels = Array.from({ length: channels }, () => new Float32Array(size));
  }

  get position(): number {
    return this.next;
  }

  add(input: AudioBlock, frames: number): void {
    const { mask, next } = this;
    input.forEach((source, c) => {
      const channel = this.channels[c];
      for (let i = 0; i < frames; i++) channel[(next + i) & mask] = source[i];
    });
    this.next += frames;
  }

  /** The next frame to come in is `frame` of the take. */
  reset(frame: number): void {
    for (const channel of this.channels) channel.fill(0);
    this.next = frame;
  }
}

export interface SingerSettings {
  /** Semitones to move the voice at every hop. */
  readonly curve: Float32Array;
  /** Semitones to move the tone. Down is a bigger body, up a smaller one. */
  readonly formant: number;
  /** How much later than the take this voice sings, up to `LATEST_VOICE_FRAMES`. */
  readonly lateFrames: number;
  /** The level of breaths and consonants. */
  readonly unsungGain: number;
}

const AS_SUNG: SingerSettings = {
  curve: new Float32Array(0),
  formant: 0,
  lateFrames: 0,
  unsungGain: 1,
};

/**
 * Sings a take at another pitch, by copying each pulse of the voice to where the new pitch wants it.
 * The pulses themselves stay as they are, and with them the sound of the singer, unless the tone is
 * to be moved as well: then they are stretched. Whatever is not sung stays where it is, and comes out
 * exactly as it went in if its tone and level stay too.
 */
export class Singer {
  private readonly pulses: PulseLine;
  private readonly mask: number;
  /** What this voice has sung, laid out like the window of the take. */
  private readonly sung: readonly Float64Array[];
  private readonly taps = new Float64Array(TAPS);
  private readonly reader = new StretchedReader();
  private settings = AS_SUNG;
  /** How fast the copies are read. */
  private speed = 1;

  /** The pulse that is copied next, and where to. That can be between two frames. */
  private pulse = 0;
  private target = 0;
  /** The first frame that has not gone out yet. */
  private unheard = 0;

  constructor(
    private readonly take: TakeWindow,
    private readonly voice: VoiceAnalysis,
  ) {
    this.pulses = new PulseLine(voice.pulses);
    this.mask = take.mask;
    this.sung = take.channels.map(({ length }) => new Float64Array(length));
  }

  set(settings: SingerSettings): void {
    if (settings.formant !== this.settings.formant) {
      this.speed = 2 ** (settings.formant / 12);
      this.reader.setRatio(this.speed);
    }
    this.settings = settings;
  }

  /** The next frame that goes into the window is `frame` of the take. */
  reset(frame: number): void {
    for (const channel of this.sung) channel.fill(0);
    // Within a note, every copy goes where the one before it leaves off. So this goes through all
    // copies since the last pause, or the voice would sound different depending on where it starts.
    this.pulse = this.lastPauseBefore(frame);
    this.target = this.pulses.at(this.pulse);
    while (this.target < frame - MAX_PULSE_GAP_FRAMES) this.placeNextPulse(false);
  }

  /** Starts singing now, as if this voice had been singing along for a while. */
  joinIn(): void {
    const heardFrames = SHIFTER_LATENCY_FRAMES + this.settings.lateFrames;
    this.reset(this.take.position - heardFrames);
  }

  /** Has to be called every time after the same number of frames went into the window. */
  sing(output: AudioBlock, frames: number): void {
    const { mask } = this;
    const first = this.take.position - frames - SHIFTER_LATENCY_FRAMES;
    const needed = first + frames - this.settings.lateFrames + MAX_PULSE_GAP_FRAMES;
    this.unheard = first;
    while (this.target < needed) this.placeNextPulse();
    this.sung.forEach((channel, c) => {
      const target = output[c];
      for (let i = 0; i < frames; i++) {
        const at = (first + i) & mask;
        target[i] = channel[at];
        channel[at] = 0;
      }
    });
  }

  /** A pulse in the last pause that is long enough. Before the take, there is nothing but pause. */
  private lastPauseBefore(frame: number): number {
    let pulse = this.pulses.lastUpTo(frame);
    let unsung = 0;
    while (unsung < PAUSE_PULSES) {
      const at = this.pulses.at(pulse);
      if (at < frame - LONGEST_NOTE_FRAMES) break;
      unsung = this.pitchAt(at) === 0 ? unsung + 1 : 0;
      pulse--;
    }
    return pulse + IN_STEP_PULSES;
  }

  /** What was sung at a frame of the take, in Hz; 0 for nothing. */
  private pitchAt(frame: number): number {
    return this.voice.pitch[Math.round(frame / VOICE_HOP_FRAMES)] ?? 0;
  }

  private placeNextPulse(isHeard = true): void {
    const { pulses, speed } = this;
    while (pulses.at(this.pulse + 1) - this.target <= this.target - pulses.at(this.pulse)) {
      this.pulse++;
    }
    const source = pulses.at(this.pulse);
    const before = source - pulses.at(this.pulse - 1);
    const after = pulses.at(this.pulse + 1) - source;
    const pitch = this.pitchAt(source);
    if (pitch === 0) {
      this.placeUnsung(source, before, after, isHeard);
      return;
    }
    const shift = this.settings.curve[Math.round(source / VOICE_HOP_FRAMES)];
    const ratio = 2 ** (shift / 12);
    // More copies per second add up to more sound, and longer copies do as well.
    const gain = Math.sqrt(speed) / Math.sqrt(ratio);
    if (isHeard && speed === 1) this.copy(source, before, after, gain);
    else if (isHeard) this.copyStretched(source, before, after, gain, fadeIn);
    this.target += shift === 0 ? after : SAMPLE_RATE / (pitch * ratio);
  }

  /** Breaths and consonants belong exactly where they were. */
  private placeUnsung(source: number, before: number, after: number, isHeard: boolean): void {
    const { unsungGain } = this.settings;
    if (this.speed === 1) {
      this.target = source;
      if (isHeard) this.copy(source, before, after, unsungGain);
      this.target += after;
      return;
    }
    // Copies at even distances would hum if they had anything in common. So they are read from
    // scattered places, and fade in a way that suits sounds that have nothing in common.
    const distance = VOICE_HOP_FRAMES / this.speed;
    const index = Math.round(this.target / distance);
    this.target = index * distance;
    const from = this.target + SCATTER_FRAMES * randomAt(index);
    if (isHeard) {
      this.copyStretched(from, VOICE_HOP_FRAMES, VOICE_HOP_FRAMES, unsungGain, fadeInEvenly);
    }
    this.target += distance;
  }

  /** Adds the sound around a pulse, faded in from the pulse before it and out to the one after. */
  private copy(source: number, before: number, after: number, gain: number): void {
    const { mask, taps, target } = this;
    const { lateFrames } = this.settings;
    const move = Math.ceil(source - target);
    const fraction = move - (source - target);
    if (fraction > 0) placeBetween(taps, fraction);
    // What is too late to be heard would come back when the buffer goes round.
    const start = Math.max(Math.ceil(target - before), this.unheard - lateFrames);
    const last = Math.floor(target + after);
    for (let c = 0; c < this.sung.length; c++) {
      const from = this.take.channels[c];
      const to = this.sung[c];
      for (let frame = start; frame <= last; frame++) {
        let sample = 0;
        if (fraction === 0) {
          sample = from[(frame + move) & mask];
        } else {
          const first = frame + move - TAPS / 2;
          for (let tap = 0; tap < TAPS; tap++) sample += taps[tap] * from[(first + tap) & mask];
        }
        // The two fades of neighbouring pulses add up to exactly 1.
        const i = frame - target;
        const level = i <= 0 ? fadeIn(before + i, before) : 1 - fadeIn(i, after);
        to[(frame + lateFrames) & mask] += gain * level * sample;
      }
    }
  }

  /** The same, with the copy read faster or slower, which makes it shorter or longer. */
  private copyStretched(
    source: number,
    before: number,
    after: number,
    gain: number,
    fade: (i: number, length: number) => number,
  ): void {
    const { mask, reader, speed } = this;
    const target = this.target + this.settings.lateFrames;
    const fadesIn = Math.min(MAX_PULSE_GAP_FRAMES, before / speed);
    const fadesOut = Math.min(MAX_PULSE_GAP_FRAMES, after / speed);
    const start = Math.max(Math.ceil(target - fadesIn), this.unheard);
    const last = Math.floor(target + fadesOut);
    for (let frame = start; frame <= last; frame++) {
      const i = frame - target;
      const level = gain * (i <= 0 ? fade(fadesIn + i, fadesIn) : fade(fadesOut - i, fadesOut));
      const from = source + i * speed;
      for (let c = 0; c < this.sung.length; c++) {
        this.sung[c][frame & mask] += level * reader.read(this.take.channels[c], mask, from);
      }
    }
  }
}

/** The pulses of a take, carried on evenly before the first and after the last. */
class PulseLine {
  constructor(private readonly pulses: Float64Array) {}

  at(index: number): number {
    const { length } = this.pulses;
    if (index >= 0 && index < length) return this.pulses[index];
    if (length === 0) return index * VOICE_HOP_FRAMES;
    return index < 0
      ? this.pulses[0] + index * VOICE_HOP_FRAMES
      : this.pulses[length - 1] + (index - length + 1) * VOICE_HOP_FRAMES;
  }

  /** The last pulse that is not after `frame`. */
  lastUpTo(frame: number): number {
    const last = this.pulses.length - 1;
    const evenlyFrom = (index: number) =>
      index + Math.floor((frame - this.at(index)) / VOICE_HOP_FRAMES);
    if (last < 0 || frame < this.at(0)) return evenlyFrom(0);
    if (frame >= this.at(last)) return evenlyFrom(last);
    let low = 0;
    let high = last;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (this.at(middle) <= frame) low = middle;
      else high = middle;
    }
    return low;
  }
}

/** From 0 to 1 as `i` goes from 0 to `length`. */
function fadeIn(i: number, length: number): number {
  return 0.5 - 0.5 * Math.cos((Math.PI * i) / length);
}

/** The same for sounds that have nothing in common, where the squares of two fades add up to 1. */
function fadeInEvenly(i: number, length: number): number {
  return Math.sin((0.5 * Math.PI * i) / length);
}

/** Sets the weights of `TAPS` samples for reading `fraction` of a frame before the middle one. */
function placeBetween(taps: Float64Array, fraction: number): void {
  let sum = 0;
  for (let tap = 0; tap < TAPS; tap++) {
    const distance = tap - TAPS / 2 + fraction;
    const window = 0.5 + 0.5 * Math.cos((2 * Math.PI * distance) / TAPS);
    const sinc = distance === 0 ? 1 : Math.sin(Math.PI * distance) / (Math.PI * distance);
    taps[tap] = sinc * window;
    sum += taps[tap];
  }
  for (let tap = 0; tap < TAPS; tap++) taps[tap] /= sum;
}
