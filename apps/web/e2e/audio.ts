/** Audio helpers that share no code with the engine, so that they can catch its mistakes. */

const WAV_FORMAT_PCM = 1;

export interface Wav {
  readonly sampleRate: number;
  readonly bitDepth: number;
  /** One array per channel, from -1 to 1. */
  readonly channels: Float32Array[];
}

export function writeWav({ sampleRate, bitDepth, channels }: Wav): Buffer {
  const bytes = bitDepth / 8;
  const frameBytes = bytes * channels.length;
  const dataBytes = frameBytes * channels[0].length;
  const file = Buffer.alloc(44 + dataBytes);
  file.write("RIFF", 0, "latin1");
  file.writeUInt32LE(36 + dataBytes, 4);
  file.write("WAVEfmt ", 8, "latin1");
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(WAV_FORMAT_PCM, 20);
  file.writeUInt16LE(channels.length, 22);
  file.writeUInt32LE(sampleRate, 24);
  file.writeUInt32LE(sampleRate * frameBytes, 28);
  file.writeUInt16LE(frameBytes, 32);
  file.writeUInt16LE(bitDepth, 34);
  file.write("data", 36, "latin1");
  file.writeUInt32LE(dataBytes, 40);
  const scale = 2 ** (bitDepth - 1);
  channels.forEach((channel, index) => {
    channel.forEach((sample, frame) => {
      const value = Math.max(-scale, Math.min(scale - 1, Math.round(sample * scale)));
      file.writeIntLE(value, 44 + frame * frameBytes + index * bytes, bytes);
    });
  });
  return file;
}

export function readWav(file: Buffer): Wav {
  let format = { channelCount: 0, sampleRate: 0, bitDepth: 0 };
  for (let at = 12; at < file.length;) {
    const id = file.toString("latin1", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt ") {
      format = {
        channelCount: file.readUInt16LE(body + 2),
        sampleRate: file.readUInt32LE(body + 4),
        bitDepth: file.readUInt16LE(body + 14),
      };
    } else if (id === "data") {
      return { ...format, channels: readSamples(file, { from: body, size, ...format }) };
    }
    at = body + size + (size % 2);
  }
  throw new Error("This WAV has no audio");
}

function readSamples(
  file: Buffer,
  data: { from: number; size: number; channelCount: number; bitDepth: number },
): Float32Array[] {
  const bytes = data.bitDepth / 8;
  const frameBytes = bytes * data.channelCount;
  const scale = 2 ** (data.bitDepth - 1);
  return Array.from({ length: data.channelCount }, (_, channel) =>
    Float32Array.from(
      { length: data.size / frameBytes },
      (__, frame) =>
        file.readIntLE(data.from + frame * frameBytes + channel * bytes, bytes) / scale,
    ),
  );
}

/** The sound in the MP3 and M4A fixtures: two notes that swell twice a second. */
export function song(seconds: number, sampleRate: number): Float32Array {
  return Float32Array.from({ length: seconds * sampleRate }, (_, frame) => {
    const turn = (2 * Math.PI * frame) / sampleRate;
    const swell = 0.6 + 0.4 * Math.sin(2 * turn);
    return (0.4 * swell * (Math.sin(330 * turn) + 0.5 * Math.sin(1_237 * turn))) / 1.5;
  });
}

/** The frequency of a MIDI note. Fractions are out of tune. */
export function toHz(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}

interface Voice {
  /** How far its vibrato swings to each side. */
  readonly cents?: number;
  readonly hertz?: number;
  readonly overtones?: number;
  /** How fast the overtones get softer. The more, the duller. */
  readonly dullness?: number;
}

