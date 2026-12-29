import {
  AudioSample,
  AudioSampleSource,
  canEncodeAudio,
  Mp3OutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
} from "mediabunny";
import type { AudioBlock } from "../../core/audio";
import { SAMPLE_RATE } from "../../core/constants";
import { createWavHeader, encodePcm24, PCM24_BYTES, WAV_HEADER_BYTES } from "../../core/wav";
import { EngineError } from "../errors";
import type { ExportFormat } from "../protocol";
import { writeFully, type AudioFile } from "./audio-store";

export interface SongShape {
  readonly channels: number;
  readonly frames: number;
}

/** Puts a song into a file block by block, so memory use does not grow with its length. */
export interface SongWriter {
  add(block: AudioBlock, frames: number): Promise<void>;
  /** Writes what is still missing. The file is complete afterwards. */
  finish(): Promise<void>;
  /** Stops writing. What is in the file is of no use then. */
  cancel(): Promise<void>;
}

const BITS_PER_SECOND = { mp3: 320_000, m4a: 256_000 } as const;
/** For all that is not audio, and for encoders that go over their rate for a while. */
const SPARE_SHARE = 1.1;
const SPARE_BYTES = 16 * 1_024;

/** How much space the file takes at most. */
export function bytesFor(format: ExportFormat, { channels, frames }: SongShape): number {
  if (format === "wav") return WAV_HEADER_BYTES + frames * channels * PCM24_BYTES + 1;
  const audioBytes = ((frames / SAMPLE_RATE) * BITS_PER_SECOND[format]) / 8;
  return Math.ceil(audioBytes * SPARE_SHARE) + SPARE_BYTES;
}

/** What this browser can make. M4A takes an encoder that not every browser has. */
export async function exportFormats(): Promise<readonly ExportFormat[]> {
  const canMakeM4a = await Promise.all(
    [1, 2].map((numberOfChannels) =>
      canEncodeAudio("aac", {
        numberOfChannels,
        sampleRate: SAMPLE_RATE,
        quality: new Quality({ bitrate: BITS_PER_SECOND.m4a }),
      }),
    ),
  );
  return canMakeM4a.every(Boolean) ? ["mp3", "m4a", "wav"] : ["mp3", "wav"];
}

export async function createSongWriter(
  format: ExportFormat,
  file: AudioFile,
  shape: SongShape,
): Promise<SongWriter> {
  if (format === "wav") return createWavWriter(file, shape);
  if (format === "mp3") await loadMp3Encoder();
  return createCompressedWriter(format, file);
}

function createWavWriter(file: AudioFile, { channels, frames }: SongShape): SongWriter {
  let position = 0;
  const append = (bytes: Uint8Array<ArrayBuffer>) => {
    writeFully(file, bytes, position);
    position += bytes.length;
  };
  let bytes = new Uint8Array();
  append(createWavHeader({ sampleRate: SAMPLE_RATE, channels, frames }));

  return {
    add: (block, blockFrames) => {
      const size = blockFrames * channels * PCM24_BYTES;
      if (bytes.length < size) bytes = new Uint8Array(size);
      encodePcm24(block, blockFrames, bytes);
      append(bytes.subarray(0, size));
      return Promise.resolve();
    },
    finish: () => {
      const audioBytes = position - WAV_HEADER_BYTES;
      append(new Uint8Array(audioBytes % 2));
      return Promise.resolve();
    },
    cancel: () => Promise.resolve(),
  };
}

async function createCompressedWriter(format: "mp3" | "m4a", file: AudioFile): Promise<SongWriter> {
  const output = new Output({
    // Without `fastStart`, the whole song would be kept in memory up to the end.
    format: format === "mp3" ? new Mp3OutputFormat() : new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(
      new WritableStream({
        write: ({ data, position }) => {
          writeFully(file, data, position);
        },
      }),
    ),
  });
  const source = new AudioSampleSource({
    codec: format === "mp3" ? "mp3" : "aac",
    quality: new Quality({ bitrate: BITS_PER_SECOND[format] }),
  });
  output.addAudioTrack(source);
  await output.start();
  let writtenFrames = 0;

  return {
    add: async (block, frames) => {
      const data = new Float32Array(frames * block.length);
      block.forEach((channel, index) => {
        data.set(channel.subarray(0, frames), index * frames);
      });
      const sample = new AudioSample({
        format: "f32-planar",
        sampleRate: SAMPLE_RATE,
        numberOfChannels: block.length,
        timestamp: writtenFrames / SAMPLE_RATE,
        data,
      });
      writtenFrames += frames;
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
    },
    finish: () => output.finalize(),
    cancel: () => output.cancel(),
  };
}

let mp3Encoder: Promise<void> | null = null;

/** Fetches the encoder with the first MP3, as many people never make one. */
async function loadMp3Encoder(): Promise<void> {
  mp3Encoder ??= import("@mediabunny/mp3-encoder").then(({ registerMp3Encoder }) => {
    registerMp3Encoder();
  });
  try {
    await mp3Encoder;
  } catch (reason) {
    mp3Encoder = null;
    throw new EngineError("encoder-missing", String(reason));
  }
}
