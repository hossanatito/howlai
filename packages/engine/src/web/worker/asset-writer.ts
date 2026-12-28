import { createBlock, type AudioBlock } from "../../core/audio";
import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "../../core/constants";
import { PeakBuilder } from "../../core/peaks";
import { createResampler, type Resampler } from "../../core/resampler";
import { EngineError, toEngineError } from "../errors";
import type { AudioAsset, TrackKind } from "../protocol";
import type { AudioFile, AudioStore } from "./audio-store";

/** Vocals are kept in mono and beats in stereo. */
const CHANNELS_BY_KIND = { vocal: 1, beat: 2 } as const satisfies Record<TrackKind, number>;

export const BYTES_PER_SAMPLE = Float32Array.BYTES_PER_ELEMENT;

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

/** Converts incoming audio to the engine's format and appends it to a file. */
export class AssetWriter {
  private readonly peaks = new PeakBuilder();
  private resampler: Resampler | null = null;
  private sourceRate = 0;
  private frames = 0;
  private outOfSpace = false;

  constructor(
    private readonly file: AudioFile,
    private readonly channels: 1 | 2,
  ) {}

  /** Whether the longest allowed length, or the end of the device's space, is reached. */
  get isFull(): boolean {
    return this.outOfSpace || this.frames >= MAX_TAKE_FRAMES;
  }

  get framesWritten(): number {
    return this.frames;
  }

  write(input: AudioBlock, frames: number, sampleRate: number): void {
    if (this.isFull) return;
    if (!this.resampler || sampleRate !== this.sourceRate) {
      this.drain();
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
    this.file.flush();
  }

  finish(): { frames: number; peaks: Float32Array } {
    if (!this.isFull) this.drain();
    this.file.flush();
    return { frames: this.frames, peaks: this.peaks.finish() };
  }

  private drain(): void {
    if (this.resampler) this.append(this.resampler.flush());
  }

  private append(block: AudioBlock): void {
    const frames = Math.min(block[0].length, MAX_TAKE_FRAMES - this.frames);
    if (frames === 0) return;
    const samples = new Float32Array(frames * this.channels);
    block.forEach((channel, index) => {
      for (let i = 0; i < frames; i++) samples[i * this.channels + index] = channel[i];
    });
    this.store(samples);
    this.peaks.add(block, frames);
    this.frames += frames;
  }

  private store(samples: Float32Array<ArrayBuffer>): void {
    const at = this.frames * this.channels * BYTES_PER_SAMPLE;
    try {
      if (this.file.write(samples, { at }) < samples.byteLength) {
        throw new EngineError("storage-full", "The device ran out of space");
      }
    } catch (reason) {
      this.outOfSpace = true;
      throw toEngineError(reason);
    }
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
