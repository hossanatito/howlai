import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { installStandInAac } from "../../testing/stand-in-aac";
import { installStandInMp3Worker } from "../../testing/stand-in-mp3-worker";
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

beforeEach(() => {
  installStandInMp3Worker();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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

  describe("for MP3", () => {
    const shape = { channels: 1, frames: SECOND };
    const newFile = () => new MemoryAudioStore().create("song");

    it("say when their worker cannot be loaded, and work the next time", async () => {
      const started = installStandInMp3Worker("cannot be loaded");
      const attempt = createSongWriter("mp3", await newFile(), shape);
      await expect(attempt).rejects.toMatchObject({ code: "encoder-missing" });
      expect(started).toMatchObject([{ isRunning: false }]);
      installStandInMp3Worker();
      const { length } = await write("mp3", 1, SECOND);
      expect(length).toBeGreaterThan(30_000);
    });

    it("give up on a worker that does not arrive", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const started = installStandInMp3Worker("never arrives");
      const attempt = createSongWriter("mp3", await newFile(), shape);
      const outcome = expect(attempt).rejects.toMatchObject({ code: "encoder-missing" });
      await vi.advanceTimersByTimeAsync(30_000);
      await outcome;
      expect(started).toMatchObject([{ isRunning: false }]);
    });

    it("stop waiting for their worker when called off", async () => {
      const started = installStandInMp3Worker("never arrives");
      const control = new AbortController();
      const attempt = createSongWriter("mp3", await newFile(), shape, control.signal);
      control.abort();
      await expect(attempt).rejects.toMatchObject({ code: "cancelled" });
      expect(started).toMatchObject([{ isRunning: false }]);
    });

    it.each(["finish", "cancel"] as const)("leave no worker behind after %s", async (end) => {
      const started = installStandInMp3Worker();
      const writer = await createSongWriter("mp3", await newFile(), shape);
      await writer.add([noise(BLOCK_FRAMES, 0.5, 1)], BLOCK_FRAMES);
      expect(started).toMatchObject([{ isRunning: true }]);
      await writer[end]();
      expect(started).toMatchObject([{ isRunning: false }]);
    });
  });
});
