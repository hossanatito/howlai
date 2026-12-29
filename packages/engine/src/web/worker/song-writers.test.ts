import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { installStandInAac } from "../../testing/stand-in-aac";
import type { ExportFormat } from "../protocol";
import { bytesFor, createSongWriter, exportFormats } from "./song-writers";

const SECOND = 48_000;
const BLOCK_FRAMES = 16_384;
/** Enough for a minute of MP3 on a busy machine. */
const SLOW_MS = 30_000;

/** A song of noise in this format, as it is on the disk. */
async function write(format: ExportFormat, channels: number, frames: number) {
  const store = new MemoryAudioStore();
  const writer = await createSongWriter(format, await store.create("song"), { channels, frames });
  const block = Array.from({ length: channels }, (_, i) => noise(BLOCK_FRAMES, 0.5, i + 1));
  for (let from = 0; from < frames; from += BLOCK_FRAMES) {
    await writer.add(block, Math.min(BLOCK_FRAMES, frames - from));
  }
  await writer.finish();
  return store.files.get("song") ?? new Uint8Array();
}

async function readBack(bytes: Uint8Array) {
  const source = new BufferSource(bytes.slice());
  const input = new Input({ formats: ALL_FORMATS, source });
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Error("There is no audio in it");
  const { averageBitrate } = await track.computePacketStats();
  const sampleRate = await track.getSampleRate();
  return {
    format: (await input.getFormat()).name,
    codec: await track.getCodec(),
    channels: await track.getNumberOfChannels(),
    sampleRate,
    frames: (await track.computeDuration()) * sampleRate,
    kilobits: averageBitrate / 1_000,
  };
}

afterEach(() => {
  vi.doUnmock("@mediabunny/mp3-encoder");
  vi.resetModules();
});

describe("song writers", () => {
  it.each([
    ["mono", 1],
    ["stereo", 2],
  ])("make an MP3 of the right length and rate (%s)", async (_, channels) => {
    const frames = 3 * SECOND + 123;
    const song = await readBack(await write("mp3", channels, frames));
    expect(song).toMatchObject({ format: "MP3", codec: "mp3", channels, sampleRate: SECOND });
    expect(Math.abs(song.frames - frames)).toBeLessThanOrEqual(3 * 1_152);
    expect(song.kilobits).toBeCloseTo(320, 0);
  });

  it("make an M4A where the browser has an encoder, and offer it only there", async () => {
    expect(await exportFormats()).toEqual(["mp3", "wav"]);
    installStandInAac();
    expect(await exportFormats()).toEqual(["mp3", "m4a", "wav"]);
    const frames = 3 * SECOND + 123;
    const song = await readBack(await write("m4a", 2, frames));
    expect(song).toMatchObject({ format: "MP4", codec: "aac", channels: 2, sampleRate: SECOND });
    expect(Math.abs(song.frames - frames)).toBeLessThanOrEqual(1_024);
    expect(song.kilobits).toBeCloseTo(256, 0);
  });

  it.each(["mp3", "m4a", "wav"] as const)(
    "ask for enough space for %s",
    async (format) => {
      installStandInAac();
      for (const [channels, seconds] of [
        [1, 1],
        [2, 1],
        [2, 60],
      ]) {
        const frames = seconds * SECOND;
        const { length } = await write(format, channels, frames);
        expect(bytesFor(format, { channels, frames })).toBeGreaterThanOrEqual(length);
      }
    },
    SLOW_MS,
  );

  it("say when the MP3 encoder cannot be loaded, and work the next time", async () => {
    vi.resetModules();
    vi.doMock("@mediabunny/mp3-encoder", () => {
      throw new TypeError("Failed to fetch dynamically imported module");
    });
    const { createSongWriter: createWriter } = await import("./song-writers");
    const file = await new MemoryAudioStore().create("song");
    const shape = { channels: 1, frames: SECOND };
    await expect(createWriter("mp3", file, shape)).rejects.toMatchObject({
      code: "encoder-missing",
    });
    vi.doUnmock("@mediabunny/mp3-encoder");
    const writer = await createWriter("mp3", file, shape);
    await writer.cancel();
  });
});
