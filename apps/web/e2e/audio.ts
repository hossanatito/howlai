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

/** The strength of one frequency compared with everything in the sound, from 0 to 1. */
export function purity(sound: Float32Array, frequency: number, sampleRate: number): number {
  let real = 0;
  let imaginary = 0;
  let energy = 0;
  sound.forEach((sample, frame) => {
    const angle = (2 * Math.PI * frequency * frame) / sampleRate;
    real += sample * Math.cos(angle);
    imaginary += sample * Math.sin(angle);
    energy += sample ** 2;
  });
  return Math.sqrt((2 * (real ** 2 + imaginary ** 2)) / (sound.length * energy));
}