/** Notes of equal length, sung one after another on one breath each. */
export function sungNotes(
  notes: readonly number[],
  secondsPerNote: number,
  sampleRate: number,
  { cents = 0, hertz = 1, overtones = 12, dullness = 1.5 }: Voice = {},
): Float32Array {
  const noteFrames = Math.round(secondsPerNote * sampleRate);
  const fadeFrames = 0.02 * sampleRate;
  return Float32Array.from({ length: notes.length * noteFrames }, (_, at) => {
    const frame = at % noteFrames;
    const swing = (2 * Math.PI * hertz * frame) / sampleRate;
    // How many seconds the vibrato is ahead of a plain note.
    const ahead = ((Math.LN2 * cents) / 1_200) * ((1 - Math.cos(swing)) / (2 * Math.PI * hertz));
    const turn =
      2 * Math.PI * toHz(notes[Math.floor(at / noteFrames)]) * (frame / sampleRate + ahead);
    let sample = 0;
    for (let overtone = 1; overtone <= overtones; overtone++) {
      sample += Math.sin(overtone * turn + overtone) / overtone ** dullness;
    }
    return 0.25 * sample * Math.min(1, frame / fadeFrames, (noteFrames - frame) / fadeFrames);
  });
}

/** Air, with hardly anything below 600 Hz and above 3,500 Hz, as when somebody breathes in. */
export function breath(seconds: number, sampleRate: number): Float32Array {
  const frames = Math.round(seconds * sampleRate);
  const fadeFrames = 0.05 * sampleRate;
  const partials = Array.from({ length: 300 }, (_, i) => ({
    turn: (2 * Math.PI * (600 + 9.7 * i + 3 * Math.sin(i * 77))) / sampleRate,
    start: i * i,
  }));
  return Float32Array.from({ length: frames }, (_, frame) => {
    const sample = partials.reduce(
      (sum, { turn, start }) => sum + Math.sin(turn * frame + start),
      0,
    );
    return 0.0004 * sample * Math.min(1, frame / fadeFrames, (frames - frame) / fadeFrames);
  });
}

/** Sounds one after another. */
export function joined(...sounds: readonly Float32Array[]): Float32Array {
  const whole = new Float32Array(sounds.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const sound of sounds) {
    whole.set(sound, at);
    at += sound.length;
  }
  return whole;
}

/** How loud a stretch of a sound is, in dB. */
export function levelOf(sound: Float32Array, from = 0, to = sound.length): number {
  const power = sound.subarray(from, to).reduce((sum, sample) => sum + sample ** 2, 0);
  return 10 * Math.log10(power / (to - from));
}

/** The pitch around one moment, as a MIDI note with a fraction. */
export function noteAt(
  sound: Float32Array,
  seconds: number,
  sampleRate: number,
  windowSeconds = 0.08,
): number {
  const length = Math.round(windowSeconds * sampleRate);
  const start = Math.round(seconds * sampleRate) - length;
  const match = (lag: number) => {
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let i = start; i < start + length; i++) {
      ab += sound[i] * sound[i + lag];
      aa += sound[i] ** 2;
      bb += sound[i + lag] ** 2;
    }
    return ab / Math.sqrt(aa * bb);
  };
  const bestLag = (from: number, to: number) => {
    let best = Math.round(from);
    for (let lag = best; lag <= to; lag++) if (match(lag) > match(best)) best = lag;
    const [before, peak, after] = [match(best - 1), match(best), match(best + 1)];
    return best + (before - after) / (2 * (before - 2 * peak + after));
  };
  // A sound also repeats after two of its periods, so this takes the first good match.
  let lag = Math.floor(sampleRate / 1_000);
  while (lag < sampleRate / 80 && match(lag) < 0.9) lag++;
  let period = bestLag(lag, lag * 1.2);
  // Over several periods, the same error in frames counts for less.
  for (const periods of [2, 4, 8]) {
    period = bestLag(periods * period - 4, periods * period + 4) / periods;
  }
  return 69 + 12 * Math.log2(sampleRate / period / 440);
}

