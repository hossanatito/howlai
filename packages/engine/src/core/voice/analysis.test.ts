import { expect, it } from "vitest";
import { atLevel, decodeVoice, encodeVoice, type VoiceAnalysis } from "./analysis";

const voice: VoiceAnalysis = {
  pitch: Float32Array.of(0, 220.5, 221),
  pulses: Float64Array.of(-240, 0, 218.25, 960),
  level: Float32Array.of(-60.5, -20, -21),
  noise: Float32Array.of(0.5, 0.25),
  breaths: Uint32Array.of(1, 3),
};

it("can be stored and read back", () => {
  expect(decodeVoice(encodeVoice(voice))).toEqual(voice);
});

it("can be stored without a known noise", () => {
  const quiet = { ...voice, noise: new Float32Array(0) };
  expect(decodeVoice(encodeVoice(quiet))).toEqual(quiet);
});

it("can be stored without a breath", () => {
  const breathless = { ...voice, breaths: new Uint32Array(0) };
  expect(decodeVoice(encodeVoice(breathless))).toEqual(breathless);
});

it("knows the noise at another level", () => {
  expect(atLevel(voice, 2)).toEqual({ ...voice, noise: Float32Array.of(2, 1) });
});

it("reads from the middle of a larger buffer", () => {
  const bytes = encodeVoice(voice);
  const larger = new Uint8Array(bytes.length + 3);
  larger.set(bytes, 3);
  expect(decodeVoice(larger.subarray(3))).toEqual(voice);
});

it("rejects files it cannot trust", () => {
  const bytes = encodeVoice(voice);
  const newer = bytes.slice();
  newer[0]++;
  const older = bytes.slice();
  older[0]--;
  expect(decodeVoice(older)).toBeNull();
  expect(decodeVoice(bytes.subarray(0, -1))).toBeNull();
  expect(decodeVoice(newer)).toBeNull();
  expect(decodeVoice(new Uint8Array(0))).toBeNull();
});
