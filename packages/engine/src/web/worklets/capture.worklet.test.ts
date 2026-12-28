import { beforeEach, describe, expect, it, vi } from "vitest";
import { noise } from "../../testing/signals";
import { QUANTUM, WorkletHarness } from "../../testing/worklet-harness";
import type { CaptureEvent } from "../capture-protocol";

const voice = noise(10_000, 0.5, 1);
let worklet: WorkletHarness;

/** Feeds the voice in step with the clock, so sample `n` arrives on context frame `n`. */
const sing = () => [voice.slice(worklet.currentFrame, worklet.currentFrame + QUANTUM)];

const events = () => worklet.sent as CaptureEvent[];
const recorded = () =>
  Float32Array.from(
    events().flatMap((event) => (event.type === "audio" ? [...event.channels[0]] : [])),
  );
const endings = () => events().filter(({ type }) => type === "ended");

beforeEach(async () => {
  vi.resetModules();
  worklet = await WorkletHarness.load(() => import("./capture.worklet.js"));
});

describe("capture worklet", () => {
  it("reports the level without recording anything", () => {
    worklet.run(20, sing);
    const levels = events().filter((event) => event.type === "level");
    expect(levels.length).toBeGreaterThan(0);
    expect(levels[0].peak).toBeGreaterThan(0.4);
    expect(recorded()).toHaveLength(0);
  });

  it("records from the exact frame it is given until it is stopped", () => {
    worklet.send({ type: "record", atFrame: 200, maxFrames: 100_000 });
    worklet.run(40, sing);
    worklet.send({ type: "stop", reason: "stopped" });
    expect(recorded()).toEqual(voice.slice(200, 40 * QUANTUM));
    expect(endings()).toEqual([{ type: "ended", reason: "stopped" }]);
    worklet.run(20, sing);
    expect(recorded()).toHaveLength(40 * QUANTUM - 200);
  });

  it("averages channels", () => {
    worklet.send({ type: "record", atFrame: 0, maxFrames: 100_000 });
    worklet.run(1, () => [new Float32Array(128).fill(0.5), new Float32Array(128).fill(-0.25)]);
    worklet.send({ type: "stop", reason: "stopped" });
    expect(recorded()).toEqual(new Float32Array(128).fill(0.125));
  });

  it("keeps time with silence while the microphone gives nothing", () => {
    worklet.send({ type: "record", atFrame: 0, maxFrames: 100_000 });
    worklet.run(2, sing);
    worklet.run(3);
    worklet.run(1, sing);
    worklet.send({ type: "stop", reason: "stopped" });
    const expected = voice.slice(0, 6 * QUANTUM).fill(0, 2 * QUANTUM, 5 * QUANTUM);
    expect(recorded()).toEqual(expected);
  });

  it("does not mind when the browser reports an old frame for a step", () => {
    worklet.send({ type: "record", atFrame: 0, maxFrames: 100_000 });
    worklet.run(3, sing);
    const heard = sing();
    worklet.currentFrame -= QUANTUM;
    worklet.run(1, () => heard);
    worklet.currentFrame += QUANTUM;
    worklet.run(6, sing);
    worklet.send({ type: "stop", reason: "stopped" });
    expect(recorded()).toEqual(voice.slice(0, 10 * QUANTUM));
  });

  it("stays in time when the browser skips some steps", () => {
    worklet.send({ type: "record", atFrame: 0, maxFrames: 100_000 });
    worklet.run(3, sing);
    worklet.currentFrame += 2 * QUANTUM;
    worklet.run(5, sing);
    worklet.send({ type: "stop", reason: "stopped" });
    const expected = voice.slice(0, 10 * QUANTUM).fill(0, 3 * QUANTUM, 5 * QUANTUM);
    expect(recorded()).toEqual(expected);
  });

  it("still records, and in time, when told to start too late", () => {
    worklet.run(4, sing);
    worklet.send({ type: "record", atFrame: 300, maxFrames: 100_000 });
    worklet.run(6, sing);
    worklet.send({ type: "stop", reason: "stopped" });
    const expected = voice.slice(300, 10 * QUANTUM).fill(0, 0, 4 * QUANTUM - 300);
    expect(recorded()).toEqual(expected);
  });

  it("stops at the limit even while making up for skipped steps", () => {
    worklet.send({ type: "record", atFrame: 0, maxFrames: 4 * QUANTUM });
    worklet.run(2, sing);
    worklet.currentFrame += 10 * QUANTUM;
    worklet.run(2, sing);
    expect(recorded()).toHaveLength(4 * QUANTUM);
    expect(endings()).toEqual([{ type: "ended", reason: "limit" }]);
  });

  it("stops by itself at the limit", () => {
    worklet.send({ type: "record", atFrame: 50, maxFrames: 1_000 });
    worklet.run(20, sing);
    expect(recorded()).toEqual(voice.slice(50, 1_050));
    expect(endings()).toEqual([{ type: "ended", reason: "limit" }]);
    worklet.send({ type: "stop", reason: "stopped" });
    expect(endings()).toHaveLength(1);
  });

  it("ends cleanly when stopped before it began", () => {
    worklet.send({ type: "record", atFrame: 5_000, maxFrames: 1_000 });
    worklet.run(2, sing);
    worklet.send({ type: "stop", reason: "stopped" });
    expect(recorded()).toHaveLength(0);
    expect(endings()).toHaveLength(1);
  });
});