/** How many cents a held note swings to each side between two moments. */
export function swingOf(
  sound: Float32Array,
  [from, to]: readonly [number, number],
  sampleRate: number,
): number {
  const step = 0.01;
  const pitches = Array.from({ length: Math.round((to - from) / step) }, (_, index) =>
    // Short enough to follow a vibrato.
    noteAt(sound, from + index * step, sampleRate, 0.02),
  );
  return 50 * (Math.max(...pitches) - Math.min(...pitches));
}

/** How alike two sounds are, from 0 to 1, if `b` may start up to `slack` frames early or late. */
export function likeness(a: Float32Array, b: Float32Array, slack = 0): number {
  let best = 0;
  for (let lag = -slack; lag <= slack; lag++) best = Math.max(best, correlate(a, b, lag));
  return best;
}

function correlate(a: Float32Array, b: Float32Array, lag: number): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = Math.max(0, -lag); i < Math.min(a.length, b.length - lag); i++) {
    ab += a[i] * b[i + lag];
    aa += a[i] ** 2;
    bb += b[i + lag] ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

/** The amplitude of one frequency in a sound. */
export function strength(sound: Float32Array, frequency: number, sampleRate: number): number {
  let real = 0;
  let imaginary = 0;
  sound.forEach((sample, frame) => {
    const angle = (2 * Math.PI * frequency * frame) / sampleRate;
    real += sample * Math.cos(angle);
    imaginary += sample * Math.sin(angle);
  });
  return (2 * Math.hypot(real, imaginary)) / sound.length;
}

/** The strength of one frequency compared with everything in the sound, from 0 to 1. */
export function purity(sound: Float32Array, frequency: number, sampleRate: number): number {
  const power = sound.reduce((sum, sample) => sum + sample ** 2, 0) / sound.length;
  return strength(sound, frequency, sampleRate) / Math.sqrt(2 * power);
}

interface BeatOptions {
  /** The root of the key as a MIDI note between 33 and 44, where a bass is. */
  readonly root: number;
  readonly scale: "major" | "minor";
  readonly tempo: number;
  /** How far from concert pitch it is. */
  readonly cents?: number;
}

/** The chords of a verse, a bar each, as steps above the root. */
const CHORDS = {
  minor: [
    [0, 3, 7],
    [5, 8, 12],
    [7, 10, 14],
    [0, 3, 7],
  ],
  major: [
    [0, 4, 7],
    [5, 9, 12],
    [7, 11, 14],
    [0, 4, 7],
  ],
};

/** A plain beat: a drum on every beat, a click in between, a bass, and one chord per bar. */
export function beat(
  seconds: number,
  { root, scale, tempo, cents = 0 }: BeatOptions,
  sampleRate: number,
): Float32Array {
  const beatFrames = (60 / tempo) * sampleRate;
  const tones = (frame: number, notes: readonly number[]) =>
    notes.reduce((sum, note) => {
      const turn = (2 * Math.PI * toHz(note + cents / 100) * frame) / sampleRate;
      return sum + Math.sin(turn) + 0.4 * Math.sin(2 * turn);
    }, 0);
  return Float32Array.from({ length: Math.round(seconds * sampleRate) }, (_, frame) => {
    const beats = frame / beatFrames;
    const chord = CHORDS[scale][Math.floor(beats / 4) % 4];
    const sinceBeat = ((beats % 1) * beatFrames) / sampleRate;
    const sinceHalf = (((beats + 0.5) % 1) * beatFrames) / sampleRate;
    const drum = Math.exp(-14 * sinceBeat) * Math.sin(2 * Math.PI * 55 * sinceBeat);
    const click = Math.exp(-120 * sinceHalf) * Math.sin(2 * Math.PI * 6_000 * sinceHalf);
    // Fades in and out, so that a change of chords does not click.
    const swell = Math.min(1, 20 * (beats % 4), 20 * (4 - (beats % 4)));
    const bass = tones(frame, [root + chord[0]]);
    const pad = tones(
      frame,
      chord.map((step) => root + 24 + step),
    );
    return 0.4 * drum + 0.1 * click + swell * (0.12 * bass + 0.04 * pad);
  });
}
