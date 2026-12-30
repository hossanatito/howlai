import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EnginePlayer } from "./player";
import type { PlayerCommand, PlayerEvent } from "./player-protocol";
import type { EngineApi, PreviewSettings, RenderSession } from "./protocol";
import type { RpcClient } from "./rpc";

const session = (...types: string[]): RenderSession => ({
  vocal: null,
  beat: null,
  mix: {
    vocalOffsetFrames: 0,
    beatGainDb: 0,
    beatMuted: false,
    duckDb: 0,
    vocalTrimDb: 0,
    vocalTone: null,
  },
  modules: types.map((type) => ({ type, bypass: false, params: {} })),
});

/** Answers to `updatePreview`, in the order of the calls. */
let answers: ((isApplied: boolean) => void)[];
let updates: PreviewSettings[];
let started: {
  readonly session: RenderSession;
  readonly fromFrame: number;
  readonly toFrame: number | null;
  readonly hearsOriginal: boolean;
}[];
/** Makes the engine fail to start. */
let failure: Error | null;
/** What the audio thread has been told, and a way to speak for it. */
let commands: PlayerCommand[];
let port: { onmessage?: (event: { data: PlayerEvent }) => void };
let context: { currentTime: number; sampleRate: number };
let player: EnginePlayer;

beforeEach(() => {
  answers = [];
  updates = [];
  started = [];
  failure = null;
  commands = [];
  const call = (method: keyof EngineApi, params: unknown) => {
    if (method === "updatePreview") {
      updates.push(params as PreviewSettings);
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
      readonly close = () => Promise.resolve();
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
  answers[0](false);
  await Promise.all(changes);
  expect(started.at(-1)?.session).toEqual(session("hard"));
});

it("sends one change at a time and skips those that were overtaken", async () => {
  await player.play(session("soft"), 0);
  const change = (duckDb: number) => {
    const { mix, ...rest } = session("soft");
    return player.update({ ...rest, mix: { ...mix, duckDb } });
  };
  // As fast as a finger moves a slider.
  const changes = Array.from({ length: 50 }, (_, i) => change(i));
  expect(updates.map(({ mix }) => mix.duckDb)).toEqual([0]);
  answers[0](true);
  await vi.waitFor(() => {
    expect(updates.map(({ mix }) => mix.duckDb)).toEqual([0, 49]);
  });
  answers[1](true);
  await Promise.all(changes);
  expect(updates).toHaveLength(2);
  expect(started).toHaveLength(1);
});

it("starts anew once when several changes in a row need that", async () => {
  await player.play(session("soft"), 0);
  const changes = ["hard", "harder", "hardest"].map((type) => player.update(session(type)));
  answers[0](false);
  await Promise.all(changes);
  expect(started.map(({ session: { modules } }) => modules[0].type)).toEqual(["soft", "hardest"]);
  expect(updates).toHaveLength(1);
});

it("applies a change that comes while playback is only just starting", async () => {
  const playing = player.play(session("soft"), 0);
  const change = player.update(session("hard"));
  await playing;
  answers.at(0)?.(true);
  await change;
  // Whether it is part of the start or follows it does not matter.
  const settings = [...started.map(({ session: { modules } }) => modules), updates.at(-1)?.modules];
  expect(settings.filter(Boolean).at(-1)).toEqual(session("hard").modules);
  expect(started).toHaveLength(1);
});

it("forgets changes that were waiting when it is paused", async () => {
  await player.play(session("soft"), 0);
  const changes = [player.update(session("hard")), player.update(session("harder"))];
  player.pause();
  answers[0](false);
  await Promise.all(changes);
  expect(updates).toHaveLength(1);
  expect(started).toHaveLength(1);
});

it("asks for the original, and still does after a restart", async () => {
  await player.play(session("soft"), 0);
  expect(started[0].hearsOriginal).toBe(false);
  const compare = player.hearOriginal(true);
  expect(updates.at(-1)).toMatchObject({ modules: session("soft").modules, hearsOriginal: true });
  answers[0](true);
  await compare;

  const change = player.update(session("hard"));
  answers[1](false);
  await change;
  expect(started.at(-1)).toMatchObject({ session: session("hard"), hearsOriginal: true });
});

it("starts with the original when that was asked for before", async () => {
  await player.hearOriginal(true);
  await player.play(session("soft"), 0);
  expect(updates).toHaveLength(0);
  expect(started[0].hearsOriginal).toBe(true);
});

it("passes on how loud it is, and that it went silent", async () => {
  const levels: number[] = [];
  const stopListening = player.onLevel((peak) => levels.push(peak));
  await player.play(session(), 0);
  port.onmessage?.({ data: { type: "level", id: 1, peak: 0.5 } });
  player.pause();
  // It was on its way when playback stopped.
  port.onmessage?.({ data: { type: "level", id: 1, peak: 0.4 } });
  expect(levels).toEqual([0.5, 0]);
  stopListening();
  await player.play(session(), 0);
  player.pause();
  expect(levels).toHaveLength(2);
});

it("goes on without a break when the engine can apply a change", async () => {
  await player.play(session("soft"), 0);
  const change = player.update(session("soft"));
  answers[0](true);
  await change;
  expect(started).toHaveLength(1);
});

it.each([48_000, 44_100])("changes over a moment later, in time, at %i Hz", async (rate) => {
  await player.play(session("soft"), 10_000);
  context.sampleRate = rate;
  port.onmessage?.({ data: { type: "started", id: 1, contextFrame: 1_000 } });
  context.currentTime = 1_000 / rate + 0.5;
  expect(player.position).toBe(34_000);

  const change = player.update(session("hard"));
  answers[0](false);
  await change;
  expect(started.at(-1)).toMatchObject({ session: session("hard"), fromFrame: 38_800 });
  const atFrame = 1_000 + 0.6 * rate;
  expect(commands.at(-1)).toEqual({ type: "start", id: 2, atFrame });

  // The song goes on as if nothing had happened.
  port.onmessage?.({ data: { type: "started", id: 2, contextFrame: atFrame } });
  context.currentTime += 0.25;
  expect(player.position).toBe(46_000);
});

it("still ends where it was asked to after a change that starts it anew", async () => {
  await player.play(session("soft"), 10_000, 90_000);
  port.onmessage?.({ data: { type: "started", id: 1, contextFrame: 0 } });
  context.currentTime = 0.5;
  const change = player.update(session("hard"));
  answers[0](false);
  await change;
  expect(started.map(({ toFrame }) => toFrame)).toEqual([90_000, 90_000]);
  await player.play(session("hard"), 0);
  expect(started.at(-1)?.toFrame).toBeNull();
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

it("tries again after the audio could not be set up", async () => {
  const Node = globalThis.AudioWorkletNode;
  vi.stubGlobal("AudioWorkletNode", function () {
    throw new Error("No audio");
  });
  await expect(player.play(session(), 0)).rejects.toThrow("No audio");
  vi.stubGlobal("AudioWorkletNode", Node);
  await player.play(session("soft"), 0);
  expect(player.playing).toBe(true);
  expect(started).toHaveLength(1);
});
