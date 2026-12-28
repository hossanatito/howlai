import { beforeEach, describe, expect, it, vi } from "vitest";
import { noise } from "../../testing/signals";
import { InstantPort, QUANTUM, WorkletHarness } from "../../testing/worklet-harness";

const audio = [noise(4_000, 0.5, 1), noise(4_000, 0.5, 2)];
const cut = (from: number, to: number) => audio.map((channel) => channel.slice(from, to));
const silence = (frames: number) => new Float32Array(frames);

let worklet: WorkletHarness;
let stream: InstantPort;

beforeEach(async () => {
  vi.resetModules();
  worklet = await WorkletHarness.load(() => import("./player.worklet.js"));
  stream = open(1);
});

function open(id: number) {
  const port = new InstantPort();
  worklet.send({ type: "open", id, port });
  return port;
}

const chunk = (from: number, to: number, last = false) => ({
  type: "chunk",
  position: from,
  channels: cut(from, to),
  last,
});

describe("player worklet", () => {
  it("is silent until it is started", () => {
    stream.deliver(chunk(0, 1_000));
    expect(worklet.run(2)).toEqual([silence(256), silence(256)]);
  });

  it("plays chunks end to end without changing them", () => {
    stream.deliver(chunk(0, 700));
    stream.deliver(chunk(700, 1_500));
    worklet.send({ type: "start", id: 1, atFrame: null });
    expect(worklet.run(10)).toEqual(cut(0, 1_280));
    expect(worklet.sent).toContainEqual({ type: "started", id: 1, contextFrame: 0 });
  });

  it("waits for the first chunk when it is started early", () => {
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(3);
    stream.deliver(chunk(0, 1_000));
    expect(worklet.run(4)).toEqual(cut(0, 512));
    expect(worklet.sent).toContainEqual({ type: "started", id: 1, contextFrame: 3 * QUANTUM });
  });

  it("starts on the exact frame it is given", () => {
    stream.deliver(chunk(0, 1_000));
    worklet.send({ type: "start", id: 1, atFrame: 200 });
    const [left] = worklet.run(4);
    expect(left).toEqual(Float32Array.of(...silence(200), ...audio[0].slice(0, 312)));
    expect(worklet.sent).toContainEqual({ type: "started", id: 1, contextFrame: 200 });
  });

  it("leaves a gap for a late chunk and stays on the clock after it", () => {
    stream.deliver(chunk(0, 256));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(4);
    stream.deliver(chunk(256, 1_000));
    expect(worklet.run(2)).toEqual(cut(512, 768));
  });

  it("asks for more as it plays", () => {
    stream.deliver(chunk(0, 4_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(16);
    expect(stream.sent).toEqual([
      { type: "played", position: 1_024 },
      { type: "played", position: 2_048 },
    ]);
  });

  it("reports the end once, after the last sample", () => {
    stream.deliver(chunk(0, 300, true));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(2);
    expect(worklet.sent).not.toContainEqual({ type: "ended", id: 1 });
    worklet.run(6);
    expect(
      worklet.sent.filter((message) => (message as { type: string }).type === "ended"),
    ).toEqual([{ type: "ended", id: 1 }]);
    expect(worklet.run(1)).toEqual([silence(128), silence(128)]);
  });

  it("drops the old stream when a new one opens", () => {
    stream.deliver(chunk(0, 4_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(2);
    const next = open(2);
    expect(stream.sent).toContainEqual({ type: "stop" });
    expect(stream.closed).toBe(true);
    next.deliver(chunk(2_000, 3_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    expect(worklet.run(1)).toEqual([silence(128), silence(128)]);
  });

  it("stops at once when asked", () => {
    stream.deliver(chunk(0, 4_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(2);
    worklet.send({ type: "stop" });
    expect(worklet.run(1)).toEqual([silence(128), silence(128)]);
    expect(stream.closed).toBe(true);
  });

  it("plays a mono stream on both sides", () => {
    stream.deliver({ type: "chunk", position: 0, channels: [audio[0].slice(0, 500)], last: false });
    worklet.send({ type: "start", id: 1, atFrame: null });
    expect(worklet.run(1)).toEqual([audio[0].slice(0, 128), audio[0].slice(0, 128)]);
  });
});
