import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EnginePlayer } from "./player";
import type { PlayerCommand, PlayerEvent } from "./player-protocol";
import type { EngineApi, RenderSession } from "./protocol";
import type { RpcClient } from "./rpc";

const session = (...types: string[]): RenderSession => ({
  vocal: null,
  beat: null,
  mix: { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false, duckDb: 0, vocalTrimDb: 0 },
  modules: types.map((type) => ({ type, bypass: false, params: {} })),
});

/** Answers to `updatePreview`, in the order of the calls. */
let answers: ((isApplied: boolean) => void)[];
let started: { readonly session: RenderSession; readonly fromFrame: number }[];
/** Makes the engine fail to start. */
let failure: Error | null;
/** What the audio thread has been told, and a way to speak for it. */
let commands: PlayerCommand[];
let port: { onmessage?: (event: { data: PlayerEvent }) => void };
let context: { currentTime: number; sampleRate: number };
let player: EnginePlayer;

beforeEach(() => {
  answers = [];
  started = [];
  failure = null;
  commands = [];
  const call = (method: keyof EngineApi, params: unknown) => {
    if (method === "updatePreview") {
      return new Promise<boolean>((resolve) => answers.push(resolve));
    }
    if (failure) return Promise.reject(failure);
    started.push(params as (typeof started)[number]);
    return Promise.resolve();
  };
  vi.stubGlobal(
    "AudioContext",
    class {
      readonly audioWorklet = { addModule: () => Promise.resolve() };
      readonly addEventListener = vi.fn();
      readonly resume = () => Promise.resolve();
      readonly suspend = () => Promise.resolve();
      currentTime = 0;
      sampleRate = 48_000;
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        context = this;
      }
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      readonly port: typeof port & { readonly postMessage: (command: PlayerCommand) => void } = {
        postMessage: (command) => commands.push(command),
      };
      readonly connect = vi.fn();
      constructor() {
        ({ port } = this);
      }
    },
  );
  player = new EnginePlayer({ call } as unknown as RpcClient<EngineApi>);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("plays the latest sound when two changes come right after each other", async () => {
  await player.play(session(), 0);
  const changes = [player.update(session("soft")), player.update(session("hard"))];
  // Neither fits what is playing, so playback has to start again.
  for (const answer of answers) answer(false);
  await Promise.all(changes);
  expect(started.at(-1)?.session).toEqual(session("hard"));
});

it("goes on without a break when the engine can apply a change", async () => {
  await player.play(session("soft"), 0);
  const change = player.update(session("soft"));
  answers[0](true);
  await change;
  expect(started).toHaveLength(1);
});

it.each([
  [48_000, 24_000],
  [44_100, 22_050],
])("changes over in time at %i Hz, wherever the old sound has got to", async (rate, half) => {
  await player.play(session("soft"), 10_000);
  context.sampleRate = rate;
  port.onmessage?.({ data: { type: "started", id: 1, contextFrame: 1_000 } });
  context.currentTime = (1_000 + half) / rate;
  expect(player.position).toBe(34_000);

  const change = player.update(session("hard"));
  answers[0](false);
  await change;
  expect(started.at(-1)).toMatchObject({ session: session("hard"), fromFrame: 34_000 });
  expect(commands.at(-1)).toEqual({ type: "start", id: 2, atFrame: 1_000 + half });

  // The song goes on as if nothing had happened.
  port.onmessage?.({ data: { type: "started", id: 2, contextFrame: 1_000 + half } });
  context.currentTime += 0.25;
  expect(player.position).toBe(46_000);
});

it("stops the old sound as well when the new one cannot start", async () => {
  const stopped = vi.fn();
  player.onStopped(stopped);
  await player.play(session("soft"), 10_000);
  port.onmessage?.({ data: { type: "started", id: 1, contextFrame: 0 } });
  context.currentTime = 1;
  const change = player.update(session("broken"));
  failure = new Error("No such effect");
  answers[0](false);
  await expect(change).rejects.toThrow("No such effect");
  expect(player.playing).toBe(false);
  expect(stopped).toHaveBeenCalledExactlyOnceWith(58_000);
  await vi.waitFor(() => {
    expect(commands.at(-1)).toEqual({ type: "stop" });
  });
});

it("says once when the browser cannot set up the audio", async () => {
  vi.stubGlobal("AudioWorkletNode", function () {
    throw new Error("No audio");
  });
  await expect(player.play(session(), 0)).rejects.toThrow("No audio");
  expect(player.playing).toBe(false);
});
