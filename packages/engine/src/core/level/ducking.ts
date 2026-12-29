import { FRAMES_PER_PEAK, SAMPLE_RATE } from "../constants";
import { toGain } from "../decibels";
import { quantile, trimSilence } from "./room";

/** A peak above this is a voice, once the take is at its standard loudness. */
const VOICE_PEAK = toGain(-24);
/** So is a softer one that stands out from the room by this much, as in a verse before a loud chorus. */
const ABOVE_ROOM = toGain(9);
/** But nothing is softer than this. */
const SOFTEST_VOICE_PEAK = toGain(-40);
/**
 * The room is what can be heard in the quietest half seconds of a take. Any half second has a beat in
 * it if the microphone picked one up from the headphones, which must not count as a voice.
 */
const PEAKS_PER_HALF_SECOND = Math.round(SAMPLE_RATE / 2 / FRAMES_PER_PEAK);
const ROOM_SHARE = 0.05;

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
    const softest = softestVoice(peaks, toGain(vocalDb));
    const curve = [0];
    let value = 0;
    let lastVoice = -Infinity;
    for (let peak = -PEAKS_BEFORE; peak < peaks.length || value > BACK; peak++) {
      if (peaks[peak + PEAKS_BEFORE] > softest) lastVoice = peak + PEAKS_BEFORE;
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

/** The peak above which a take has a voice in it, as it was recorded. `gain` brings it to its level. */
function softestVoice(peaks: Float32Array, gain: number): number {
  const take = trimSilence(peaks, 0);
  if (take.length < PEAKS_PER_HALF_SECOND) return VOICE_PEAK / gain;
  const halfSeconds = Float32Array.from(
    { length: take.length - PEAKS_PER_HALF_SECOND + 1 },
    (_, start) => Math.max(...take.subarray(start, start + PEAKS_PER_HALF_SECOND)),
  );
  const aboveRoom = quantile(halfSeconds, ROOM_SHARE) * ABOVE_ROOM;
  return Math.min(Math.max(aboveRoom, SOFTEST_VOICE_PEAK / gain), VOICE_PEAK / gain);
}
