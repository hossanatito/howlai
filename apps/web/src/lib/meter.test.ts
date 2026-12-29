import { expect, it } from "vitest";
import { MeterFall } from "./meter";

const gainOf = (decibels: number) => 10 ** (decibels / 20);

it("shows −48 dB at the bottom and full scale at the top", () => {
  const levelOf = (peak: number) => {
    const meter = new MeterFall();
    meter.hit(peak, 0);
    return meter.at(0).level;
  };
  expect(levelOf(1)).toBe(1);
  expect(levelOf(gainOf(-24))).toBeCloseTo(0.5, 5);
  expect(levelOf(gainOf(-48))).toBeCloseTo(0, 5);
  expect([levelOf(0), levelOf(gainOf(-60)), levelOf(1.5)]).toEqual([0, 0, 1]);
});

it("jumps up at once and falls by 24 dB a second", () => {
  const meter = new MeterFall();
  meter.hit(gainOf(-12), 1_000);
  expect(meter.at(1_000).level).toBeCloseTo(0.75, 5);
  // Something quieter does not hold it up.
  meter.hit(gainOf(-40), 1_100);
  expect(meter.at(1_500).level).toBeCloseTo(0.5, 5);
  meter.hit(gainOf(-6), 1_600);
  expect(meter.at(1_600).level).toBeCloseTo(0.875, 5);
  expect(meter.at(9_000)).toEqual({ level: 0, top: 0 });
});

it("holds the top for a second, then lets it fall as well", () => {
  const meter = new MeterFall();
  meter.hit(1, 0);
  meter.hit(gainOf(-24), 900);
  expect(meter.at(1_000)).toEqual({ level: expect.closeTo(0.5, 1) as number, top: 1 });
  expect(meter.at(1_500).top).toBeCloseTo(0.75, 5);
  // The top is never below the level.
  meter.hit(gainOf(-3), 1_500);
  expect(meter.at(1_500).top).toBe(meter.at(1_500).level);
});
