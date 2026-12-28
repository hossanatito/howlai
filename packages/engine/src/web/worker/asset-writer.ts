import { createBlock, type AudioBlock } from "../../core/audio";
import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "../../core/constants";
import { PeakBuilder } from "../../core/peaks";
import { createResampler, type Resampler } from "../../core/resampler";
import { EngineError, toEngineError } from "../errors";
import type { AudioAsset, TrackKind } from "../protocol";
import { writeFully, type AudioFile, type AudioStore } from "./audio-store";

/** Vocals are kept in mono and beats in stereo. */
const CHANNELS_BY_KIND = { vocal: 1, beat: 2 } as const satisfies Record<TrackKind, number>;

export const BYTES_PER_SAMPLE = Float32Array.BYTES_PER_ELEMENT;

/** About a third of a second: also the most that is lost when the device fills up. */
const FRAMES_PER_WRITE = 16_384;

/**
 * Stores new audio under `id`. `fill` writes it; if that fails, or nothing was written, the file is
 * removed again.
 */
export async function writeAsset(
  store: AudioStore,
  id: string,
  kind: TrackKind,
  fill: (writer: AssetWriter) => Promise<void>,
): Promise<AudioAsset> {
  const file = await store.create(id);
  const channels = CHANNELS_BY_KIND[kind];
  try {
    const writer = new AssetWriter(file, channels);
    await fill(writer);
    const { frames, peaks } = writer.finish();
    if (frames === 0) throw new EngineError("empty-file", "There is no audio in this file");
    file.close();
    return { id, channels, frames, peaks };
  } catch (reason) {
    file.close();
    await store.remove(id);
    throw toEngineError(reason);
  }
}

/**
 * Converts incoming audio to the engine's format and appends it to a file. Decoders deliver small
 * pieces and every write to disk is slow, so pieces are collected first.
 */
export class AssetWriter {
  private readonly peaks = new PeakBuilder();
  private readonly pending: AudioBlock;
  private readonly interleaved: Float32Array<ArrayBuffer>;
  private pendingFrames = 0;
  private storedFrames = 0;
  private resampler: Resampler | null = null;
  private sourceRate = 0;
  private outOfSpace = false;

  constructor(
    private readonly file: AudioFile,
    private readonly channels: 1 | 2,
  ) {
    this.pending = createBlock(channels, FRAMES_PER_WRITE);
    this.interleaved = new Float32Array(FRAMES_PER_WRITE * channels);
  }

  /** Whether the longest allowed length, or the end of the device's space, is reached. */
  get isFull(): boolean {
    return this.outOfSpace || this.framesWritten >= MAX_TAKE_FRAMES;
  }

  get framesWritten(): number {
    return this.storedFrames + this.pendingFrames;
  }

  /** Once this throws for lack of space, the writer is full and holds what did fit. */
  write(input: AudioBlock, frames: number, sampleRate: number): void {
    if (this.isFull) return;
    if (!this.resampler || sampleRate !== this.sourceRate) {
      this.endResampling();
      this.sourceRate = sampleRate;
      this.resampler = createResampler({
        fromRate: sampleRate,
        toRate: SAMPLE_RATE,
        channels: this.channels,
      });
    }
    this.append(this.resampler.process(toChannels(input, this.channels, frames), frames));
  }

  /** Makes sure what is written so far survives a crash. */
  flush(): void {
    this.store();
    this.file.flush();
  }

  /** Writes the end of the audio. `finish` does so too, but there running out of space is fatal. */
  end(): void {
    if (!this.isFull) this.endResampling();
    this.flush();
  }

  finish(): { frames: number; peaks: Float32Array } {
    this.end();
    return { frames: this.storedFrames, peaks: this.peaks.finish() };
  }

  private endResampling(): void {
    const rest = this.resampler?.flush();
    this.resampler = null;
    if (rest) this.append(rest);
  }

  private append(block: AudioBlock): void {
    const frames = Math.min(block[0].length, MAX_TAKE_FRAMES - this.framesWritten);
    for (let from = 0; from < frames;) {
      const count = Math.min(frames - from, FRAMES_PER_WRITE - this.pendingFrames);
      block.forEach((channel, index) => {
        this.pending[index].set(channel.subarray(from, from + count), this.pendingFrames);
      });
      this.pendingFrames += count;
      from += count;
      if (this.pendingFrames === FRAMES_PER_WRITE) this.store();
    }
  }

  private store(): void {
    const frames = this.pendingFrames;
    if (frames === 0) return;
    this.pendingFrames = 0;
    this.pending.forEach((channel, index) => {
      for (let i = 0; i < frames; i++) this.interleaved[i * this.channels + index] = channel[i];
    });
    try {
      const samples = this.interleaved.subarray(0, frames * this.channels);
      writeFully(this.file, samples, this.storedFrames * this.channels * BYTES_PER_SAMPLE);
    } catch (reason) {
      this.outOfSpace = true;
      throw toEngineError(reason);
    }
    this.peaks.add(this.pending, frames);
    this.storedFrames += frames;
  }
}

/** Mixes down to mono, or spreads to stereo. Surround audio keeps only its front pair. */
function toChannels(input: AudioBlock, channels: 1 | 2, frames: number): AudioBlock {
  const [left, right = left] = input;
  if (channels === 2) return [left, right];
  if (right === left) return [left];
  const [mono] = createBlock(1, frames);
  for (let i = 0; i < frames; i++) mono[i] = (left[i] + right[i]) / 2;
  return [mono];
}
