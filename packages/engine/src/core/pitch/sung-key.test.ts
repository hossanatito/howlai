import { describe, expect, it } from "vitest";
import { arraySource, drain, isSong, noise, readRealVocal, realVocals } from "../../testing";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { studyVoice } from "../voice/study";
import { SAMPLE_RATE } from "../constants";
import { hasSameNotes, SCALES, toHz, toNote, type SongKey } from "./melody";
import { tuningNear } from "./song-tuning";
import { findSungKey } from "./sung-key";

const A_MINOR: SongKey = { root: 9, scale: "minor" };
const HOPS_PER_SECOND = SAMPLE_RATE / VOICE_HOP_FRAMES;

/** Sings notes of half a second each, with vibrato, and a short breath after every fourth. */
function tune(notes: readonly number[], cents = 0): Float32Array {
  const hops = HOPS_PER_SECOND / 2;
  return Float32Array.from({ length: notes.length * hops }, (_, hop) => {
    const place = Math.floor(hop / hops);
    if (place % 4 === 3 && hop % hops > 0.8 * hops) return 0;
    const vibrato = 0.4 * Math.sin((2 * Math.PI * 5.5 * hop) / HOPS_PER_SECOND);
    return toHz(notes[place] + vibrato + cents / 100);
  });
}

/** A melody by its steps in the scale, that begins and ends at home. */
function melodyIn({ root, scale }: SongKey): number[] {
  const steps = [0, 2, 4, 2, 5, 4, 3, 2, 4, 0, 1, 2, 3, 1, 6, 0, 0, 4, 2, 0, 3, 4, 1, 0];
  return steps.map((step) => 48 + root + SCALES[scale][step]);
}

/** Slides through every word, which starts high and ends low, and never holds a note. */
function speech(seconds: number): Float32Array {
  const hopsPerWord = 70;
  const starts = noise(seconds, 1, 3);
  return Float32Array.from({ length: seconds * HOPS_PER_SECOND }, (_, hop) => {
    const word = Math.floor(hop / hopsPerWord);
    const way = (hop % hopsPerWord) / hopsPerWord;
    return way > 0.85 ? 0 : toHz(50 + 2 * starts[word % seconds] - 5 * way);
  });
}

describe("the key of a singer", () => {
  it.each<[string, SongKey]>([
    ["C major", { root: 0, scale: "major" }],
    ["A minor", { root: 9, scale: "minor" }],
    ["F♯ major", { root: 6, scale: "major" }],
    ["E♭ minor", { root: 3, scale: "minor" }],
  ])("is heard in a tune in %s, in tune or not", (_, key) => {
    for (const cents of [0, 30, -45]) {
      const heard = drain(findSungKey(tune(melodyIn(key), cents)));
      expect(heard && hasSameNotes(heard.key, key), `${cents} cents off`).toBe(true);
      expect(Math.abs((heard?.cents ?? 99) - cents), `${cents} cents off`).toBeLessThanOrEqual(5);
    }
  });

  it("leads to the notes of the beat that the singer is on, wherever that lies", () => {
    for (const beatCents of [-48, -40, -30, -15, 15, 30, 36, 40, 48]) {
      for (const slip of [-10, 0, 10]) {
        const sung = drain(findSungKey(tune(melodyIn(A_MINOR), beatCents + slip)));
        if (!sung) throw new Error("not heard");
        // The key and the tuning may have changed names, but only both together.
        const by = Math.round((beatCents - tuningNear(beatCents, sung.cents)) / 100);
        const played = { ...A_MINOR, root: (A_MINOR.root + by + 12) % 12 };
        expect(hasSameNotes(sung.key, played), `${beatCents} and ${slip} cents`).toBe(true);
      }
    }
  });

  it.each<[string, Float32Array]>([
    ["nothing", new Float32Array(0)],
    ["silence", new Float32Array(3_000)],
    ["one note", tune(Array<number>(24).fill(60))],
    ["three notes", tune(Array.from({ length: 24 }, (_, i) => 60 + 2 * (i % 3)))],
    ["a few seconds", tune(melodyIn({ root: 0, scale: "major" }).slice(0, 8))],
    ["speech", speech(20)],
  ])("is unknown in %s", (_, pitch) => {
    expect(drain(findSungKey(pitch))).toBeNull();
  });

  it("is found in under 2 seconds for a vocal of ten minutes", () => {
    const song = tune(
      Array.from({ length: 50 }, () => melodyIn({ root: 2, scale: "major" })).flat(),
    );
    const start = performance.now();
    expect(drain(findSungKey(song))).toMatchObject({ key: { root: 2, scale: "major" } });
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

/** The root of the major key that a song or scale in VocalSet is written in. */
function writtenRoot(name: string): number {
  if (name.includes("caro")) return name.includes("f3_caro_straight") ? 5 : 2;
  return /dona|scales_f/.test(name) ? 5 : 0;
}

/** How far the voice is above concert pitch on average, in semitones from −0.5 to 0.5. */
function tuningOf(pitch: Float32Array): number {
  const turns = Array.from(
    pitch.filter((hz) => hz > 0),
    (hz) => 2 * Math.PI * toNote(hz),
  );
  const sum = (part: (turn: number) => number) => turns.reduce((all, turn) => all + part(turn), 0);
  return Math.atan2(sum(Math.sin), sum(Math.cos)) / (2 * Math.PI);
}

/**
 * Whether this is the key that was sung. Without a beat to hold on to, a singer can be half a
 * semitone below the written key, and then the one below it is just as right.
 */
function isSungKey(key: SongKey, name: string, pitch: Float32Array): boolean {
  const written = writtenRoot(name);
  return [-1, 0, 1].some(
    (by) =>
      hasSameNotes(key, { root: (written + by + 12) % 12, scale: "major" }) &&
      Math.abs(by + tuningOf(pitch)) < 0.8,
  );
}

it.skipIf(realVocals.length === 0)("hears the key of real singing", { timeout: 120_000 }, () => {
  const clips = realVocals.filter((name) => isSong(name) || name.includes("scales"));
  const sure = clips.flatMap((name) => {
    const { pitch } = drain(studyVoice(arraySource(readRealVocal(name))));
    const key = drain(findSungKey(pitch))?.key;
    return key ? [{ name, key, isRight: isSungKey(key, name, pitch) }] : [];
  });
  const right = sure.filter(({ isRight }) => isRight);
  console.info("sung keys", { clips: clips.length, sure: sure.length, right: right.length });
  expect(sure.length / clips.length).toBeGreaterThanOrEqual(0.75);
  expect(right.length / sure.length).toBeGreaterThanOrEqual(0.88);
});
