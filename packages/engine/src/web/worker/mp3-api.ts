import type { RpcHandlers } from "../rpc";
import { createCompressedWriter } from "./compressed-writer";
import type { SongWriter } from "./song-writers";

/** A part of the file and where it goes. The parts do not come in order. */
export interface FilePiece {
  readonly data: Uint8Array<ArrayBuffer>;
  readonly position: number;
}

/** What the worker that makes one MP3 can do. */
export interface Mp3Api {
  start(params: undefined): void;
  /** Takes the next part of the song, one array per channel. Returns what it has made of the song by now. */
  add(channels: Float32Array[]): FilePiece[];
  finish(params: undefined): FilePiece[];
}

export function createMp3Handlers(): RpcHandlers<Mp3Api> {
  let writer: SongWriter | null = null;
  let pieces: FilePiece[] = [];
  const takePieces = () => {
    const made = pieces;
    pieces = [];
    return made;
  };
  return {
    start: async () => {
      writer = await createCompressedWriter("mp3", (data, position) => {
        pieces.push({ data: data.slice(), position });
      });
    },
    add: async (channels) => {
      await writer?.add(channels, channels[0].length);
      return takePieces();
    },
    finish: async () => {
      await writer?.finish();
      return takePieces();
    },
  };
}
