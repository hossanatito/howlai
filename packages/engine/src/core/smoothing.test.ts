import { expect, it } from "vitest";
import { settle, shareFor, SmoothedValue, SmoothedValues } from "./smoothing";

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

it("ends a value that has faded away at 0", () => {
  expect([1e-21, -1e-21].map(settle).every((value) => value === 0)).toBe(true);
  expect([1e-19, -0.5].map(settle)).toEqual([1e-19, -0.5]);
});

it("knows how fast to go to be 63% there in time", () => {
  let value = 0;
  for (let i = 0; i < 480; i++) value += (1 - value) * shareFor(10);
  expect(value).toBeCloseTo(0.632, 3);
});

it("moves several values in straight lines", () => {
  const values = new SmoothedValues(2, 4);
  values.setTargets([1, -2]);
  const steps = Array.from({ length: 5 }, () => Array.from(values.next()));
  expect(steps).toEqual([
    [0.25, -0.5],
    [0.5, -1],
    [0.75, -1.5],
    [1, -2],
    [1, -2],
  ]);
  values.setTargets([0, 0]);
  values.snap();
  expect(Array.from(values.next())).toEqual([0, 0]);
});
