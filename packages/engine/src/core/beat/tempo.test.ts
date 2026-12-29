import { describe, expect, it } from "vitest";
import { BEAT_STYLES, drain, madeBeat, noise, sine, type BeatStyle } from "../../testing";
import { SAMPLE_RATE } from "../constants";
import { OnsetListener } from "./onsets";
import { findFirstBeat, findTempo } from "./tempo";

const key = { root: 9, scale: "minor" } as const;

function onsetsOf(sound: Float32Array, blockFrames = 12_000): Float32Array {
  const listener = new OnsetListener();
  for (let at = 0; at < sound.length; at += blockFrames) {
    const block = sound.subarray(at, at + blockFrames);
    listener.add(block);
  }
  return listener.finish();
}

const tempoOf = (sound: Float32Array) => drain(findTempo(onsetsOf(sound)));
const firstBeatOf = (sound: Float32Array, tempo: number) =>
  drain(findFirstBeat(onsetsOf(sound), tempo));

const beat = (style: BeatStyle, seconds: number, tempo: number) =>
  madeBeat(style, seconds, { key, tempo })[0];

function joined(...parts: Float32Array[]): Float32Array {
  const whole = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** How far off a tempo is, as a share, if half and double count as right. */
const errorOf = (heard: number, tempo: number) =>
  Math.min(...[0.5, 1, 2].map((octave) => Math.abs(heard / (tempo * octave) - 1)));

describe("the tempo of a beat", () => {
  const beats = BEAT_STYLES.flatMap((style) =>
    [60, 75, 92.5, 104, 128, 150, 180].map((tempo) => [style, tempo] as const),
  );
  it.each(beats)("is heard in %s at %d", (style, tempo) => {
    const heard = tempoOf(beat(style, 20, tempo));
    expect(heard?.isSure).toBe(true);
    expect(errorOf(heard?.tempo ?? 0, tempo)).toBeLessThan(5e-4);
  });

  it("fits the last beat as well as the first", { timeout: 30_000 }, () => {
    const seconds = 300;
    const heard = tempoOf(beat("pop", seconds, 103.7));
    expect(errorOf(heard?.tempo ?? 0, 103.7) * seconds).toBeLessThan(0.02);
  });

  it("is not sure when it changes on the way", () => {
    const sound = joined(beat("pop", 60, 125), beat("pop", 60, 128));
    expect(tempoOf(sound)?.isSure).toBe(false);
  });

  it("is unknown for a note that is held", () => {
    expect(tempoOf(sine(220, 15 * SAMPLE_RATE))).toBeNull();
  });

  it("is not sure in noise", () => {
    expect(tempoOf(noise(30 * SAMPLE_RATE))?.isSure).toBe(false);
  });

  it("is unknown in silence, and in less than 10 seconds", () => {
    expect(tempoOf(new Float32Array(30 * SAMPLE_RATE))).toBeNull();
    expect(tempoOf(beat("pop", 9.9, 104))).toBeNull();
    expect(tempoOf(new Float32Array(1))).toBeNull();
  });
});

it.each(["pop", "trap", "amapiano"] as const)("knows where the beats of %s fall", (style) => {
  const tempo = 104;
  const beatFrames = (60 / tempo) * SAMPLE_RATE;
  for (const milliseconds of [0, 100, 333]) {
    const wait = new Float32Array((milliseconds * SAMPLE_RATE) / 1_000);
    const { frame } = firstBeatOf(joined(wait, beat(style, 20, tempo)), tempo);
    expect(frame).toBeGreaterThanOrEqual(0);
    expect(frame).toBeLessThan(beatFrames);
    const off = (frame - wait.length + 1.5 * beatFrames) % beatFrames;
    expect(Math.abs(off - beatFrames / 2), `after ${milliseconds} ms`).toBeLessThan(480);
  }
});

it("does not depend on how the sound comes in", () => {
  const sound = beat("afrobeats", 12, 104);
  expect(onsetsOf(sound, 128)).toEqual(onsetsOf(sound, 12_000));
});
