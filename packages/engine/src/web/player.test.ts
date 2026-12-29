import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EnginePlayer } from "./player";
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
let started: RenderSession[];
let player: EnginePlayer;

beforeEach(() => {
  answers = [];
  started = [];
  const call = (method: keyof EngineApi, params: unknown) => {
    if (method === "updatePreview") {
      return new Promise<boolean>((resolve) => answers.push(resolve));
    }
    started.push((params as { session: RenderSession }).session);
    return Promise.resolve();
  };
  vi.stubGlobal(
    "AudioContext",
    class {
      readonly audioWorklet = { addModule: () => Promise.resolve() };
      readonly addEventListener = vi.fn();
      readonly resume = () => Promise.resolve();
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      readonly port = { postMessage: vi.fn() };
      readonly connect = vi.fn();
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
  expect(started.at(-1)).toEqual(session("hard"));
});

it("goes on without a break when the engine can apply a change", async () => {
  await player.play(session("soft"), 0);
  const change = player.update(session("soft"));
  answers[0](true);
  await change;
  expect(started).toHaveLength(1);
});
