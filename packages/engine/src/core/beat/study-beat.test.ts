import { describe, expect, it } from "vitest";
import {
  arraySource,
  madeBeat,
  noise,
  sing,
  type BeatStyle,
  type MadeBeatOptions,
} from "../../testing";
import { SAMPLE_RATE } from "../constants";
import { hasSameNotes } from "../pitch/melody";
import { isSureOfTuning, studyBeat, type BeatStudy } from "./study-beat";

const A_MINOR = { root: 9, scale: "minor" } as const;
const UNKNOWN = { key: null, tempo: null, tuningCents: 0, firstBeatFrame: 0 };

function study(...channels: Float32Array[]): BeatStudy {
  const steps = studyBeat(arraySource(...channels));
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

const studyMade = (style: BeatStyle, seconds: number, options: Partial<MadeBeatOptions> = {}) =>
  study(...madeBeat(style, seconds, { key: A_MINOR, tempo: 104, ...options }));

describe("a study of a beat", () => {
  it("knows the key, the tempo and the pitch", () => {
    const { key, tempo, tuningCents, sureness } = studyMade("pop", 20, { cents: 30 });
    expect(key).toEqual(A_MINOR);
    expect(tempo).toBeCloseTo(104, 1);
    expect(Math.abs(tuningCents - 30)).toBeLessThanOrEqual(2);
    for (const sure of Object.values(sureness)) {
      expect(sure).toBeGreaterThan(0);
      expect(sure).toBeLessThanOrEqual(1);
    }
  });

  it("keeps concert pitch for a beat that is hardly off", () => {
    expect(studyMade("pop", 16, { cents: 6 }).tuningCents).toBe(0);
  });

  it("does not take the ring of drums for a pitch", () => {
    const isSure = (key: BeatStudy["key"], tuning: number) =>
      isSureOfTuning({ key, sureness: { tuning } });
    expect(isSure(null, 0.295)).toBe(false);
    expect(isSure(null, 0.31)).toBe(true);
    expect(isSure(A_MINOR, 0.05)).toBe(false);
    expect(isSure(A_MINOR, 0.06)).toBe(true);
  });

  it("does not know the tempo of a short loop, but its key", () => {
    expect(studyMade("pop", 5)).toMatchObject({ key: A_MINOR, tempo: null });
  });

  it("tells the likeliest key of a beat between two notes, sure or not", () => {
    // Two of these keys are too close to call.
    const keys = [0, 2, 4, 6, 8].map((root) => ({ root, scale: "minor" }) as const);
    const studies = keys.map((key) => studyMade("afrobeats", 12, { key, cents: 46 }));
    expect(studies.some(({ key }) => key === null)).toBe(true);
    studies.forEach(({ likelyKey, tuningCents }, i) => {
      // A beat half-way between two notes has two names.
      const by = Math.round((46 - tuningCents) / 100);
      const made = { ...keys[i], root: (keys[i].root + by + 12) % 12 };
      expect(hasSameNotes(likelyKey, made), `key ${keys[i].root}`).toBe(true);
    });
  });

  it("is not sure of silence, of noise and of a single frame", () => {
    expect(study(new Float32Array(1))).toMatchObject(UNKNOWN);
    expect(study(new Float32Array(15 * SAMPLE_RATE))).toMatchObject(UNKNOWN);
    expect(study(noise(15 * SAMPLE_RATE))).toMatchObject(UNKNOWN);
  });

  it("copes with a voice alone", () => {
    const voice = sing(new Float32Array(2_200).fill(220));
    expect(study(voice, voice).tempo).toBeNull();
  });

  it("never works for long without a break, so that playback goes on", { timeout: 60_000 }, () => {
    const minute = madeBeat("pop", 60, { key: A_MINOR, tempo: 104 })[0];
    const song = new Float32Array(8 * minute.length);
    for (let i = 0; i < 8; i++) song.set(minute, i * minute.length);
    const timed = () => {
      const steps = studyBeat(arraySource(song));
      const times: number[] = [];
      for (let isDone = false; !isDone;) {
        const start = performance.now();
        isDone = steps.next().done === true;
        times.push(performance.now() - start);
      }
      return times;
    };
    // A step is only slow by itself if it is slow both times.
    const [first, second] = [timed(), timed()];
    const slowest = Math.max(...first.map((time, i) => Math.min(time, second[i])));
    // Playback is 160 ms ahead.
    expect(slowest).toBeLessThan(60);
  });

  it("tells how far it is, and never goes back", () => {
    const beat = madeBeat("pop", 12, { key: A_MINOR, tempo: 104 });
    const progress = [...studyBeat(arraySource(...beat))];
    expect(progress.length).toBeGreaterThanOrEqual(12 * 4);
    expect(progress).toEqual(progress.toSorted((a, b) => a - b));
    expect(progress[0]).toBeGreaterThan(0);
    expect(progress.at(-1)).toBe(1);
  });
});
