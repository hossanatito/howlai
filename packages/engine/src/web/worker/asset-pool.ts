import type { AudioBlock } from "../../core/audio";
import type { FrameSource } from "../../core/renderer";
import { toEngineError } from "../errors";
import type { AssetRef } from "../protocol";
import { BYTES_PER_SAMPLE } from "./asset-writer";
import type { AudioFile, AudioStore } from "./audio-store";

/** How much is read from disk at a time. */
const WINDOW_FRAMES = 16_384;

export interface OpenAsset {
  readonly source: FrameSource;
  release(): void;
}

interface SharedFile {
  readonly file: Promise<AudioFile>;
  users: number;
}

/** Lets playback and export read the same asset, although a file can only be opened once. */
export class AssetPool {
  private readonly shared = new Map<string, SharedFile>();

  constructor(private readonly store: AudioStore) {}

  async open(asset: AssetRef): Promise<OpenAsset> {
    const shared = this.shared.get(asset.id) ?? { file: this.store.open(asset.id), users: 0 };
    this.shared.set(asset.id, shared);
    shared.users++;
    try {
      const source = new AssetSource(await shared.file, asset);
      let released = false;
      return {
        source,
        release: () => {
          if (!released) this.leave(asset.id, shared);
          released = true;
        },
      };
    } catch (reason) {
      this.shared.delete(asset.id);
      throw toEngineError(reason);
    }
  }

  private leave(id: string, shared: SharedFile): void {
    if (--shared.users > 0) return;
    this.shared.delete(id);
    void shared.file.then((file) => {
      file.close();
    });
  }
}

/** Reads a stored asset through a window that moves along as it is needed. */
class AssetSource implements FrameSource {
  readonly channels: number;
  readonly frames: number;
  private readonly window: Float32Array<ArrayBuffer>;
  private windowStart = -Infinity;

  constructor(
    private readonly file: AudioFile,
    { channels, frames }: AssetRef,
  ) {
    this.channels = channels;
    this.frames = frames;
    this.window = new Float32Array(WINDOW_FRAMES * channels);
  }

  read(position: number, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      const frame = position + i;
      const isInside = frame >= 0 && frame < this.frames;
      if (isInside && (frame < this.windowStart || frame >= this.windowStart + WINDOW_FRAMES)) {
        this.moveWindow(frame);
      }
      const offset = (frame - this.windowStart) * this.channels;
      for (let c = 0; c < output.length; c++) output[c][i] = isInside ? this.window[offset + c] : 0;
    }
  }

  private moveWindow(start: number): void {
    this.windowStart = start;
    this.file.read(this.window, { at: start * this.channels * BYTES_PER_SAMPLE });
  }
}
