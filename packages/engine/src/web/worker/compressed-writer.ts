import {
  AudioSample,
  AudioSampleSource,
  Mp3OutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
} from "mediabunny";
import { SAMPLE_RATE } from "../../core/constants";
import type { SongWriter } from "./song-writers";

export const BITS_PER_SECOND = { mp3: 320_000, m4a: 256_000 } as const;

/** Makes a song smaller while it comes in. `write` gets each piece of the file and where it goes. */
export async function createCompressedWriter(
  format: "mp3" | "m4a",
  write: (data: Uint8Array<ArrayBuffer>, position: number) => void,
): Promise<SongWriter> {
  const output = new Output({
    // Without `fastStart`, the whole song would be kept in memory up to the end.
    format: format === "mp3" ? new Mp3OutputFormat() : new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(
      new WritableStream({
        write: ({ data, position }) => {
          write(data, position);
        },
      }),
    ),
  });
  const source = new AudioSampleSource({
    codec: format === "mp3" ? "mp3" : "aac",
    quality: new Quality({ bitrate: BITS_PER_SECOND[format] }),
  });
  output.addAudioTrack(source);
  await output.start();
  let writtenFrames = 0;

  return {
    add: async (block, frames) => {
      const data = new Float32Array(frames * block.length);
      block.forEach((channel, index) => {
        data.set(channel.subarray(0, frames), index * frames);
      });
      const sample = new AudioSample({
        format: "f32-planar",
        sampleRate: SAMPLE_RATE,
        numberOfChannels: block.length,
        timestamp: writtenFrames / SAMPLE_RATE,
        data,
      });
      writtenFrames += frames;
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
    },
    finish: () => output.finalize(),
    cancel: () => output.cancel(),
  };
}
