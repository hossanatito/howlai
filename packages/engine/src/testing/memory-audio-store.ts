import type { AudioFile, AudioStore } from "../web/worker/audio-store";

/** Audio files held in memory. `capacityBytes` stands in for a device that runs out of space. */
export class MemoryAudioStore implements AudioStore {
  readonly files = new Map<string, Uint8Array>();

  constructor(private readonly capacityBytes = Infinity) {}

  create(id: string): Promise<AudioFile> {
    this.files.set(id, new Uint8Array());
    return this.open(id);
  }

  open(id: string): Promise<AudioFile> {
    const contents = () => this.files.get(id) ?? new Uint8Array();
    return Promise.resolve({
      read: (buffer, { at }) => {
        const source = contents().subarray(at, at + buffer.byteLength);
        new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).set(source);
        return source.length;
      },
      write: (buffer, { at }) => {
        const end = at + buffer.byteLength;
        if (end > this.capacityBytes) throw new DOMException("No space", "QuotaExceededError");
        const grown = new Uint8Array(Math.max(contents().length, end));
        grown.set(contents());
        grown.set(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength), at);
        this.files.set(id, grown);
        return buffer.byteLength;
      },
      getSize: () => contents().length,
      flush: () => undefined,
      close: () => undefined,
    });
  }

  remove(id: string): Promise<void> {
    this.files.delete(id);
    return Promise.resolve();
  }

  list(): Promise<{ id: string; modifiedAt: number }[]> {
    return Promise.resolve([...this.files.keys()].map((id) => ({ id, modifiedAt: 0 })));
  }

  freeBytes(): Promise<number> {
    const used = [...this.files.values()].reduce((total, file) => total + file.length, 0);
    return Promise.resolve(this.capacityBytes - used);
  }

  /** The stored samples, one array per channel. */
  samples(id: string, channels: number): Float32Array[] {
    const interleaved = new Float32Array((this.files.get(id) ?? new Uint8Array()).slice().buffer);
    return Array.from({ length: channels }, (_, channel) =>
      interleaved.filter((_, index) => index % channels === channel),
    );
  }
}
