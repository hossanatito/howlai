import { FRAMES_PER_PEAK } from "../constants";
import { toGain } from "../decibels";

/** A peak above this is a voice, once the take is at its standard loudness. */
const VOICE_PEAK = toGain(-24);

/** The beat goes down this many peaks before a voice, and stays down for this many after it. */
const PEAKS_BEFORE = 3;
const PEAKS_AFTER = 10;

/** How much of the way the curve goes with every peak. */
const GOING_DOWN = 0.45;
const COMING_BACK = 0.08;
/** Less than this is not audible any more. */
const BACK = 0.001;

/**
 * Where a beat should make room for a voice. It is worked out up front from the waveform of the take,
 * so the beat can go down before a word begins, and is the same wherever playback starts.
 */
export class DuckCurve {
  /** One value per peak, starting before the take. The first and the last are 0. */
  private readonly curve: Float32Array;

  /** `vocalDb` is how much louder the take is played than it was recorded. */
  constructor(peaks: Float32Array, vocalDb: number) {
    const threshold = VOICE_PEAK / toGain(vocalDb);
    const curve = [0];
    let value = 0;
    let lastVoice = -Infinity;
    for (let peak = -PEAKS_BEFORE; peak < peaks.length || value > BACK; peak++) {
      if (peaks[peak + PEAKS_BEFORE] > threshold) lastVoice = peak + PEAKS_BEFORE;
      const isDown = peak - lastVoice <= PEAKS_AFTER;
      value += isDown ? (1 - value) * GOING_DOWN : -value * COMING_BACK;
      curve.push(value > BACK ? value : 0);
    }
    this.curve = Float32Array.from([...curve, 0]);
  }

  /** From 0, where the beat is left alone, to 1. Any frame will do, also outside of the take. */
  at(takeFrame: number): number {
    const position = takeFrame / FRAMES_PER_PEAK + PEAKS_BEFORE + 1;
    const index = Math.floor(position);
    if (index < 0 || index >= this.curve.length - 1) return 0;
    const from = this.curve[index];
    return from + (this.curve[index + 1] - from) * (position - index);
  }
}
