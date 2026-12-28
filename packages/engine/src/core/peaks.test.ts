import { expect, it } from "vitest";
import { createBlock } from "./audio";
import { FRAMES_PER_PEAK } from "./constants";
import { PeakBuilder } from "./peaks";

it("keeps the loudest sample of each stretch, across channels and block edges", () => {
  const [left, right] = createBlock(2, FRAMES_PER_PEAK * 2 + 10);
  left[5] = -0.75;
  right[FRAMES_PER_PEAK + 3] = 0.5;
  left[FRAMES_PER_PEAK * 2 + 9] = 0.25;

  const builder = new PeakBuilder();
  for (let start = 0; start < left.length; start += 700) {
    const block = [left, right].map((channel) => channel.subarray(start, start + 700));
    builder.add(block, block[0].length);
  }
  expect([...builder.finish()]).toEqual([0.75, 0.5, 0.25]);
});

it("has no peaks for no audio", () => {
  expect(new PeakBuilder().finish()).toHaveLength(0);
});
