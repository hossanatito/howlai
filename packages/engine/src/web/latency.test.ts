import { expect, it } from "vitest";
import { outputLatencySeconds } from "./latency";

it.each([
  ["the measured output delay", { baseLatency: 0.01, outputLatency: 0.05 }, 0.05],
  ["the base delay when nothing is measured yet", { baseLatency: 0.01, outputLatency: 0 }, 0.01],
  ["the base delay on browsers that measure nothing", { baseLatency: 0.01 }, 0.01],
  ["zero on browsers that report nothing at all", {}, 0],
])("uses %s", (_, context, expected) => {
  expect(outputLatencySeconds(context)).toBe(expected);
});
