import { describe, expect, it } from "vitest";
import { amplitudeAt, arraySource, drain, renderSong, sing, testGain, use } from "../../testing";
import type { AudioBlock } from "../audio";
import type { ParamValues } from "../params";
import { studyVoice } from "../voice/study";
import { toHz, type SongKey } from "./melody";
import { tuningFor, tuningNear, withSongTuning } from "./song-tuning";

const HOPS = 300;
const A_MINOR: SongKey = { root: 9, scale: "minor" };
const B_FLAT_MINOR: SongKey = { root: 10, scale: "minor" };

/** A voice that holds one note, given as a MIDI note with a fraction, after an effect. */
async function held(note: number, params: ParamValues): Promise<AudioBlock> {
  const vocal = arraySource(sing(new Float32Array(HOPS).fill(toHz(note))));
  return renderSong({
    vocal,
    voice: drain(studyVoice(vocal)),
    modules: [use("pitch", { speedMs: 0, ...params })],
  });
}

/** What is sung in the middle of the sound, as a MIDI note with a fraction. */
function heardNote(sound: Float32Array): number {
  const { pitch } = drain(studyVoice(arraySource(sound)));
  return 69 + 12 * Math.log2(pitch[HOPS >> 1] / 440);
}

describe("tuning to a beat that is off", () => {
  it("sounds the same to the last bit at concert pitch", async () => {
    const params = { root: "A", scale: "minor", harmony1: "third above" };
    expect(await held(60.3, { ...params, tuningCents: 0 })).toEqual(await held(60.3, params));
  });

  it.each([-85, -52, -20, 30, 48])(
    "brings a voice to the notes of a beat %i cents off",
    async (cents) => {
      for (const note of [57, 57.3, 59.6]) {
        const [sound] = await held(note, { tuningCents: cents });
        const steps = heardNote(sound) - cents / 100;
        expect(Math.abs(steps - Math.round(steps)), `from ${note}`).toBeLessThan(0.03);
        expect(Math.abs(steps + cents / 100 - note)).toBeLessThan(0.56);
      }
    },
  );

  it("moves the harmonies with it", async () => {
    const params = { root: "A", scale: "minor", harmony1: "third above", harmony1Side: -100 };
    const [left, right] = await held(57.1, { ...params, tuningCents: 30 });
    // The singer is in the middle, so only the harmony is left.
    const harmony = left.map((value, i) => value - right[i]);
    expect(Math.abs(heardNote(harmony) - 60.3)).toBeLessThan(0.03);
  });

  it("moves a robot and its buzz with it", async () => {
    const [sound] = await held(57.4, { robot: true, robotNote: "A", buzz: 100, tuningCents: 30 });
    expect(Math.abs(heardNote(sound) - 57.3)).toBeLessThan(0.03);
    const steady = sound.subarray(24_000, 48_000);
    expect(amplitudeAt(toHz(57.3), steady)).toBeGreaterThan(5 * amplitudeAt(toHz(57), steady));
  });
});

describe("the tuning for a key", () => {
  const heard = { likelyKey: A_MINOR, tuningCents: 48 };

  it.each<[string, SongKey | null, number]>([
    ["A minor", A_MINOR, 48],
    ["B♭ minor", B_FLAT_MINOR, -52],
    ["D♭ major", { root: 1, scale: "major" }, -52],
    ["C major", { root: 0, scale: "major" }, 48],
    ["D minor", { root: 2, scale: "minor" }, 48],
    ["E minor", { root: 4, scale: "minor" }, 48],
    ["F minor", { root: 5, scale: "minor" }, -52],
    ["no key", null, 48],
  ])("of a beat 48 cents above A minor, seen from %s", (_, key, expected) => {
    expect(tuningFor(key, heard)).toBe(expected);
  });

  it("goes the other way for a beat that is too low", () => {
    expect(tuningFor({ root: 8, scale: "minor" }, { likelyKey: A_MINOR, tuningCents: -48 })).toBe(
      52,
    );
  });

  it("leaves a beat alone that is clearly nearer to its own key", () => {
    expect(tuningFor(B_FLAT_MINOR, { likelyKey: A_MINOR, tuningCents: 35 })).toBe(35);
  });
});

describe("the tuning for a key that was heard in the singing", () => {
  it.each([
    ["a beat between two notes, and a key above it", 48, -50, -52],
    ["a beat between two notes, and a key below it", 48, 45, 48],
    ["a beat between two notes that is too low", -47, 45, 53],
    ["a singer who is a little higher than the beat", 30, -50, -70],
    ["a beat at concert pitch, whatever the singer does", 0, -50, 0],
  ])("goes to the notes of the beat that are nearest: %s", (_, beat, sung, expected) => {
    expect(tuningNear(beat, sung)).toBe(expected);
  });
});

describe("withSongTuning", () => {
  const heard = { key: A_MINOR, isPicked: false, tuningCents: 30 };

  it("gives the key and the tuning to the effects that need them", () => {
    const modules = [use("pitch", { speedMs: 0 }), use(testGain.type, { gainDb: 3 })];
    expect(withSongTuning(modules, heard)).toEqual([
      use("pitch", { speedMs: 0, root: "A", scale: "minor", tuningCents: 30 }),
      modules[1],
    ]);
  });

  it("asks for the nearest note when the song has no key", () => {
    const keyed = withSongTuning([use("pitch")], heard);
    const [{ params }] = withSongTuning(keyed, { ...heard, key: null, tuningCents: 0 });
    expect(params).toMatchObject({ root: "nearest", tuningCents: 0 });
  });

  it("keeps a robot on the note that was sung most, unless the key was picked", () => {
    const robot = [use("pitch", { robot: true })];
    expect(withSongTuning(robot, heard)[0].params).toMatchObject({
      root: "nearest",
      tuningCents: 30,
    });
    expect(withSongTuning(robot, { ...heard, isPicked: true })[0].params).toMatchObject({
      root: "A",
    });
  });
});
