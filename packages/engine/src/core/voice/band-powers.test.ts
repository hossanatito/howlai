import { expect, it } from "vitest";
import { noise, sine } from "../../testing";
import { BandPowers, thirdOctaves } from "./band-powers";

const hz = thirdOctaves(100, 21);

it("names third octaves", () => {
  expect(hz[3]).toBeCloseTo(200);
  expect(hz[20]).toBeCloseTo(10_159, 0);
});

it("finds a tone in its band, as strong as it is", () => {
  const bands = new BandPowers(hz, 2_048);
  for (const band of [6, 12, 20]) {
    bands.read(sine(hz[band], 2_048, 0.5));
    expect(bands.powers[band], `${hz[band]} Hz`).toBeCloseTo(0.125, 2);
    expect(bands.powers[band - 3]).toBeLessThan(1e-4);
  }
});

it("finds even noise in every band, in proportion to its width", () => {
  const bands = new BandPowers(hz, 1_024);
  const total = new Float64Array(hz.length);
  const hiss = noise(1_024 * 400, 0.5);
  for (let at = 0; at < hiss.length; at += 1_024) {
    bands.read(hiss.subarray(at, at + 1_024));
    bands.powers.forEach((power, band) => (total[band] += power / 400));
  }
  // A third of an octave is 23.2 % as wide as its middle is high.
  total.forEach((power, band) => {
    const expected = ((0.25 / 3) * 0.2316 * hz[band]) / 24_000;
    expect(Math.abs(10 * Math.log10(power / expected)), `${hz[band]} Hz`).toBeLessThan(1);
  });
});
