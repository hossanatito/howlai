import { describe, expect, it } from "vitest";
import { drain, noise } from "../../testing";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { toHz, type SongKey } from "./melody";
import { studySinging, worstNotes, type PitchReference, type SungNote } from "./singing";

const C_MAJOR: SongKey = { root: 0, scale: "major" };
const HOPS_PER_SECOND = 200;
const SCALE = [60, 62, 64, 65, 67, 65, 64, 62, 60, 64, 67, 64];
const beat: PitchReference = { key: C_MAJOR, cents: 0, isOwn: false };
const alone: PitchReference = { key: C_MAJOR, cents: 0, isOwn: true };

interface Song {
  readonly notes?: readonly number[];
  /** Notes in the song. */
  readonly count?: number;
  /** Seconds for each note, and the rest after it. */
  readonly length?: number;
  /** How far each note is off, in cents, by its place in the song. */
  readonly off?: (place: number) => number;
  /** What else moves the voice, in cents, by the time in the song and in the note. */
  readonly moved?: (seconds: number, inNote: number, place: number) => number;
}

const REST_HOPS = 10;

function sing({
  notes = SCALE,
  count = 40,
  length = 0.6,
  off = () => 0,
  moved = () => 0,
}: Song): Float32Array {
  const hops = Math.round(length * HOPS_PER_SECOND);
  return Float32Array.from({ length: count * (hops + REST_HOPS) }, (_, hop) => {
    const place = Math.floor(hop / (hops + REST_HOPS));
    const inNote = hop % (hops + REST_HOPS);
    if (inNote >= hops) return 0;
    const extra = moved(hop / HOPS_PER_SECOND, inNote / HOPS_PER_SECOND, place);
    return toHz(notes[place % notes.length] + (off(place) + extra) / 100);
  });
}

const study = (pitch: Float32Array, reference = beat) => drain(studySinging(pitch, reference));
/** The places of the notes that were missed, in a song whose notes are as long as here by default. */
const missed = (notes: readonly SungNote[]) =>
  notes.flatMap(({ startFrame, miss }) =>
    miss ? [Math.round(startFrame / VOICE_HOP_FRAMES / (0.6 * HOPS_PER_SECOND + REST_HOPS))] : [],
  );
const vibrato = (seconds: number) => 60 * Math.sin(2 * Math.PI * 5.5 * seconds);

