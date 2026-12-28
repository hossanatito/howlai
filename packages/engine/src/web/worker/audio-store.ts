import { EngineError } from "../errors";

/** The part of a `FileSystemSyncAccessHandle` the engine uses. */
export interface AudioFile {
  read(buffer: ArrayBufferView<ArrayBuffer>, options: { at: number }): number;
  write(buffer: ArrayBufferView<ArrayBuffer>, options: { at: number }): number;
  getSize(): number;
  flush(): void;
  close(): void;
}

/** Audio files on the device, by asset id. */
export interface AudioStore {
  /** Creates the file, or empties it if it exists. */
  create(id: string): Promise<AudioFile>;
  open(id: string): Promise<AudioFile>;
  /** Does nothing if the file is already gone. */
  remove(id: string): Promise<void>;
  list(): Promise<{ id: string; modifiedAt: number }[]>;
  /** The browser's estimate of how much more fits. */
  freeBytes(): Promise<number>;
}

export async function requireSpace(store: AudioStore, bytes: number): Promise<void> {
  if ((await store.freeBytes()) < bytes) throw new EngineError("storage-full");
}

export function writeFully(file: AudioFile, bytes: ArrayBufferView<ArrayBuffer>, at: number): void {
  if (file.write(bytes, { at }) < bytes.byteLength) throw new EngineError("storage-full");
}
