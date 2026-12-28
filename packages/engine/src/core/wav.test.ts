import { describe, expect, it } from "vitest";
import { createWavHeader, encodePcm24, WAV_HEADER_BYTES } from "./wav";

/** Reads 24-bit samples back the way any WAV reader does. */
function decode(bytes: Uint8Array): number[] {
  const samples: number[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const value = bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16);
    samples.push(((value << 8) >> 8) / 2 ** 23);
  }
  return samples;
}

describe("encodePcm24", () => {
  it("keeps every 24-bit value exactly", () => {
    const integers = [0, 1, -1, 255, -256, 65_536, 8_388_607, -8_388_608, 1_234_567];
    const input = Float32Array.from(integers, (value) => value / 2 ** 23);
    const bytes = new Uint8Array(input.length * 3);
    expect(encodePcm24([input], input.length, bytes)).toBe(0);
    expect(decode(bytes)).toEqual([...input]);
  });

  it("limits samples beyond full scale and counts them", () => {
    const bytes = new Uint8Array(9);
    expect(encodePcm24([Float32Array.of(1.5, -1.5, 0.5)], 3, bytes)).toBe(2);
    expect(decode(bytes)).toEqual([(2 ** 23 - 1) / 2 ** 23, -1, 0.5]);
  });

  it("does not count exactly full scale as clipped", () => {
    expect(encodePcm24([Float32Array.of(1, -1)], 2, new Uint8Array(6))).toBe(0);
  });

  it("interleaves channels", () => {
    const bytes = new Uint8Array(12);
    encodePcm24([Float32Array.of(0.25, 0.5), Float32Array.of(-0.25, -0.5)], 2, bytes);
    expect(decode(bytes)).toEqual([0.25, -0.25, 0.5, -0.5]);
  });
});

describe("createWavHeader", () => {
  it.each([
    [
      1,
      "52494646 54000000 57415645 666d7420 10000000 01000100 80bb0000 80320200 03001800 64617461 30000000",
    ],
    [
      2,
      "52494646 84000000 57415645 666d7420 10000000 01000200 80bb0000 00650400 06001800 64617461 60000000",
    ],
  ])("describes 16 frames of %i-channel audio", (channels, hex) => {
    const header = createWavHeader({ sampleRate: 48_000, channels, frames: 16 });
    expect(header).toHaveLength(WAV_HEADER_BYTES);
    expect(Buffer.from(header).toString("hex")).toBe(hex.replaceAll(" ", ""));
  });

  it("counts the padding byte that an odd amount of audio needs", () => {
    const header = createWavHeader({ sampleRate: 48_000, channels: 1, frames: 1 });
    const view = new DataView(header.buffer);
    expect(view.getUint32(40, true)).toBe(3);
    expect(view.getUint32(4, true)).toBe(40);
  });
});
