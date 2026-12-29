import { beforeEach, describe, expect, it, vi } from "vitest";
import { noise } from "../../testing/signals";
import { InstantPort, QUANTUM, WorkletHarness } from "../../testing/worklet-harness";

const audio = [noise(8_000, 0.5, 1), noise(8_000, 0.5, 2)];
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

  it("does not mind when the browser reports an old frame for a step", () => {
    stream.deliver(chunk(0, 2_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    const before = worklet.run(3);
    worklet.currentFrame -= QUANTUM;
    const during = worklet.run(1);
    worklet.currentFrame += QUANTUM;
    const after = worklet.run(4);
    const heard = before.map((channel, c) => [...channel, ...during[c], ...after[c]]);
    expect(heard).toEqual(cut(0, 8 * QUANTUM).map((channel) => [...channel]));
  });

  it("stays on the clock when the browser skips some steps", () => {
    stream.deliver(chunk(0, 2_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(3);
    worklet.currentFrame += 2 * QUANTUM;
    expect(worklet.run(2)).toEqual(cut(5 * QUANTUM, 7 * QUANTUM));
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

  it("forgets a stream that was never heard when a new one opens", () => {
    stream.deliver(chunk(0, 4_000));
    const next = open(2);
    expect(stream.sent).toEqual([{ type: "stop" }]);
    expect(stream.closed).toBe(true);
    next.deliver(chunk(2_000, 3_000));
    worklet.send({ type: "start", id: 1, atFrame: null });
    expect(worklet.run(1)).toEqual([silence(128), silence(128)]);
  });

  it("fades out quickly when asked to stop", () => {
    stream.deliver(steady(0, 4_000, 0.5));
    worklet.send({ type: "start", id: 1, atFrame: null });
    worklet.run(2);
    worklet.send({ type: "stop" });
    expect(stream.sent.at(-1)).toEqual({ type: "stop" });
    expect(stream.closed).toBe(true);
    const [left] = worklet.run(8);
    expect(largestStep([0.5, ...left])).toBeLessThan(0.002);
    // 10 ms, rounded up to the next step.
    expect(left.subarray(512)).toEqual(silence(512));
  });

  describe("levels", () => {
    const levels = () =>
      worklet.sent.filter((event) => (event as { type: string }).type === "level") as {
        id: number;
        peak: number;
      }[];

    it("are the loudest sample of what was played, on either side", () => {
      stream.deliver({
        type: "chunk",
        position: 0,
        channels: [new Float32Array(4_096).fill(0.1), new Float32Array(4_096).fill(-0.6, 1_024)],
        last: false,
      });
      worklet.send({ type: "start", id: 1, atFrame: null });
      worklet.run(16);
      expect(levels()).toEqual([
        { type: "level", id: 1, peak: Math.fround(0.1) },
        { type: "level", id: 1, peak: Math.fround(0.6) },
      ]);
    });

    it("are not there while nothing plays", () => {
      worklet.run(32);
      stream.deliver(chunk(0, 1_000));
      worklet.run(32);
      worklet.send({ type: "start", id: 1, atFrame: null });
      worklet.send({ type: "stop" });
      worklet.run(32);
      expect(levels()).toEqual([]);
    });

    it("go on while one stream takes over from another", () => {
      const loud = (last = false) => ({
        type: "chunk",
        position: 0,
        channels: [new Float32Array(9_600).fill(0.5)],
        last,
      });
      stream.deliver(loud());
      worklet.send({ type: "start", id: 1, atFrame: null });
      worklet.run(8);
      const next = open(2);
      worklet.send({ type: "start", id: 2, atFrame: null });
      worklet.run(8);
      next.deliver(loud());
      worklet.run(16);
      expect(levels().map(({ id }) => id)).toEqual([1, 2, 2, 2]);
      for (const { peak } of levels()) expect(peak).toBeCloseTo(0.5, 5);
    });
  });

  it("plays a mono stream on both sides", () => {
    stream.deliver({ type: "chunk", position: 0, channels: [audio[0].slice(0, 500)], last: false });
    worklet.send({ type: "start", id: 1, atFrame: null });
    expect(worklet.run(1)).toEqual([audio[0].slice(0, 128), audio[0].slice(0, 128)]);
  });

  describe("changing over to another stream", () => {
    beforeEach(() => {
      stream.deliver(chunk(0, 4_000));
      worklet.send({ type: "start", id: 1, atFrame: null });
      worklet.run(4);
    });

    it("goes on with the old one until the new one is ready", () => {
      const next = open(2);
      expect(worklet.run(2)).toEqual(cut(512, 768));
      next.deliver(chunk(0, 8_000));
      expect(worklet.run(2)).toEqual(cut(768, 1_024));
      expect(stream.closed).toBe(false);
      worklet.send({ type: "start", id: 2, atFrame: null });
      worklet.run(1);
      expect(stream.sent.at(-1)).toEqual({ type: "stop" });
      expect(stream.closed).toBe(true);
      expect(worklet.sent.at(-1)).toEqual({ type: "started", id: 2, contextFrame: 1_024 });
      worklet.run(3);
      expect(worklet.run(2)).toEqual(cut(512, 768));
    });

    it("cannot be heard when both play the same at the same time", () => {
      const next = open(2);
      // It begins with frame 512 of the song, and is only ready after that has been played.
      const [before] = worklet.run(2);
      next.deliver({ ...chunk(512, 8_000), position: 0 });
      worklet.send({ type: "start", id: 2, atFrame: 512 });
      const [after] = worklet.run(8);
      [...before, ...after].forEach((value, i) => {
        expect(value).toBeCloseTo(audio[0][512 + i], 6);
      });
      expect(stream.closed).toBe(true);
    });

    it("takes over in time, also in the middle of a step", () => {
      const next = open(2);
      next.deliver({ ...chunk(1_000, 8_000), position: 0 });
      worklet.send({ type: "start", id: 2, atFrame: 1_000 });
      const [left] = worklet.run(3);
      expect(stream.closed).toBe(false);
      const [after] = worklet.run(8);
      expect(stream.closed).toBe(true);
      [...left, ...after].forEach((value, i) => {
        expect(value).toBeCloseTo(audio[0][512 + i], 6);
      });
    });

    it("does not wait for a late one if the old one has run dry", () => {
      const next = open(2);
      next.deliver(chunk(0, 200));
      worklet.send({ type: "start", id: 2, atFrame: 0 });
      worklet.run(27);
      expect(stream.closed).toBe(false);
      worklet.run(1);
      expect(stream.closed).toBe(true);
    });

    it("lets a new one that is late catch up first", () => {
      const next = open(2);
      next.deliver(chunk(0, 200));
      worklet.send({ type: "start", id: 2, atFrame: 0 });
      expect(worklet.run(4)).toEqual(cut(512, 1_024));
      expect(next.sent).toContainEqual({ type: "played", position: 1_024 });
      expect(stream.closed).toBe(false);
      next.deliver(chunk(200, 8_000));
      worklet.run(1);
      expect(stream.closed).toBe(true);
    });

    it("lets a late one build up a reserve before it takes over", () => {
      stream.deliver(steady(4_000, 48_000, 0.5));
      const next = open(2);
      next.deliver(steady(0, 4_000, 0.5));
      // Late by almost all that it has.
      worklet.send({ type: "start", id: 2, atFrame: 512 - 3_600 });
      worklet.run(1);
      expect(stream.closed).toBe(false);
      next.deliver(steady(4_000, 12_000, 0.5));
      worklet.run(1);
      expect(stream.closed).toBe(true);
    });

    it("does not make a change wait for a reserve for ever", () => {
      stream.deliver(steady(4_000, 48_000, 0.5));
      const next = open(2);
      worklet.send({ type: "start", id: 2, atFrame: 512 });
      // The engine never gets further ahead than this.
      let played = 0;
      const keepUp = (quanta: number) => {
        for (const until = played + quanta * QUANTUM; played < until; played += QUANTUM) {
          next.deliver(steady(played, played + 4 * QUANTUM, 0.1));
          worklet.run(1);
        }
      };
      keepUp(180);
      expect(stream.closed).toBe(false);
      keepUp(20);
      expect(stream.closed).toBe(true);
    });

    it("ends if the new one is over by then", () => {
      const next = open(2);
      next.deliver(chunk(0, 200, true));
      worklet.send({ type: "start", id: 2, atFrame: 0 });
      worklet.run(1);
      expect(worklet.sent.at(-1)).toEqual({ type: "ended", id: 2 });
      worklet.run(4);
      expect(worklet.run(1)).toEqual([silence(128), silence(128)]);
    });

    it("stops both when asked to", () => {
      const next = open(2);
      worklet.send({ type: "stop" });
      expect([stream.closed, next.closed]).toEqual([true, true]);
      worklet.run(4);
      expect(worklet.run(1)).toEqual([silence(128), silence(128)]);
    });

    it("never jumps, however fast the changes come", () => {
      const output: number[] = [];
      const run = (quanta: number) => output.push(...worklet.run(quanta)[0]);
      let port = open(2);
      port.deliver(steady(0, 8_000, 0.5));
      worklet.send({ type: "start", id: 2, atFrame: null });
      worklet.run(4);
      run(1);
      for (const [index, value] of [-0.5, 0.25, 0.5].entries()) {
        port = open(3 + index);
        port.deliver(steady(0, 8_000, value));
        worklet.send({ type: "start", id: 3 + index, atFrame: null });
        run(2);
      }
      run(4);
      expect(largestStep(output)).toBeLessThan(0.005);
      expect(output.at(-1)).toBe(0.5);
    });
  });
});

/** A chunk that holds one value, so that any jump can be seen. */
function steady(from: number, to: number, value: number) {
  const channel = new Float32Array(to - from).fill(value);
  return { type: "chunk", position: from, channels: [channel, channel], last: false };
}

function largestStep(signal: ArrayLike<number>): number {
  let largest = 0;
  for (let i = 1; i < signal.length; i++) {
    largest = Math.max(largest, Math.abs(signal[i] - signal[i - 1]));
  }
  return largest;
}
