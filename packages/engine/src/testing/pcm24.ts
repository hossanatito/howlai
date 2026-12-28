import { PCM24_BYTES } from "../core/wav";

/** Reads interleaved 24-bit samples back into one array per channel. */
export function decodePcm24(bytes: Uint8Array, channels: number): Float32Array[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = Math.floor(bytes.length / (channels * PCM24_BYTES));
  return Array.from({ length: channels }, (_, channel) =>
    Float32Array.from({ length: frames }, (_, frame) => {
      const at = (frame * channels + channel) * PCM24_BYTES;
      return (view.getUint16(at, true) + view.getInt8(at + 2) * 2 ** 16) / 2 ** 23;
    }),
  );
}
