import { describe, expect, it, vi } from "vitest";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { noise } from "../../testing/signals";
import { InstantPort } from "../../testing/worklet-harness";
import type { PcmEndReason } from "../pcm-stream";
import type { StoredListener } from "./asset-writer";
import { captureTake } from "./capture-take";

const voice = noise(200_000);
const FRAMES_PER_MESSAGE = 2_048;

function record(
  store: MemoryAudioStore,
  { frames, end }: { frames: number; end?: PcmEndReason },
  onStored?: StoredListener,
) {
  const port = new InstantPort();
  const params = { id: "take", sampleRate: 48_000, port: port as unknown as MessagePort };
  const take = captureTake(store, params, onStored);
  const send = async () => {
    // The port is listened to once the file is open.
    await vi.waitUntil(() => port.onmessage);
    for (let from = 0; from < frames; from += FRAMES_PER_MESSAGE) {
      const channel = voice.slice(from, Math.min(frames, from + FRAMES_PER_MESSAGE));
      port.deliver({ type: "audio", channels: [channel] });
    }
    if (end) port.deliver({ type: "end", reason: end });
  };
  void send();
  return take;
}

describe("captureTake", () => {
  it.each(["stopped", "limit", "mic-lost"] as const)("keeps the take when %s", async (reason) => {
    const store = new MemoryAudioStore();
    const take = await record(store, { frames: 100_000, end: reason });
    expect(take).toMatchObject({ reason, asset: { id: "take", channels: 1, frames: 100_000 } });
    expect(store.samples("take", 1)).toEqual([voice.slice(0, 100_000)]);
  });

  it("keeps what fitted when the device fills up, without waiting for the singer", async () => {
    const store = new MemoryAudioStore(60_000 * 4);
    const take = await record(store, { frames: 100_000 });
    expect(take.reason).toBe("storage-full");
    expect(take.asset.frames).toBeGreaterThan(40_000);
    expect(store.samples("take", 1)).toEqual([voice.slice(0, take.asset.frames)]);
  });

  it("keeps what fitted when the device fills up on the very last note", async () => {
    const store = new MemoryAudioStore(60_000 * 4);
    const take = await record(store, { frames: 60_100, end: "stopped" });
    expect(take.reason).toBe("storage-full");
    expect(take.asset.frames).toBeGreaterThan(40_000);
    expect(store.samples("take", 1)).toEqual([voice.slice(0, take.asset.frames)]);
  });

  it.each(["write", "flush"])("keeps the take when a %s fails", async (operation) => {
    const store = new MemoryAudioStore();
    const create = store.create.bind(store);
    store.create = async (id) => {
      const file = await create(id);
      let calls = 0;
      const failInTheEnd = (current: string) => {
        if (current === operation && ++calls > 2) {
          throw new DOMException("Disk trouble", "InvalidStateError");
        }
      };
      return {
        ...file,
        write: (buffer, options) => {
          failInTheEnd("write");
          return file.write(buffer, options);
        },
        flush: () => {
          failInTheEnd("flush");
        },
      };
    };
    const { asset, reason } = await record(store, { frames: 200_000 });
    expect(reason).toBe("storage-failed");
    expect(asset.frames).toBeGreaterThan(30_000);
    const [stored] = store.samples("take", 1);
    expect(stored.slice(0, asset.frames)).toEqual(voice.slice(0, asset.frames));
  });

  it("lets others listen to what is safely stored", async () => {
    const store = new MemoryAudioStore(60_000 * 4);
    const heard: number[] = [];
    const listener: StoredListener = ([channel], frames) => {
      heard.push(...channel.subarray(0, frames));
    };
    const { asset } = await record(store, { frames: 100_000 }, listener);
    expect(Float32Array.from(heard)).toEqual(voice.slice(0, asset.frames));
  });

  it("keeps the whole take when a listener fails", async () => {
    const store = new MemoryAudioStore();
    const listener = vi.fn(() => {
      throw new Error("Out of memory");
    });
    const take = await record(store, { frames: 100_000, end: "stopped" }, listener);
    expect(take).toMatchObject({ reason: "stopped", asset: { frames: 100_000 } });
    expect(store.samples("take", 1)).toEqual([voice.slice(0, 100_000)]);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("fails when not even the start fitted", async () => {
    const store = new MemoryAudioStore(100);
    await expect(record(store, { frames: 20_000 })).rejects.toMatchObject({ code: "storage-full" });
    expect(store.files.size).toBe(0);
  });

  it("secures the audio on disk about once a second", async () => {
    const store = new MemoryAudioStore();
    const flush = vi.fn();
    const create = store.create.bind(store);
    store.create = async (id) => ({ ...(await create(id)), flush });
    await record(store, { frames: 200_000, end: "stopped" });
    expect(flush.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(flush.mock.calls.length).toBeLessThan(8);
  });
});
