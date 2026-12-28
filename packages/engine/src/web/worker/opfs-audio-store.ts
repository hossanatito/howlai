import { EngineError, toEngineError } from "../errors";
import type { AudioFile, AudioStore } from "./audio-store";
import { freeBytes } from "./free-bytes";

/** Keeps files in a folder of the browser's private file system. Only one tab can open a file. */
export class OpfsAudioStore implements AudioStore {
  constructor(private readonly folderName: string) {}

  async create(id: string): Promise<AudioFile> {
    const file = await this.openHandle(id, true);
    file.truncate(0);
    return file;
  }

  open(id: string): Promise<AudioFile> {
    return this.openHandle(id, false);
  }

  async remove(id: string): Promise<void> {
    const folder = await this.folder();
    await folder.removeEntry(id).catch((reason: unknown) => {
      const error = toEngineError(reason);
      if (error.code !== "asset-missing") throw error;
    });
  }

  async list(): Promise<{ id: string; modifiedAt: number }[]> {
    const files: { id: string; modifiedAt: number }[] = [];
    for await (const [id, handle] of (await this.folder()).entries()) {
      if (handle.kind !== "file") continue;
      // Another tab may have removed it since the listing began.
      const file = await handle.getFile().catch(() => null);
      if (file) files.push({ id, modifiedAt: file.lastModified });
    }
    return files;
  }

  freeBytes(): Promise<number> {
    return freeBytes(navigator.storage);
  }

  /** A stored file for the page to download. It stays on disk; nothing is read into memory. */
  async toFile(id: string): Promise<File> {
    return (await (await this.folder()).getFileHandle(id)).getFile();
  }

  private async openHandle(id: string, create: boolean): Promise<FileSystemSyncAccessHandle> {
    const folder = await this.folder();
    return (await folder.getFileHandle(id, { create })).createSyncAccessHandle();
  }

  private async folder(): Promise<FileSystemDirectoryHandle> {
    try {
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle(this.folderName, { create: true });
    } catch (reason) {
      throw new EngineError("storage-unavailable", toEngineError(reason).message);
    }
  }
}
