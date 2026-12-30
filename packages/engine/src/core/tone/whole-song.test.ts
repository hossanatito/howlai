import { expect, it } from "vitest";
import { arraySource, drain, madeBeat, noise, sing } from "../../testing";
import { studyVoice } from "../voice/study";
import { soundsLikeWholeSong } from "./whole-song";

const HOP = 240;
/** Ten seconds: phrases of a second and a half, and half a second of rest after each. */
const pitch = Float32Array.from({ length: 2_000 }, (_, hop) =>
  hop % 400 < 300 ? 220 * 2 ** (Math.round(hop / 90) / 12) : 0,
);
const voice = sing(pitch, { breath: 0.002 });
const beatOptions = { key: { root: 9, scale: "minor" }, tempo: 100 } as const;
const beat = madeBeat("pop", 12, beatOptions)[0].slice(0, voice.length);
const drums = madeBeat("pop", 12, { ...beatOptions, drumsOnly: true })[0].slice(0, voice.length);

const isSong = (audio: Float32Array) => soundsLikeWholeSong(drain(studyVoice(arraySource(audio))));
const power = (audio: Float32Array) => audio.reduce((sum, value) => sum + value ** 2, 0);

it("lets a voice pass", () => {
  expect(isSong(voice)).toBe(false);
});

it("lets a voice pass that rests for long in a noisy room", () => {
  const room = noise(4 * voice.length, 0.004);
  room.subarray(HOP * 100, HOP * 100 + voice.length).forEach((_, i, part) => (part[i] += voice[i]));
  expect(isSong(room)).toBe(false);
});

it("notices a voice over a beat", () => {
  const even = Math.sqrt(power(voice) / power(beat));
  for (const gain of [even, even / 2, 2 * even]) {
    expect(isSong(voice.map((value, i) => value + gain * beat[i])), `${gain}`).toBe(true);
  }
});

it("notices a beat alone", () => {
  expect(isSong(beat)).toBe(true);
  expect(isSong(drums)).toBe(true);
});

it("notices a bass, which nobody could sing", () => {
  const phrases = (hz: number) => sing(pitch.map((sung) => (sung > 0 ? hz : 0)));
  expect(isSong(phrases(67))).toBe(true);
  expect(isSong(phrases(90))).toBe(false);
});

it("says nothing about silence", () => {
  expect(isSong(new Float32Array(48_000))).toBe(false);
  expect(isSong(new Float32Array(0))).toBe(false);
});
