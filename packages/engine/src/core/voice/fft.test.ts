import { expect, it } from "vitest";
import { noise } from "../../testing";
import { FFT_SIZE, transform } from "./fft";

it("turns a signal into its spectrum", () => {
  const real = Float64Array.from(noise(FFT_SIZE, 1, 1));
  const imaginary = Float64Array.from(noise(FFT_SIZE, 1, 2));
  const [inputReal, inputImaginary] = [real.slice(), imaginary.slice()];

  transform(real, imaginary);

  for (const bin of [0, 1, 37, 512, 1_023]) {
    let [expectedReal, expectedImaginary] = [0, 0];
    for (let i = 0; i < FFT_SIZE; i++) {
      const angle = (-2 * Math.PI * bin * i) / FFT_SIZE;
      expectedReal += inputReal[i] * Math.cos(angle) - inputImaginary[i] * Math.sin(angle);
      expectedImaginary += inputReal[i] * Math.sin(angle) + inputImaginary[i] * Math.cos(angle);
    }
    expect(real[bin]).toBeCloseTo(expectedReal, 8);
    expect(imaginary[bin]).toBeCloseTo(expectedImaginary, 8);
  }
});
