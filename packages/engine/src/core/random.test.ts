import { expect, it } from "vitest";
import { randomAt } from "./random";

it("is spread evenly, with nothing in common between neighbours", () => {
  const values = Array.from({ length: 100_000 }, (_, i) => randomAt(i - 50_000));
  const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
  expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
  expect(Math.abs(mean(values))).toBeLessThan(0.01);
  // The mean square of numbers spread evenly from -1 to 1 is a third.
  expect(mean(values.map((value) => value ** 2))).toBeCloseTo(1 / 3, 2);
  for (const distance of [1, 2, 128]) {
    const products = values.slice(distance).map((value, i) => value * values[i]);
    expect(Math.abs(mean(products))).toBeLessThan(0.01);
  }
});

it("is always the same for the same index", () => {
  expect(randomAt(-7)).toBe(randomAt(-7));
  expect(randomAt(-7)).not.toBe(randomAt(7));
});
