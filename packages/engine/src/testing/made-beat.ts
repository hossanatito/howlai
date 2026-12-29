import { createBlock } from "../core/audio";
import { SAMPLE_RATE } from "../core/constants";
import type { SongKey } from "../core/pitch/melody";
import { noise } from "./signals";

export const BEAT_STYLES = ["afrobeats", "amapiano", "trap", "worship", "pop"] as const;
export type BeatStyle = (typeof BEAT_STYLES)[number];

export interface MadeBeatOptions {
  readonly key: SongKey;
  readonly tempo: number;
  /** How far from concert pitch it is. */
  readonly cents?: number;
  /** Leaves out everything that has a note. */
  readonly drumsOnly?: boolean;
}

/** A sound over time: `t` in seconds, `way` from 0 at its start to 1 at its end, `angle` of its tone. */
type Instrument = (t: number, way: number, angle: number) => number;
/** `hiss` is noise, and `crisp` is noise that has only its highest part left. */
type Drum = (t: number, hiss: number, crisp: number) => number;

/** What a pattern can play. Steps are sixteenths, and notes are semitones above a low root. */
interface Bar {
  readonly number: number;
  /** Root, third, fifth and octave. */
  readonly chord: readonly [number, number, number, number];
  readonly hit: (drum: Drum, seconds: number, steps: readonly number[], level: number) => void;
  readonly play: (
    instrument: Instrument,
    step: number,
    note: number,
    seconds: number,
    level: number,
  ) => void;
  /** How long the bar is. */
  readonly seconds: number;
}

const turn = 2 * Math.PI;
const eighths = [0, 2, 4, 6, 8, 10, 12, 14];
const sixteenths = Array.from({ length: 16 }, (_, step) => step);

const kick: Drum = (t) =>
  Math.exp(-t * 10) * Math.sin(turn * (48 * t + 4.6 * (1 - Math.exp(-t * 32))));
const snare: Drum = (t, hiss) => Math.exp(-t * 22) * (hiss + Math.sin(turn * 190 * t));
const rim: Drum = (t) =>
  Math.exp(-t * 90) * (Math.sin(turn * 820 * t) + 0.6 * Math.sin(turn * 1_730 * t));
const hat: Drum = (t, _, crisp) => Math.exp(-t * 60) * crisp;

const pluck: Instrument = (t, _, angle) =>
  Math.min(1, t * 400) * Math.exp(-t * 6) * (Math.sin(angle) + 0.35 * Math.sin(2 * angle));
const keys: Instrument = (t, way, angle) =>
  Math.min(1, t * 200) *
  Math.exp(-t * 2.2) *
  (1 - way) *
  (Math.sin(angle) + 0.5 * Math.sin(2 * angle) + 0.2 * Math.sin(3 * angle));
const pad: Instrument = (_, way, angle) =>
  Math.min(1, way * 6, (1 - way) * 6) * (Math.sin(angle) + 0.3 * Math.sin(2 * angle));
const sub: Instrument = (t, way, angle) =>
  Math.min(1, t * 200) * Math.sqrt(1 - way) * Math.tanh(1.8 * Math.sin(angle));
const logDrum: Instrument = (t, _, angle) =>
  Math.min(1, t * 300) *
  Math.exp(-t * 4.5) *
  Math.tanh(3 * Math.sin(angle + 5 * Math.exp(-t * 38)));

