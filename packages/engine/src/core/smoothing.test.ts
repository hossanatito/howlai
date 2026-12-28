import { expect, it } from "vitest";
import { SmoothedValue } from "./smoothing";

it("moves to a new target in equal steps", () => {
  const value = new SmoothedValue(0, 4);
  value.setTarget(1);
  expect([value.next(), value.next(), value.next(), value.next(), value.next()]).toEqual([
    0.25, 0.5, 0.75, 1, 1,
  ]);
});

it("turns towards a newer target from where it is", () => {
  const value = new SmoothedValue(0, 2);
  value.setTarget(1);
  value.next();
  value.setTarget(0);
  expect([value.next(), value.next()]).toEqual([0.25, 0]);
});

it("does not restart a ramp when the target is unchanged", () => {
  const value = new SmoothedValue(0, 2);
  value.setTarget(1);
  value.next();
  value.setTarget(1);
  expect(value.next()).toBe(1);
});

it("jumps to its target on snap", () => {
  const value = new SmoothedValue(0, 100);
  value.setTarget(1);
  value.snap();
  expect(value.settled).toBe(true);
  expect(value.next()).toBe(1);
});
