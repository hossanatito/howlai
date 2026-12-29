import { expect, it } from "vitest";
import { arraySource, drain, noise, powerDb, sing } from "../../testing";
import { NO_VOICE, type VoiceAnalysis } from "../voice/analysis";
import { studyVoice } from "../voice/study";
import { SHIFTER_LATENCY_FRAMES, Singer, TakeWindow } from "./pulse-shifter";

const pitch = Float32Array.from(
  { length: 400 },
  (_, hop) => 196 * 2 ** ((0.4 / 12) * Math.sin(2 * Math.PI * 5.5 * hop * 0.005)),
);
const voice = sing(pitch, { breath: 0.002 });
const known = drain(studyVoice(arraySource(voice)));

/** Moves a take by the same number of semitones throughout. The delay is taken off again. */
function shift(
  input: Float32Array,
  semitones: number,
  analysis: VoiceAnalysis,
  blockFrames = 512,
  formant = 0,
): Float32Array {
  const take = new TakeWindow(1, 512);
  const singer = new Singer(take, analysis);
  const curve = new Float32Array(analysis.pitch.length).fill(semitones);
  singer.set({ curve, formant, lateFrames: 0, unsungGain: 1 });
  take.reset(0);
  singer.reset(0);
  const padded = new Float32Array(input.length + SHIFTER_LATENCY_FRAMES);
  padded.set(input);
  const output = new Float32Array(padded.length);
  for (let at = 0; at < padded.length; at += blockFrames) {
    const block = padded.subarray(at, at + blockFrames);
    take.add([block], block.length);
    singer.sing([output.subarray(at, at + blockFrames)], block.length);
  }
  return output.slice(SHIFTER_LATENCY_FRAMES);
}

it("gives back exactly what came in when nothing is shifted", () => {
  expect(shift(voice, 0, known)).toEqual(voice);
  expect(shift(noise(20_000), 0, NO_VOICE)).toEqual(noise(20_000));
});

it.each([-12, -3, 1, 3, 12])("moves a voice by %i semitones", (semitones) => {
  const shifted = drain(studyVoice(arraySource(shift(voice, semitones, known)))).pitch;
  const off = Array.from(shifted.subarray(20, 380), (hz, i) =>
    Math.abs(1_200 * Math.log2(hz / pitch[i + 20]) - 100 * semitones),
  ).sort((a, b) => a - b);
  expect(off[Math.floor(off.length / 2)]).toBeLessThan(5);
  expect(off.at(-1)).toBeLessThan(50);
});

it.each([-1, 1])("keeps the brightness of the voice when moving it by %i", (semitones) => {
  // Breath loses a little over 1 dB where copies of it overlap. More than that would sound dull.
  const change =
    powerDb(shift(voice, semitones, known), 4_000, 12_000) - powerDb(voice, 4_000, 12_000);
  expect(Math.abs(change)).toBeLessThan(1.5);
});

it.each([
  [-3, 1.5],
  [-1, 1],
  [1, 1],
  [3, 1.5],
])("keeps the loudness of the voice when moving it by %i", (semitones, limitDb) => {
  const change = powerDb(shift(voice, semitones, known), 0, 24_000) - powerDb(voice, 0, 24_000);
  expect(Math.abs(change)).toBeLessThan(limitDb);
});

it("puts everything that is not sung back exactly where it was", () => {
  const song = new Float32Array(300);
  song.fill(147, 100, 200);
  const audio = sing(song, { breath: 0.05 });
  const shifted = shift(audio, 5, drain(studyVoice(arraySource(audio))));
  // Up to a pulse and a half before and after the note belong to it.
  const [noteStart, noteEnd] = [100 * 240 - 960, 200 * 240 + 960];
  expect(shifted.subarray(0, noteStart)).toEqual(audio.subarray(0, noteStart));
  expect(shifted.subarray(noteEnd)).toEqual(audio.subarray(noteEnd));
  expect(shifted.subarray(noteStart, noteEnd)).not.toEqual(audio.subarray(noteStart, noteEnd));
});

it("has all it needs in time, even for the deepest and most uneven voice", () => {
  // Gaps as long as the study of a voice ever leaves them, and shorter ones between.
  const pulses = [-240];
  while (pulses[pulses.length - 1] < 48_000) {
    pulses.push(pulses[pulses.length - 1] + (pulses.length % 3 === 0 ? 704 : 896));
  }
  const deep = {
    pitch: new Float32Array(200).fill(60),
    pulses: Float64Array.from(pulses),
    level: new Float32Array(200).fill(-20),
    noise: new Float32Array(0),
  };
  const input = noise(48_000);
  expect(shift(input, 0, deep)).toEqual(input);
  for (const [semitones, formant] of [
    [-12, 0],
    [0.5, 0],
    [12, 0],
    [-12, 12],
    [12, -12],
  ]) {
    const expected = shift(input, semitones, deep, 512, formant);
    expect(shift(input, semitones, deep, 1, formant)).toEqual(expected);
  }
});
