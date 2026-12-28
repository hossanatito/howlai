import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { MAX_PULSE_GAP_FRAMES, VOICE_HOP_FRAMES, type VoiceAnalysis } from "../voice/analysis";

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
 * Changes the pitch of a voice by copying each of its pulses to where the new pitch wants it. The
 * pulses themselves stay as they are, and with them the sound of the singer. Whatever is not sung
 * comes out exactly as it went in.
 */
export class PulseShifter {
  private readonly pulses: PulseLine;
  /** Both hold the last few thousand frames of the take; a frame's place is its lowest bits. */
  private readonly input: readonly Float32Array[];
  private readonly output: readonly Float64Array[];
  private readonly mask: number;
  private readonly taps = new Float64Array(TAPS);

  /** Semitones to move the voice at every hop. */
  private curve: Float32Array = new Float32Array(0);
  /** The frame of the take that comes in next. */
  private position = 0;
  /** The pulse that is copied next, and where to. That can be between two frames. */
  private pulse = 0;
  private target = 0;

  constructor(
    channels: number,
    private readonly voice: VoiceAnalysis,
    maxFrames: number,
  ) {
    this.pulses = new PulseLine(voice.pulses);
    const reach = SHIFTER_LATENCY_FRAMES + 2 * MAX_PULSE_GAP_FRAMES + maxFrames;
    const size = 2 ** Math.ceil(Math.log2(reach));
    this.mask = size - 1;
    this.input = Array.from({ length: channels }, () => new Float32Array(size));
    this.output = Array.from({ length: channels }, () => new Float64Array(size));
  }

  setCurve(curve: Float32Array): void {
    this.curve = curve;
  }

  /** The next input frame is `frame` of the take. */
  reset(frame: number): void {
    for (const channel of [...this.input, ...this.output]) channel.fill(0);
    this.position = frame;
    this.pulse = this.pulses.lastUpTo(frame);
    this.target = this.pulses.at(this.pulse);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    const { mask, position } = this;
    input.forEach((source, c) => {
      const channel = this.input[c];
      for (let i = 0; i < frames; i++) channel[(position + i) & mask] = source[i];
    });
    this.position += frames;

    const finished = position - SHIFTER_LATENCY_FRAMES;
    while (this.target - MAX_PULSE_GAP_FRAMES < finished + frames) this.placeNextPulse();
    output.forEach((target, c) => {
      const channel = this.output[c];
      for (let i = 0; i < frames; i++) {
        const at = (finished + i) & mask;
        target[i] = channel[at];
        channel[at] = 0;
      }
    });
  }

  private placeNextPulse(): void {
    const { pulses } = this;
    while (pulses.at(this.pulse + 1) - this.target <= this.target - pulses.at(this.pulse)) {
      this.pulse++;
    }
    const source = pulses.at(this.pulse);
    const gap = pulses.at(this.pulse + 1) - source;
    const hop = Math.round(source / VOICE_HOP_FRAMES);
    const pitch = this.voice.pitch[hop] ?? 0;
    const shift = pitch > 0 ? this.curve[hop] : 0;
    // Breaths and consonants belong exactly where they were.
    if (pitch === 0) this.target = source;
    const ratio = 2 ** (shift / 12);
    // More copies per second add up to more sound.
    this.copyPulse(source, source - pulses.at(this.pulse - 1), gap, 1 / Math.sqrt(ratio));
    this.target += shift === 0 ? gap : SAMPLE_RATE / (pitch * ratio);
  }

  /** Adds the sound around a pulse, faded in from the pulse before it and out to the one after. */
  private copyPulse(source: number, before: number, after: number, gain: number): void {
    const { mask, taps } = this;
    const target = Math.floor(this.target);
    const fraction = this.target - target;
    if (fraction > 0) placeBetween(taps, fraction);
    for (let c = 0; c < this.input.length; c++) {
      const from = this.input[c];
      const to = this.output[c];
      for (let i = 1 - before; i < after; i++) {
        let sample = 0;
        if (fraction === 0) {
          sample = from[(source + i) & mask];
        } else {
          const first = source + i - TAPS / 2;
          for (let tap = 0; tap < TAPS; tap++) sample += taps[tap] * from[(first + tap) & mask];
        }
        // The two fades of neighbouring pulses add up to exactly 1.
        const level = i <= 0 ? fadeIn(before + i, before) : 1 - fadeIn(i, after);
        to[(target + i) & mask] += gain * level * sample;
      }
    }
  }
}

/** The pulses of a take, carried on evenly before the first and after the last. */
class PulseLine {
  constructor(private readonly pulses: Int32Array) {}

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

/** Sets the weights of `TAPS` samples for reading `fraction` of a frame before the middle one. */
function placeBetween(taps: Float64Array, fraction: number): void {
  let sum = 0;
  for (let tap = 0; tap < TAPS; tap++) {
    const distance = tap - TAPS / 2 + fraction;
    const window = 0.5 + 0.5 * Math.cos((2 * Math.PI * distance) / TAPS);
    taps[tap] = (Math.sin(Math.PI * distance) / (Math.PI * distance)) * window;
    sum += taps[tap];
  }
  for (let tap = 0; tap < TAPS; tap++) taps[tap] /= sum;
}
