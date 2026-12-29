import { expect, it } from "vitest";
import { noise, sine } from "../../testing/signals";
import { VOICE_HOP_FRAMES } from "./analysis";
import { HopLevels } from "./hop-levels";

function measure(audio: Float32Array, blockFrames = 1_000): Float32Array {
  const levels = new HopLevels();
  for (let from = 0; from < audio.length; from += blockFrames) {
    const block = audio.subarray(from, from + blockFrames);
    levels.add(block, block.length);
  }
  return levels.finish();
}

it("measures every hop, down to silence", () => {
  const audio = new Float32Array(4 * VOICE_HOP_FRAMES);
  audio.set(sine(1_000, VOICE_HOP_FRAMES, 1), 0);
  audio.set(sine(1_000, VOICE_HOP_FRAMES, 0.01), VOICE_HOP_FRAMES);
  const levels = measure(audio);
  expect(levels).toHaveLength(4);
  expect(levels[0]).toBeCloseTo(-3.01, 1);
  expect(levels[1]).toBeCloseTo(-43.01, 1);
  expect(levels[2]).toBe(-120);
});

it("measures the end of a take by what there is of it", () => {
  const levels = measure(new Float32Array(VOICE_HOP_FRAMES + 60).fill(0.1));
  expect(levels).toHaveLength(2);
  expect(levels[1]).toBeCloseTo(-20, 4);
});

it("does not depend on how the audio comes in", () => {
  const audio = noise(10_000);
  expect(measure(audio, 1)).toEqual(measure(audio));
  expect(measure(audio, 10_000)).toEqual(measure(audio));
});