const PATTERNS: Record<BeatStyle, (bar: Bar) => void> = {
  afrobeats: ({ hit, play, chord, number }) => {
    hit(kick, 0.32, [0, 7, 10], 0.8);
    hit(rim, 0.05, [3, 6, 12], 0.4);
    hit(snare, 0.2, [4, 12], 0.18);
    hit(hat, 0.09, sixteenths, 0.1);
    for (const step of [0, 3, 10]) play(sub, step, 0, 0.3, 0.42);
    for (const step of [7, 14]) play(sub, step, 7, 0.3, 0.42);
    [0, 2, 5, 8, 11, 13].forEach((step, i) => {
      play(pluck, step, 36 + chord[(i * 3 + number) % 4], 0.4, 0.1);
    });
  },
  amapiano: ({ hit, play, chord }) => {
    hit(kick, 0.32, [0, 4, 8, 12], 0.55);
    hit(hat, 0.09, sixteenths, 0.12);
    hit(snare, 0.2, [4, 12], 0.14);
    for (const step of [3, 6, 11]) play(logDrum, step, 0, 0.5, 0.75);
    play(logDrum, 8, 7, 0.5, 0.75);
    for (const step of [0, 6, 10]) {
      for (const note of chord.slice(0, 3)) play(keys, step, 24 + note, 0.9, 0.07);
    }
  },
  trap: ({ hit, play, chord, number }) => {
    hit(kick, 0.32, [0, 10], 0.9);
    hit(snare, 0.3, [8], 0.6);
    hit(hat, 0.09, eighths, 0.2);
    play(sub, 0, 0, 1, 0.7);
    play(sub, 10, number % 2 === 0 ? 0 : 7, 0.6, 0.7);
    const [root, third, fifth] = chord;
    [root, third, fifth, third, root].forEach((note, i) => {
      play(keys, [0, 3, 6, 8, 11][i], 36 + note, 0.9, 0.07);
    });
  },
  worship: ({ hit, play, chord, seconds }) => {
    hit(kick, 0.32, [0, 8], 0.35);
    for (const note of chord) play(pad, 0, 24 + note, seconds, 0.075);
    play(pad, 0, 0, seconds, 0.22);
    const [root, third, fifth, octave] = chord;
    [root, fifth, octave, fifth, third + 12, fifth, octave, fifth].forEach((note, i) => {
      play(keys, 2 * i, 36 + note, 1.1, 0.07);
    });
  },
  pop: ({ hit, play, chord }) => {
    hit(kick, 0.32, [0, 6, 8], 0.8);
    hit(snare, 0.2, [4, 12], 0.4);
    hit(hat, 0.09, eighths, 0.15);
    for (const step of [0, 6, 8, 14]) play(sub, step, 0, 0.35, 0.45);
    for (const step of [0, 6]) for (const note of chord) play(keys, step, 24 + note, 1.2, 0.08);
  },
};

/** A small beat whose key, tempo and pitch are known exactly. Its first beat is at frame 0. */
export function madeBeat(
  style: BeatStyle,
  seconds: number,
  { key, tempo, cents = 0, drumsOnly = false }: MadeBeatOptions,
): Float32Array[] {
  const sound = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  const hiss = noise(SAMPLE_RATE, 1, 7);
  const stepFrames = (15 / tempo) * SAMPLE_RATE;
  const third = key.scale === "major" ? 4 : 3;
  // Between F♯1 and F2, where a bass is.
  const root = 24 + key.root + (key.root < 6 ? 12 : 0);

  /** The same hits and notes come again and again, so each is only made once. */
  const made = new Map<unknown, Map<string, Float32Array>>();
  const soundOf = (
    source: Drum | Instrument,
    length: number,
    note: number,
    valueAt: (t: number, i: number) => number,
  ) => {
    const sounds = made.get(source) ?? new Map<string, Float32Array>();
    made.set(source, sounds);
    const name = `${length} ${note}`;
    const frames = Math.round(length * SAMPLE_RATE);
    const ready =
      sounds.get(name) ??
      Float32Array.from({ length: frames }, (_, i) => valueAt(i / SAMPLE_RATE, i));
    sounds.set(name, ready);
    return ready;
  };
  const add = (start: number, added: Float32Array, level: number) => {
    const first = Math.round(start);
    const count = Math.min(added.length, sound.length - first);
    for (let i = 0; i < count; i++) sound[first + i] += level * added[i];
  };

  for (let number = 0; number * 16 * stepFrames < sound.length; number++) {
    const barStart = number * 16 * stepFrames;
    PATTERNS[style]({
      number,
      seconds: (16 * stepFrames) / SAMPLE_RATE,
      chord: [0, third, 7, 12],
      hit: (drum, length, steps, level) => {
        const hit = soundOf(drum, length, 0, (t, i) =>
          drum(t, hiss[i], (hiss[i] - (hiss[i - 1] ?? 0)) / 2),
        );
        for (const step of steps) add(barStart + step * stepFrames, hit, level);
      },
      play: (instrument, step, note, length, level) => {
        if (drumsOnly) return;
        const hz = 440 * 2 ** ((root + note - 69 + cents / 100) / 12);
        const tone = soundOf(instrument, length, note, (t) =>
          instrument(t, t / length, turn * hz * t),
        );
        add(barStart + step * stepFrames, tone, level);
      },
    });
  }
  const [left, right] = createBlock(2, sound.length);
  sound.forEach((value, i) => {
    left[i] = right[i] = 0.9 * Math.tanh(1.3 * value);
  });
  return [left, right];
}
