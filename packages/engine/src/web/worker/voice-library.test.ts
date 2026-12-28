import { beforeEach, expect, it, vi } from "vitest";
import { studyVoice } from "../../core/voice/study";
import { drain } from "../../testing/drain";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { sing } from "../../testing/singer";
import { arraySource } from "../../testing/sources";
import type { AudioAsset } from "../protocol";
import { AssetPool } from "./asset-pool";
import { writeAsset } from "./asset-writer";
import { VoiceLibrary } from "./voice-library";

const songs = [220, 330].map((hz) => sing(new Float32Array(500).fill(hz, 50, 450)));
const known = songs.map((song) => drain(studyVoice(arraySource(song))));

let audio: MemoryAudioStore;
let files: MemoryAudioStore;
let library: VoiceLibrary;

const openLibrary = () => new VoiceLibrary(new AssetPool(audio), files);

beforeEach(() => {
  audio = new MemoryAudioStore();
  files = new MemoryAudioStore();
  library = openLibrary();
});

/** Stores a song, and lets the library listen if it is given. */
function add(id: string, song: Float32Array, listener?: VoiceLibrary): Promise<AudioAsset> {
  const fill = (writer: Parameters<Parameters<typeof writeAsset>[3]>[0]) => {
    writer.write([song], song.length, 48_000);
    return Promise.resolve();
  };
  return writeAsset(audio, id, "vocal", fill, listener?.listen(id));
}

/** Counts how often a vocal is read from its start. */
function countReads() {
  let reads = 0;
  const open = audio.open.bind(audio);
  audio.open = async (id) => {
    const file = await open(id);
    return {
      ...file,
      read: (buffer, options) => {
        if (options.at === 0) reads++;
        return file.read(buffer, options);
      },
    };
  };
  return () => reads;
}

it("gives the same result whether it listened or read the file", async () => {
  const heard = await add("heard", songs[0], library);
  expect(await library.prepare(heard)).toEqual(known[0]);
  const read = await add("read", songs[0]);
  expect(await library.prepare(read)).toEqual(known[0]);
});

it("studies a vocal from an older project, once", async () => {
  const vocal = await add("a", songs[0]);
  const reads = countReads();
  const progress: number[] = [];
  expect(await library.prepare(vocal, (value) => progress.push(value))).toEqual(known[0]);
  expect(progress.at(-1)).toBe(1);
  const readsForOne = reads();
  // Neither the same visit nor the next one has to do it again.
  expect(await library.prepare(vocal)).toEqual(known[0]);
  expect(await openLibrary().prepare(vocal)).toEqual(known[0]);
  expect(reads()).toBe(readsForOne);
});

it.each([
  ["damaged", (bytes: Uint8Array) => bytes.slice(0, -5)],
  ["empty", () => new Uint8Array(0)],
])("studies again when the stored result is %s", async (_, damage) => {
  const vocal = await add("a", songs[0]);
  await library.prepare(vocal);
  files.files.set("a", damage(files.files.get("a") ?? new Uint8Array()));
  expect(await openLibrary().prepare(vocal)).toEqual(known[0]);
  expect(await openLibrary().prepare(vocal)).toEqual(known[0]);
});

it("studies again when the stored result is for a vocal of another length", async () => {
  const vocal = await add("a", songs[0]);
  await library.prepare(await add("b", songs[0].subarray(0, 60_000)));
  files.files.set("a", files.files.get("b") ?? new Uint8Array());
  expect(await openLibrary().prepare(vocal)).toEqual(known[0]);
});

it("ends the study of an old vocal when a new one comes in", async () => {
  const [old, next] = [await add("old", songs[0]), await add("next", songs[1])];
  const first = library.prepare(old);
  const second = library.prepare(next);
  await expect(first).rejects.toMatchObject({ code: "cancelled" });
  expect(await second).toEqual(known[1]);
  expect(await library.prepare(old)).toEqual(known[0]);
});

it("makes way for a recording", async () => {
  const old = await add("old", songs[0]);
  const study = library.prepare(old);
  library.listen("take");
  await expect(study).rejects.toMatchObject({ code: "cancelled" });
  expect(await library.prepare(old)).toEqual(known[0]);
});

it("shares one study between playback and the studio", async () => {
  const vocal = await add("a", songs[0]);
  const onProgress = [vi.fn(), vi.fn()];
  const [first, second] = await Promise.all(onProgress.map((fn) => library.prepare(vocal, fn)));
  expect(second).toBe(first);
  for (const fn of onProgress) expect(fn).toHaveBeenLastCalledWith(1);
});

it("does not trust what it heard if it missed something", async () => {
  const listener = library.listen("a");
  listener([songs[0]], 20_000);
  expect(await library.prepare(await add("a", songs[0]))).toEqual(known[0]);
});

it("still works when there is no room for the result", async () => {
  files = new MemoryAudioStore(100);
  library = openLibrary();
  const vocal = await add("a", songs[0], library);
  expect(await library.prepare(vocal)).toEqual(known[0]);
  expect(files.files.size).toBe(0);
});

it("can try again after a study has failed", async () => {
  const vocal = await add("a", songs[0]);
  const open = audio.open.bind(audio);
  audio.open = () => Promise.reject(new DOMException("Disk trouble", "InvalidStateError"));
  await expect(library.prepare(vocal)).rejects.toMatchObject({ code: "internal" });
  audio.open = open;
  expect(await library.prepare(vocal)).toEqual(known[0]);
});

it("lets go of a vocal before it is deleted", async () => {
  const vocal = await add("a", songs[0]);
  const events: string[] = [];
  const open = audio.open.bind(audio);
  audio.open = async (id) => ({ ...(await open(id)), close: () => events.push("closed") });
  let removal: Promise<unknown> | undefined;
  const study = library.prepare(vocal, () => {
    removal ??= library.remove(["a"]).then(() => events.push("removed"));
  });
  await expect(study).rejects.toMatchObject({ code: "cancelled" });
  await removal;
  expect(events).toEqual(["closed", "removed"]);
});

it("deletes what it knows about a vocal", async () => {
  await library.prepare(await add("a", songs[0]));
  expect(files.files.size).toBe(1);
  await library.remove(["a", "never-studied"]);
  expect(files.files.size).toBe(0);
});
