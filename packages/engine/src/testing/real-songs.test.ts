import { describe, expect, it } from "vitest";
import { SAMPLE_RATE } from "../core/constants";
import { studyVoice } from "../core/voice/study";
import { soundsLikeWholeSong } from "../core/tone/whole-song";
import { drain } from "./drain";
import { readRealBeat, realBeats } from "./real-beats";
import { readRealVocal, realVocals } from "./real-vocals";
import { arraySource } from "./sources";

const CHECKED = 60;
const FRAMES = 15 * SAMPLE_RATE;

/** Some of them, from all over the list. */
const pick = <T>(list: readonly T[]) =>
  Array.from({ length: CHECKED }, (_, i) => list[Math.floor((i * list.length) / CHECKED)]);
const startOf = (audio: Float32Array) => audio.slice(0, FRAMES);
const isSong = (audio: Float32Array) => soundsLikeWholeSong(drain(studyVoice(arraySource(audio))));
const shareOfSongs = (all: readonly Float32Array[]) => all.filter(isSong).length / all.length;

const power = (audio: Float32Array) =>
  audio.reduce((sum, value) => sum + value ** 2, 0) / audio.length;

/** A voice over a beat that is as loud, or quieter by some dB. */
function mix(voice: Float32Array, beat: Float32Array, quieterDb: number): Float32Array {
  const gain = Math.sqrt(power(voice) / power(beat)) * 10 ** (-quieterDb / 20);
  return voice.map((value, i) => value + gain * (beat[i] ?? 0));
}

const isReady = realBeats.length > 0 && realVocals.length > 0;

describe.skipIf(!isReady)("whole songs", { timeout: 600_000 }, () => {
  const beats = isReady ? pick(realBeats).map(({ name }) => name) : [];
  const songs = realBeats.flatMap(({ name, group }) => (group === "song" ? [name] : []));
  const voices = isReady ? pick(realVocals) : [];
  const beat = (i: number) => startOf(readRealBeat(beats[i])[0]);
  const voice = (i: number) => startOf(readRealVocal(voices[i]));

  it("are told from voices alone", () => {
    expect(shareOfSongs(voices.map((_, i) => voice(i)))).toBeLessThanOrEqual(0.02);
  });

  it("are noticed without a voice", () => {
    const starts = pick(songs).map((name) => startOf(readRealBeat(name)[0]));
    expect(shareOfSongs(starts)).toBeGreaterThan(0.9);
  });

  it.each([0, 6])("are noticed with a beat %i dB below the voice", (quieterDb) => {
    const mixes = voices.map((_, i) => mix(voice(i), beat(i), quieterDb));
    expect(shareOfSongs(mixes)).toBeGreaterThan(0.9);
  });
});
