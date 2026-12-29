import { createBlock, type AudioBlock } from "../../core/audio";
import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "../../core/constants";
import { PeakBuilder } from "../../core/peaks";
import { createResampler, type Resampler } from "../../core/resampler";
import { EngineError, toEngineError } from "../errors";
import type { AudioAsset, TrackKind } from "../protocol";
import { writeFully, type AudioFile, type AudioStore } from "./audio-store";
import { CarefulMeter } from "./careful-meter";

/** Vocals are kept in mono and beats in stereo. */
const CHANNELS_BY_KIND = { vocal: 1, beat: 2 } as const satisfies Record<TrackKind, number>;

export const BYTES_PER_SAMPLE = Float32Array.BYTES_PER_ELEMENT;

/** About a third of a second: also the most that is lost when the device fills up. */
const FRAMES_PER_WRITE = 16_384;

/** Called with every stretch of audio once it is in the file. The block is reused afterwards. */
export type StoredListener = (block: AudioBlock, frames: number) => void;

/**
 * Stores new audio under `id`. `fill` writes it; if that fails, or nothing was written, the file is
 * removed again.
 */
export async function writeAsset(
  store: AudioStore,
  id: string,
  kind: TrackKind,
  fill: (writer: AssetWriter) => Promise<void>,
  onStored?: StoredListener,
): Promise<AudioAsset> {
  const file = await store.create(id);
  try {
    const writer = new AssetWriter(file, kind, onStored);
    await fill(writer);
    writer.end();
    if (writer.storedFrames === 0) {
      throw new EngineError("empty-file", "There is no audio in this file");
    }
    file.close();
    return writer.toAsset(id);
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
  private readonly meter = new CarefulMeter();
  private readonly pending: AudioBlock;
  private readonly interleaved: Float32Array<ArrayBuffer>;
  private pendingFrames = 0;
  private stored = 0;
  private readonly channels: 1 | 2;
  private resampler: Resampler | null = null;
  private sourceRate = 0;
  private hasFailed = false;

  constructor(
    private readonly file: AudioFile,
    kind: TrackKind,
    private onStored?: StoredListener,
  ) {
    this.channels = CHANNELS_BY_KIND[kind];
    this.pending = createBlock(this.channels, FRAMES_PER_WRITE);
    this.interleaved = new Float32Array(FRAMES_PER_WRITE * this.channels);
  }

  /** Whether the longest allowed length, or the end of what the device can store, is reached. */
  get isFull(): boolean {
    return this.hasFailed || this.framesWritten >= MAX_TAKE_FRAMES;
  }

  get framesWritten(): number {
    return this.stored + this.pendingFrames;
  }

  /** How much is in the file. After a failed write, this is what can still be used. */
  get storedFrames(): number {
    return this.stored;
  }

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

  /** Writes whatever is still on its way. */
  end(): void {
    if (!this.isFull) this.endResampling();
    this.flush();
  }

  /** Describes the file as it is now. */
  toAsset(id: string): AudioAsset {
    return {
      id,
      channels: this.channels,
      frames: this.stored,
      peaks: this.peaks.finish(),
      loudness: this.meter.finish(),
    };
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
        copyRepaired(channel.subarray(from, from + count), this.pending[index], this.pendingFrames);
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
      writeFully(this.file, samples, this.stored * this.channels * BYTES_PER_SAMPLE);
    } catch (reason) {
      this.hasFailed = true;
      throw toEngineError(reason);
    }
    this.peaks.add(this.pending, frames);
    this.stored += frames;
    this.meter.add(this.pending, frames);
    this.tellListener(frames);
  }

  /** Nothing a listener does may cost the singer their take, so one that fails is let go. */
  private tellListener(frames: number): void {
    try {
      this.onStored?.(this.pending, frames);
    } catch {
      this.onStored = undefined;
    }
  }
}

/** Damaged files can hold samples that are not numbers. Silence takes their place. */
function copyRepaired(from: Float32Array, to: Float32Array, start: number): void {
  for (let i = 0; i < from.length; i++) to[start + i] = Number.isFinite(from[i]) ? from[i] : 0;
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
