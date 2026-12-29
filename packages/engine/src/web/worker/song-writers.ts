import { canEncodeAudio, Quality } from "mediabunny";
import type { AudioBlock } from "../../core/audio";
import { SAMPLE_RATE } from "../../core/constants";
import { createWavHeader, encodePcm24, PCM24_BYTES, WAV_HEADER_BYTES } from "../../core/wav";
import type { ExportFormat } from "../protocol";
import { writeFully, type AudioFile } from "./audio-store";
import { BITS_PER_SECOND, createCompressedWriter } from "./compressed-writer";
import { createMp3Writer } from "./mp3-writer";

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
  signal?: AbortSignal,
): Promise<SongWriter> {
  if (format === "wav") return createWavWriter(file, shape);
  if (format === "mp3") return createMp3Writer(file, signal);
  return createCompressedWriter(format, (data, position) => {
    writeFully(file, data, position);
  });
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