describe("the notes that were missed", () => {
  const mistakes: Partial<Record<number, number>> = { 3: 40, 10: -40, 22: 40, 31: -40 };
  const off = (place: number) => mistakes[place] ?? 0;

  it.each<[string, Song, PitchReference]>([
    ["with a beat", { off }, beat],
    ["alone", { off }, alone],
    ["alone and 30 cents low", { off, moved: () => -30 }, alone],
    ["while sinking", { off, moved: (seconds) => (-100 * seconds) / 60 }, alone],
    ["with vibrato", { off, moved: vibrato }, beat],
    ["alone with vibrato", { off, moved: vibrato }, alone],
    ["in notes of half a second", { off, length: 0.5 }, beat],
  ])("are all found %s", (_, song, reference) => {
    const { notes, hasHeldNotes } = study(sing(song), reference);
    expect(hasHeldNotes).toBe(true);
    expect(notes).toHaveLength(40);
    const misses = notes.flatMap(({ miss }, place) => (miss ? [{ place, ...miss }] : []));
    expect(misses.map(({ place }) => place)).toEqual([3, 10, 22, 31]);
    for (const { place, cents, where } of misses) {
      expect(where).toBe("all");
      expect(Math.abs(cents - off(place))).toBeLessThan(10);
    }
  });

  it("are where they were sung", () => {
    const { notes } = study(sing({ off }));
    const { startFrame, endFrame, miss } = notes[3];
    expect(startFrame).toBe(3 * 130 * VOICE_HOP_FRAMES);
    expect(endFrame).toBe((3 * 130 + 120) * VOICE_HOP_FRAMES);
    expect(miss?.startFrame).toBeGreaterThanOrEqual(startFrame);
    expect(miss?.endFrame).toBeLessThanOrEqual(endFrame);
  });

  it.each([beat, alone])("are none within 15 cents", (reference) => {
    const upAndDown = sing({ off: (place) => (place % 2 ? 15 : -15) });
    expect(missed(study(upAndDown, reference).notes)).toEqual([]);
  });

  it.each([
    [200, 200],
    [600, 200],
    [500, 100],
  ])("are not slides of %d ms over %d cents into a note", (milliseconds, cents) => {
    const moved = (_: number, inNote: number) =>
      -cents * Math.max(0, 1 - inNote / (milliseconds / 1_000));
    const { notes } = study(sing({ length: 1, count: 12, moved }));
    expect(notes.filter(({ miss }) => miss)).toEqual([]);
  });

  it("are not short notes or vibrato", () => {
    const short = sing({ length: 0.2, off: (place) => (place % 3 ? 0 : 40) });
    expect(study(short).notes.filter(({ miss }) => miss)).toEqual([]);
    expect(missed(study(sing({ moved: vibrato })).notes)).toEqual([]);
  });

  it.each([
    ["end", (inNote: number) => inNote >= 0.5],
    ["start", (inNote: number) => inNote < 0.5],
  ] as const)("can be off at the %s only", (where, isOff) => {
    const song = sing({
      count: 12,
      length: 1,
      moved: (_, inNote, place) => (place === 5 && isOff(inNote) ? -50 : 0),
    });
    const { notes } = study(song);
    expect(notes.filter(({ miss }) => miss)).toHaveLength(1);
    expect(notes[5].miss).toMatchObject({ where });
    expect(Math.abs((notes[5].miss?.cents ?? 0) + 45)).toBeLessThan(6);
  });

  it.each([
    [2, 0.5, -45],
    [2, 0.5, -80],
    [3, 0.7, -60],
    [3, 0.7, 60],
    [4, 0.5, -45],
    [4, 1, -45],
    [4, 1, -80],
  ])("can be a note of %d s whose last %d s are %d cents off", (length, last, cents) => {
    const song = sing({
      count: 6,
      length,
      moved: (seconds, inNote, place) =>
        0.5 * vibrato(seconds) + (place === 1 && inNote >= length - last ? cents : 0),
    });
    const { notes } = study(song);
    expect(notes).toHaveLength(6);
    expect(notes.filter(({ miss }) => miss)).toHaveLength(1);
    expect(notes[1]).toMatchObject({ note: 62, miss: { where: "end" } });
    expect(Math.abs((notes[1].miss?.cents ?? 0) - cents)).toBeLessThan(15);
  });

  it("are all of them for somebody 35 cents flat to a beat, and none for the same voice alone", () => {
    const flat = sing({ moved: () => -35 });
    expect(missed(study(flat, beat).notes)).toHaveLength(40);
    expect(missed(study(flat, alone).notes)).toEqual([]);
    // The beat itself can be off.
    expect(missed(study(flat, { ...beat, cents: -35 }).notes)).toEqual([]);
  });

  it("are not those that hit a note outside the key", () => {
    const blue = sing({ off: (place) => (place === 4 ? -100 : 0) });
    const { notes } = study(blue);
    expect(notes[4]).toMatchObject({ note: 66, miss: null });
    expect(missed(notes)).toEqual([]);
  });
});

