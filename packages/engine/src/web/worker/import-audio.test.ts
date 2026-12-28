import { describe, expect, it, vi, type Mock } from "vitest";
import { createWavHeader } from "../../core/wav";
import { MemoryAudioStore } from "../../testing/memory-audio-store";
import { InstantPort } from "../../testing/worklet-harness";
import type { PcmMessage } from "../pcm-stream";
import type { StoredListener } from "./asset-writer";
import { importFile, importPcm } from "./import-audio";

const context = () => ({ signal: new AbortController().signal, onProgress: () => undefined });

const countFrames = (listener: Mock<StoredListener>) =>
  listener.mock.calls.reduce((total, [, frames]) => total + frames, 0);

const HEADER_BYTES = 44;
const CHANNELS_AT = 22;
const SAMPLE_RATE_AT = 24;

/** A second of silence as a WAV, changed by `damage` if given. */
function wavFile(damage: (header: DataView) => void = () => undefined): File {
  const header = createWavHeader({ sampleRate: 48_000, channels: 1, frames: 48_000 });
  damage(new DataView(header.buffer));
  return new File([header, new Uint8Array(48_000 * 3)], "take.wav");
}

const damaged = {
  "no channels": wavFile((header) => {
    header.setUint16(CHANNELS_AT, 0, true);
  }),
  "a sample rate of 0": wavFile((header) => {
    header.setUint32(SAMPLE_RATE_AT, 0, true);
  }),
  "an absurd sample rate": wavFile((header) => {
    header.setUint32(SAMPLE_RATE_AT, 4_000_000_000, true);
  }),
  "half a header": new File([wavFile().slice(0, HEADER_BYTES / 2)], "take.wav"),
};

describe("importFile", () => {
  it("stores what it can read", async () => {
    const store = new MemoryAudioStore();
    const params = { id: "a", kind: "vocal", file: wavFile() } as const;
    const result = await importFile(store, params, context());
    expect(result).toMatchObject({ status: "imported", asset: { frames: 48_000 } });
  });

  it("lets others listen to what it stores", async () => {
    const onStored = vi.fn<StoredListener>();
    const params = { id: "a", kind: "vocal", file: wavFile() } as const;
    await importFile(new MemoryAudioStore(), params, context(), onStored);
    expect(countFrames(onStored)).toBe(48_000);
  });

  it.each(Object.entries(damaged))("blames a file with %s, not the app", async (_, file) => {
    const store = new MemoryAudioStore();
    const attempt = importFile(store, { id: "a", kind: "vocal", file }, context());
    await expect(attempt).rejects.toMatchObject({ code: "unsupported-file" });
    expect(store.files.size).toBe(0);
  });

  it("blames a file that has disappeared since it was picked", async () => {
    const store = new MemoryAudioStore();
    const file = wavFile();
    const error = new DOMException("", "NotFoundError");
    const stream = () =>
      new ReadableStream({
        start: (controller) => {
          controller.error(error);
        },
      });
    file.slice = () => Object.assign(new Blob(), { stream });
    const attempt = importFile(store, { id: "a", kind: "vocal", file }, context());
    await expect(attempt).rejects.toMatchObject({ code: "unsupported-file" });
  });

  it("still reports a full device as such", async () => {
    const store = new MemoryAudioStore(50_000);
    store.freeBytes = () => Promise.resolve(Infinity);
    const params = { id: "a", kind: "vocal", file: wavFile() } as const;
    await expect(importFile(store, params, context())).rejects.toMatchObject({
      code: "storage-full",
    });
  });
});

describe("importPcm", () => {
  const messages: PcmMessage[] = [
    { type: "audio", channels: [new Float32Array(20_000)] },
    { type: "audio", channels: [new Float32Array(20_000)] },
    { type: "end", reason: "stopped" },
  ];

  it("lets others listen to what it stores", async () => {
    const port = new InstantPort();
    const onStored = vi.fn<StoredListener>();
    const params = { id: "a", kind: "vocal", sampleRate: 48_000 } as const;
    const importing = importPcm(
      new MemoryAudioStore(),
      { ...params, port: port as unknown as MessagePort },
      context(),
      onStored,
    );
    await vi.waitUntil(() => port.onmessage);
    for (const message of messages) port.deliver(message);
    await importing;
    expect(countFrames(onStored)).toBe(40_000);
  });

  it.each([0, 1, 2])("leaves nothing behind when cancelled after %i messages", async (count) => {
    const store = new MemoryAudioStore();
    const port = new InstantPort();
    const control = new AbortController();
    const importing = importPcm(
      store,
      { id: "a", kind: "beat", sampleRate: 48_000, port: port as unknown as MessagePort },
      { ...context(), signal: control.signal },
    );
    const outcome = expect(importing).rejects.toMatchObject({ code: "cancelled" });
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    await settle();
    for (const message of messages.slice(0, count)) port.deliver(message);
    await settle();
    control.abort();
    for (const message of messages.slice(count)) port.deliver(message);
    await outcome;
    expect(store.files.size).toBe(0);
  });
});
