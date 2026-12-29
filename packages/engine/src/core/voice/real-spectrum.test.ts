import { expect, it } from "vitest";
import { noise } from "../../testing";
import { BANDS, RealSpectrum, SPECTRUM_FRAMES } from "./real-spectrum";

it("finds a tone in its band", () => {
  const spectrum = new RealSpectrum();
  const band = 37;
  const tone = Float64Array.from({ length: SPECTRUM_FRAMES }, (_, i) =>
    Math.cos((2 * Math.PI * band * i) / SPECTRUM_FRAMES + 0.4),
  );
  spectrum.analyse(tone);
  expect(spectrum.real).toHaveLength(BANDS);
  expect(spectrum.real[band]).toBeCloseTo((SPECTRUM_FRAMES / 2) * Math.cos(0.4), 6);
  expect(spectrum.imaginary[band]).toBeCloseTo((SPECTRUM_FRAMES / 2) * Math.sin(0.4), 6);
  spectrum.real[band] = 0;
  spectrum.imaginary[band] = 0;
  for (const part of [spectrum.real, spectrum.imaginary]) {
    expect(Math.max(...part.map(Math.abs))).toBeLessThan(1e-9);
  }
});

it("gives back what it analysed", () => {
  const spectrum = new RealSpectrum();
  const samples = Float64Array.from(noise(SPECTRUM_FRAMES, 1));
  const output = new Float64Array(SPECTRUM_FRAMES);
  spectrum.analyse(samples);
  spectrum.synthesise(output);
  output.forEach((value, i) => {
    expect(Math.abs(value - samples[i])).toBeLessThan(1e-9);
  });
});