describe("a note outside the key", () => {
  /** Notes without a breath in between. */
  const onOneBreath = (notes: readonly number[]) =>
    Float32Array.from({ length: notes.length * 140 }, (_, hop) => {
      const swing = 0.3 * Math.sin((2 * Math.PI * 5.5 * hop) / HOPS_PER_SECOND);
      return toHz(notes[Math.floor(hop / 140)] + swing);
    });
  const near = (notes: readonly SungNote[]) =>
    notes.map(({ note, startFrame }) => [
      note,
      Math.round(startFrame / VOICE_HOP_FRAMES / 14) / 10,
    ]);

  it("is a note of its own next to one in the key", () => {
    const { notes } = study(onOneBreath([60, 61, 64, 63, 62]));
    expect(near(notes)).toEqual([
      [60, 0],
      [61, 1],
      [64, 2],
      [63, 3],
      [62, 4],
    ]);
    expect(notes.filter(({ miss }) => miss)).toEqual([]);
  });

  it("can be short, and a little off itself", () => {
    const quick = Float32Array.from({ length: 3 * 70 }, (_, hop) =>
      toHz([60, 60.95, 64][Math.floor(hop / 70)]),
    );
    expect(study(quick).notes.map(({ note, miss }) => [note, miss])).toEqual([
      [60, null],
      [61, null],
      [64, null],
    ]);
  });

  it("is a missed note of the key when it is closer to that", () => {
    const { notes } = study(onOneBreath([60, 61.35, 64]));
    expect(notes[1]).toMatchObject({ note: 62, miss: { where: "all" } });
    expect(Math.abs((notes[1].miss?.cents ?? 0) + 65)).toBeLessThan(8);
  });
});

describe("the notes to begin with", () => {
  it("are those furthest off for longest, in the order of the song", () => {
    const cents = [30, 0, 48, 35, 0, -45, 40, 33, 0, 38];
    const { notes } = study(sing({ count: 10, off: (place) => cents[place] }));
    expect(missed(notes)).toEqual([0, 2, 3, 5, 6, 7, 9]);
    expect(missed(worstNotes(notes, 5))).toEqual([2, 3, 5, 6, 9]);
    expect(worstNotes([], 5)).toEqual([]);
  });
});

describe("a take without much to say", () => {
  it.each<[string, Float32Array]>([
    ["nothing", new Float32Array(0)],
    ["silence", new Float32Array(3_000)],
    ["one short note", Float32Array.from({ length: 400 }, (_, hop) => (hop < 15 ? 220 : 0))],
  ])("has no held notes: %s", (_, pitch) => {
    for (const reference of [beat, alone]) {
      const { line, notes, hasHeldNotes } = study(pitch, reference);
      expect(hasHeldNotes).toBe(false);
      expect(line).toHaveLength(pitch.length);
      expect(notes).toEqual([]);
    }
  });

  it("has no held notes in speech", () => {
    // Every syllable of 100 to 250 ms glides down or up somewhere.
    const random = noise(3_000, 1, 7);
    const pitch: number[] = [];
    for (let i = 0; pitch.length < 60 * HOPS_PER_SECOND; i += 3) {
      const hops = Math.round(35 + 15 * random[i]);
      const [from, by] = [48 + 4 * random[i + 1], -2 + 4 * random[i + 2]];
      for (let hop = 0; hop < hops; hop++) pitch.push(toHz(from + (by * hop) / hops));
      pitch.push(...new Array<number>(8).fill(0));
    }
    expect(study(Float32Array.from(pitch), { ...alone, key: null }).hasHeldNotes).toBe(false);
  });
});

it("shows the voice where it is among the notes of the song", () => {
  const { line } = study(sing({ moved: () => -35 }), { ...beat, cents: -35 });
  expect(line[50]).toBeCloseTo(60, 3);
  expect(line[125]).toBe(0);
});

it("has every note over three octaves", () => {
  const scale = [48, 52, 55, 60, 64, 67, 72, 76, 79, 84];
  const { notes } = study(sing({ notes: scale, count: 10 }));
  expect(notes.map(({ note }) => note)).toEqual(scale);
});

it("never works for long at a time", () => {
  const song = sing({ count: 920, moved: vibrato });
  const stepsOf = () => {
    const steps = studySinging(song, alone);
    const times: number[] = [];
    for (let isDone = false; !isDone;) {
      const start = performance.now();
      isDone = steps.next().done === true;
      times.push(performance.now() - start);
    }
    return times;
  };
  // Whatever else the machine does can make one run slow, but hardly the same step twice.
  const [first, second] = [stepsOf(), stepsOf()];
  expect(Math.max(...first.map((time, i) => Math.min(time, second[i])))).toBeLessThan(50);
});
