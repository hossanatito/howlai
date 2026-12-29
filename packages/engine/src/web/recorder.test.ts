import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptureCommand } from "./capture-protocol";
import type { PlayerCommand } from "./player-protocol";
import type { CapturedTake, EngineApi } from "./protocol";
import { EngineRecorder } from "./recorder";
import type { RpcClient } from "./rpc";

/** Just enough of the Web Audio API to follow what the recorder asks of it. */
class FakeNode {
  readonly sent: unknown[] = [];
  readonly port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (message: unknown) => this.sent.push(message),
  };

  constructor(_: unknown, name?: string) {
    if (name) nodes.set(name, this);
  }

  connect() {
    return undefined;
  }
}

class FakeContext extends EventTarget {
  state = "running";
  readonly sampleRate = 48_000;
  readonly currentTime = 2;
  readonly outputLatency = 0.02;
  readonly destination = {};
  readonly audioWorklet = { addModule: () => Promise.resolve() };
  readonly close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });

  constructor() {
    super();
    contexts.push(this);
  }

  createMediaStreamSource() {
    return new FakeNode(this);
  }

  resume() {
    return Promise.resolve();
  }

  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}

class FakeTrack extends EventTarget {
  readyState = "live";
  readonly getSettings = () => ({});
  readonly stop = vi.fn(() => {
    this.readyState = "ended";
  });

  unplug() {
    this.readyState = "ended";
    this.dispatchEvent(new Event("ended"));
  }
}

const nodes = new Map<string, FakeNode>();
const contexts: FakeContext[] = [];
const beat = {
  asset: { id: "beat", channels: 2, frames: 480_000, loudness: -9, peaks: new Float32Array() },
  gainDb: 0,
  muted: false,
} as const;
let track: FakeTrack;
let askForMicrophone: ReturnType<typeof vi.fn>;
let allowMicrophone: () => void;
let prepareBeat: () => Promise<unknown>;
let captureTake: ReturnType<typeof vi.fn<() => Promise<CapturedTake>>>;
let recorder: EngineRecorder;

const sentTo = <Command>(name: string) => nodes.get(name)?.sent as Command[];

beforeEach(() => {
  nodes.clear();
  contexts.length = 0;
  track = new FakeTrack();
  const stream = { getAudioTracks: () => [track] };
  const allowed = new Promise((resolve) => {
    allowMicrophone = () => {
      resolve(stream);
    };
  });
  askForMicrophone = vi.fn(() => allowed);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: askForMicrophone } });
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", FakeNode);
  prepareBeat = () => Promise.resolve();
  captureTake = vi.fn<() => Promise<CapturedTake>>(() => new Promise(() => undefined));
  const call = (method: keyof EngineApi) =>
    method === "captureTake" ? captureTake() : prepareBeat();
  recorder = new EngineRecorder({ call, fail: () => undefined } as unknown as RpcClient<EngineApi>);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function open() {
  allowMicrophone();
  await recorder.open(new AbortController().signal);
}

describe("EngineRecorder", () => {
  it("records from the very frame the beat starts on", async () => {
    await open();
    void recorder.start({ assetId: "take", beat });
    await vi.waitUntil(() => captureTake.mock.calls.length > 0);
    const record = sentTo<CaptureCommand>("howlsai-capture").find(({ type }) => type === "record");
    const start = sentTo<PlayerCommand>("howlsai-player").find(({ type }) => type === "start");
    expect(record).toMatchObject({ atFrame: 2.1 * 48_000 });
    expect(start).toMatchObject({ atFrame: 2.1 * 48_000 });
  });

  it("does not start with a microphone that was lost during the count-in", async () => {
    await open();
    track.unplug();
    const attempt = recorder.start({ assetId: "take", beat: null });
    await expect(attempt).rejects.toMatchObject({ code: "mic-lost" });
    expect(captureTake).not.toHaveBeenCalled();
  });

  it("does not start while a phone call has the audio", async () => {
    await open();
    contexts[0].become("interrupted");
    const attempt = recorder.start({ assetId: "take", beat: null });
    await expect(attempt).rejects.toMatchObject({ code: "mic-lost" });
  });

  it("notices a microphone that is lost while the beat is being prepared", async () => {
    await open();
    prepareBeat = () => {
      track.unplug();
      return Promise.resolve();
    };
    const attempt = recorder.start({ assetId: "take", beat });
    await expect(attempt).rejects.toMatchObject({ code: "mic-lost" });
    expect(captureTake).not.toHaveBeenCalled();
  });

  it("does not even ask for the microphone once cancelled", async () => {
    allowMicrophone();
    await expect(recorder.open(AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(askForMicrophone).not.toHaveBeenCalled();
  });

  it("stops waiting for permission when cancelled, and lets go if it comes later", async () => {
    const control = new AbortController();
    const opening = recorder.open(control.signal);
    control.abort();
    await expect(opening).rejects.toMatchObject({ code: "cancelled" });
    allowMicrophone();
    await vi.waitUntil(() => track.stop.mock.calls.length > 0);
    await vi.waitUntil(() => contexts.every(({ state }) => state === "closed"));
    await expect(recorder.start({ assetId: "take", beat: null })).rejects.toThrow("Not ready");
  });

  it("can be opened again after closing", async () => {
    await open();
    await recorder.close();
    track = new FakeTrack();
    await open();
    expect(contexts).toHaveLength(2);
    expect(contexts[1].state).toBe("running");
  });
});
