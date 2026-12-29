import { describe, expect, it } from "vitest";
import { impulse, noise } from "../../testing/signals";
import { designFilter, FilterRun, type FilterSettings } from "./filter";

const RATE = 48_000;
type Complex = readonly [re: number, im: number];

const sizeOf = ([re, im]: Complex) => Math.hypot(re, im);
const inDb = (gain: number) => 20 * Math.log10(gain);

/** c0 + c1 · s + c2 · s², where s is on the imaginary axis at `r` times the filter's frequency. */
const at = (r: number, c0: number, c1: number, c2: number) => sizeOf([c0 - c2 * r * r, c1 * r]);

/** What the filter does to a tone according to the textbook, in dB. */
function analogueDb({ shape, hz, db = 0, q = Math.SQRT1_2 }: FilterSettings, toneHz: number) {
  const r = toneHz / hz;
  const a = 10 ** (db / 40);
  const slope = Math.sqrt(a) / q;
  switch (shape) {
    case "lowCut":
      return inDb(at(r, 0, 0, 1) / at(r, 1, 1 / q, 1));
    case "highCut":
      return inDb(1 / at(r, 1, 1 / q, 1));
    case "bell":
      return inDb(at(r, 1, a / q, 1) / at(r, 1, 1 / (a * q), 1));
    case "lowShelf":
      return inDb((a * at(r, a, slope, 1)) / at(r, 1, slope, a));
    case "highShelf":
      return inDb((a * at(r, 1, slope, a)) / at(r, a, slope, 1));
  }
}

/** What the filter really does to a tone, in dB. */
function digitalDb(settings: FilterSettings, toneHz: number) {
  const { b0, b1, b2, a1, a2 } = designFilter(settings);
  const w = (2 * Math.PI * toneHz) / RATE;
  const response = (c0: number, c1: number, c2: number) =>
    sizeOf([c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w), c1 * Math.sin(w) + c2 * Math.sin(2 * w)]);
  return inDb(response(b0, b1, b2) / response(1, a1, a2));
}

const boostAndCut = (settings: FilterSettings) => [
  { ...settings, db: 12 },
  { ...settings, db: -12 },
];
const bands: FilterSettings[] = [
  { shape: "lowCut", hz: 20 },
  { shape: "lowCut", hz: 400 },
  ...boostAndCut({ shape: "lowShelf", hz: 50 }),
  ...boostAndCut({ shape: "lowShelf", hz: 600 }),
  ...boostAndCut({ shape: "highShelf", hz: 1_500 }),
  ...boostAndCut({ shape: "highShelf", hz: 10_000 }),
  ...[100, 6_000].flatMap((hz) => [0.7, 8].flatMap((q) => boostAndCut({ shape: "bell", hz, q }))),
];

describe("the design of a filter", () => {
  it.each(bands)("follows the analogue curve within 0.5 dB up to 16 kHz: %o", (settings) => {
    let worst = 0;
    for (let hz = 20; hz <= 16_000; hz *= 1.02) {
      const difference = digitalDb(settings, hz) - analogueDb(settings, hz);
      worst = Math.max(worst, Math.abs(difference));
    }
    expect(worst).toBeLessThan(0.5);
  });

  it.each([1_000, 2_000, 16_000])("cuts the highs from %i Hz like the analogue one", (hz) => {
    const settings: FilterSettings = { shape: "highCut", hz };
    for (let tone = 20; tone <= 16_000; tone *= 1.02) {
      const expected = analogueDb(settings, tone);
      // Further down, nobody can hear the difference.
      if (expected < -30) break;
      expect(Math.abs(digitalDb(settings, tone) - expected)).toBeLessThan(0.5);
    }
  });
});

describe("a running filter", () => {
  it("does what it was designed to do", () => {
    const settings: FilterSettings = { shape: "bell", hz: 1_000, db: 6, q: 2 };
    const filter = new FilterRun(designFilter(settings));
    const ringing = impulse(9_600).map((sample) => filter.next(sample));
    for (const hz of [100, 900, 1_000, 5_000]) {
      const w = (2 * Math.PI * hz) / RATE;
      const re = ringing.reduce((sum, value, i) => sum + value * Math.cos(w * i), 0);
      const im = ringing.reduce((sum, value, i) => sum + value * Math.sin(w * i), 0);
      expect(inDb(Math.hypot(re, im))).toBeCloseTo(digitalDb(settings, hz), 3);
    }
  });

  it("undoes a boost with the same cut", () => {
    const [boost, cut] = [9, -9].map(
      (db) => new FilterRun(designFilter({ shape: "bell", hz: 1_000, db, q: 1 })),
    );
    for (const sample of noise(48_000)) {
      expect(Math.abs(cut.next(boost.next(sample)) - sample)).toBeLessThan(1e-6);
    }
  });

  it("starts afresh after a reset, and comes to rest in silence", () => {
    const filter = new FilterRun(designFilter({ shape: "lowCut", hz: 400 }));
    const input = noise(4_800);
    const first = input.map((sample) => filter.next(sample));
    filter.reset();
    expect(input.map((sample) => filter.next(sample))).toEqual(first);
    for (let i = 0; i < 48_000; i++) filter.next(0);
    expect(filter.next(0)).toBe(0);
  });
});
