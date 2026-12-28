import { expect, it } from "vitest";
import { formatTime } from "./format";

it.each([
  [0, "0:00"],
  [48_000 * 59.99, "0:59"],
  [48_000 * 60, "1:00"],
  [48_000 * 600, "10:00"],
])("formats %d frames as %s", (frames, text) => {
  expect(formatTime(frames)).toBe(text);
});
