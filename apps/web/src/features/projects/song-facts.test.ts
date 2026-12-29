import { withParam, type BeatStudy, type SongKey } from "@howlsai/engine";
import { describe, expect, it } from "vitest";
import { asset, UNSURE } from "../studio/fakes";
import {
  completeProject,
  createProject,
  toRenderSession,
  withBeat,
  withBeatStudy,
  withEdit,
  withoutBeat,
  withPickedKey,
  withPickedTempo,
  withSungKey,
  withTake,
  withUploadedVocal,
  type Project,
} from "./project";
import {
  heardKey,
  isUnsureOfKey,
  pitchReference,
  songKey,
  songTempo,
  songTuning,
  usesTempo,
} from "./song-facts";

const A_MINOR: SongKey = { root: 9, scale: "minor" };
const C_MAJOR: SongKey = { root: 0, scale: "major" };
const B_FLAT_MINOR: SongKey = { root: 10, scale: "minor" };
const F_MINOR: SongKey = { root: 5, scale: "minor" };
const SUNG_F_MINOR = { key: F_MINOR, cents: 0 };

const study = (changes: Partial<BeatStudy>): BeatStudy => ({ ...UNSURE, ...changes });
const SURE_OF_PITCH = { ...UNSURE.sureness, tuning: 0.8 };
const beat = (id: string) => ({ ...asset(id, 96_000, 2), name: id });
const blank = createProject(1_000);
/** A sound with tuning and an echo, a vocal, and a beat that nobody has listened to. */
const song = withBeat(
  withUploadedVocal({ ...blank, presetId: "afro-snap" }, asset("vocal"), "Song.wav"),
  beat("beat"),
);
const heard = withSungKey(
  withBeatStudy(song, "beat", study({ key: A_MINOR, tempo: 104 })),
  "vocal",
  SUNG_F_MINOR,
);

/** What reaches the engine for one kind of effect. */
const paramsOf = (project: Project, type: string) =>
  toRenderSession(project, true).modules.find((module) => module.type === type)?.params;

describe("the key of a song", () => {
  it("takes the key that was picked, then the beat's, then the singer's", () => {
    expect(songKey(song)).toEqual({ key: null, from: null });
    expect(songKey(withSungKey(song, "vocal", SUNG_F_MINOR))).toEqual({
      key: F_MINOR,
      from: "singing",
    });
    expect(songKey(heard)).toEqual({ key: A_MINOR, from: "beat" });
    expect(songKey(withPickedKey(heard, C_MAJOR))).toEqual({ key: C_MAJOR, from: "picked" });
    expect(songKey(withPickedKey(heard, "nearest"))).toEqual({ key: null, from: "picked" });
    expect(paramsOf(heard, "pitch")).toMatchObject({ root: "A", scale: "minor" });
    expect(paramsOf(withPickedKey(heard, "nearest"), "pitch")).toMatchObject({ root: "nearest" });
  });

  it("goes back to the singer's key when the beat is taken away", () => {
    expect(songKey(withoutBeat(heard))).toEqual({ key: F_MINOR, from: "singing" });
  });

  it("forgets what was sung with a new vocal", () => {
    const withoutKey = withBeatStudy(song, "beat", UNSURE);
    const sung = withSungKey(withoutKey, "vocal", SUNG_F_MINOR);
    expect(songKey(withUploadedVocal(sung, asset("new"), "new.wav")).key).toBeNull();
    expect(songKey(withTake(sung, asset("new"), 0, 0)).key).toBeNull();
  });

  it("keeps a picked key with a new beat, and offers the new one", () => {
    const picked = withPickedKey(heard, A_MINOR);
    const next = withBeatStudy(withBeat(picked, beat("next")), "next", study({ key: F_MINOR }));
    expect(songKey(next)).toEqual({ key: A_MINOR, from: "picked" });
    expect(next.offeredKey).toEqual(F_MINOR);
    expect(withPickedKey(next, F_MINOR)).toMatchObject({ pickedKey: F_MINOR, offeredKey: null });
    expect(withPickedKey(next, A_MINOR).offeredKey).toBeNull();
    expect(withBeat(next, beat("third")).offeredKey).toBeNull();
    expect(withoutBeat(next).offeredKey).toBeNull();
  });

  it("offers nothing when the new beat has the same notes, or no key", () => {
    const next = withBeat(withPickedKey(song, A_MINOR), beat("next"));
    expect(withBeatStudy(next, "next", study({ key: C_MAJOR })).offeredKey).toBeNull();
    expect(withBeatStudy(next, "next", UNSURE).offeredKey).toBeNull();
  });

  it("offers nothing to someone who never picked a key", () => {
    expect(heard.offeredKey).toBeNull();
  });

  it("counts nearest note as a choice", () => {
    const next = withBeat(withPickedKey(heard, "nearest"), beat("next"));
    const known = withBeatStudy(next, "next", study({ key: F_MINOR }));
    expect(songKey(known)).toEqual({ key: null, from: "picked" });
    expect(known.offeredKey).toEqual(F_MINOR);
  });

  it("does not offer the beat's key to someone who corrected it", () => {
    const corrected = completeProject(structuredClone(withPickedKey(heard, F_MINOR)));
    expect(songKey(corrected)).toEqual({ key: F_MINOR, from: "picked" });
    expect(corrected.offeredKey).toBeNull();
  });

  it("does not show a heard key for Robot", () => {
    const robot = { ...heard, presetId: "robot" };
    expect(songKey(robot)).toEqual({ key: null, from: null });
    expect(paramsOf(robot, "pitch")).toMatchObject({ root: "nearest" });
    const picked = withPickedKey(robot, A_MINOR);
    expect(songKey(picked)).toEqual({ key: A_MINOR, from: "picked" });
    expect(paramsOf(picked, "pitch")).toMatchObject({ root: "A" });
  });

  it("follows a beat that is not at concert pitch", () => {
    const off = withBeatStudy(
      song,
      "beat",
      study({ key: A_MINOR, likelyKey: A_MINOR, tuningCents: 48, sureness: SURE_OF_PITCH }),
    );
    expect(songTuning(off)).toEqual({ key: A_MINOR, isPicked: false, tuningCents: 48 });
    expect(paramsOf(off, "pitch")).toMatchObject({ root: "A", tuningCents: 48 });
    // The same pitch has two names.
    expect(songTuning(withPickedKey(off, B_FLAT_MINOR)).tuningCents).toBe(-52);
    expect(songTuning(withoutBeat(off)).tuningCents).toBe(0);
  });

  it("follows such a beat also when its key is not sure", () => {
    const unsure = withBeatStudy(
      song,
      "beat",
      study({ likelyKey: A_MINOR, tuningCents: 48, sureness: SURE_OF_PITCH }),
    );
    // The singer is right on the beat, and that is just as well 50 cents below B♭ minor.
    const sung = withSungKey(unsure, "vocal", { key: B_FLAT_MINOR, cents: -50 });
    expect(songTuning(sung)).toEqual({ key: B_FLAT_MINOR, isPicked: false, tuningCents: -52 });
    expect(songTuning(withPickedKey(sung, A_MINOR)).tuningCents).toBe(48);
    expect(songTuning(withPickedKey(unsure, B_FLAT_MINOR)).tuningCents).toBe(-52);
  });

  it("stays at concert pitch with a study of drums from before", () => {
    const sureness = { ...UNSURE.sureness, tuning: 0.295 };
    const drums = withBeatStudy(song, "beat", study({ tuningCents: 41, sureness }));
    expect(songTuning(drums).tuningCents).toBe(0);
    expect(songTuning(withPickedKey(drums, A_MINOR)).tuningCents).toBe(0);
  });

  it("knows what was heard also where a robot does not use it", () => {
    expect(heardKey({ ...heard, presetId: "robot" })).toEqual({ key: A_MINOR, from: "beat" });
    expect(heardKey(withPickedKey(heard, C_MAJOR))).toEqual({ key: A_MINOR, from: "beat" });
    expect(heardKey(song)).toEqual({ key: null, from: null });
  });

  it("is a doubt only once everything was heard, and nothing was picked", () => {
    expect(isUnsureOfKey(blank)).toBe(false);
    expect(isUnsureOfKey(song)).toBe(false);
    const beatOnly = withBeatStudy(song, "beat", UNSURE);
    expect(isUnsureOfKey(beatOnly)).toBe(false);
    const unsure = withSungKey(beatOnly, "vocal", null);
    expect(isUnsureOfKey(unsure)).toBe(true);
    expect(isUnsureOfKey({ ...unsure, presetId: "robot" })).toBe(true);
    expect(isUnsureOfKey(withPickedKey(unsure, "nearest"))).toBe(false);
    expect(isUnsureOfKey(withSungKey(unsure, "vocal", SUNG_F_MINOR))).toBe(false);
    expect(isUnsureOfKey({ ...heard, presetId: "robot" })).toBe(false);
    expect(isUnsureOfKey(withBeatStudy(withBeat(blank, beat("beat")), "beat", UNSURE))).toBe(true);
  });
});

describe("the tempo of a song", () => {
  it("keeps a typed tempo until the beat changes", () => {
    expect([songTempo(song), songTempo(heard)]).toEqual([null, 104]);
    const typed = withPickedTempo(heard, 92.5);
    expect(songTempo(typed)).toBe(92.5);
    expect(songTempo(withUploadedVocal(typed, asset("new"), "new.wav"))).toBe(92.5);
    expect(songTempo(withBeat(typed, beat("next")))).toBeNull();
    expect(songTempo(withoutBeat(typed))).toBeNull();
  });

  it("is from 40 to 240, with two decimals", () => {
    const typed = [12, 92.504, 92.506, 900].map((tempo) => songTempo(withPickedTempo(song, tempo)));
    expect(typed).toEqual([40, 92.5, 92.51, 240]);
  });

  it("moves the echoes", () => {
    const time = Number(paramsOf(song, "delay")?.timeMs);
    expect(paramsOf(heard, "delay")?.timeMs).not.toBe(time);
    expect(Number(paramsOf(withPickedTempo(song, 60), "delay")?.timeMs) % 62.5).toBe(0);
  });

  it("matters only with a beat, and an echo that follows it", () => {
    expect(usesTempo(song)).toBe(true);
    expect(usesTempo(withoutBeat(song))).toBe(false);
    expect(usesTempo({ ...song, presetId: "clean" })).toBe(false);
    const own = withEdit(song, (modules) => withParam(modules, "delay", "followsBeat", false));
    expect(usesTempo(own)).toBe(false);
  });
});

it("ignores what was heard about audio that is gone", () => {
  expect(withBeatStudy(song, "gone", study({ key: A_MINOR }))).toBe(song);
  expect(withBeatStudy(withoutBeat(song), "beat", study({ key: A_MINOR })).beat).toBeNull();
  expect(withSungKey(song, "gone", SUNG_F_MINOR)).toBe(song);
});

describe("a project from before the studio could listen", () => {
  /** As an older version stored it. */
  function older(key: SongKey | null): Project {
    const { pickedKey, pickedTempo, offeredKey, isHeard, ...rest } = song;
    expect([pickedKey, pickedTempo, offeredKey, isHeard]).toEqual([null, null, null, true]);
    return { ...rest, key } as unknown as Project;
  }

  it("opens with the same sound", () => {
    const time = paramsOf(song, "delay")?.timeMs;
    const inKey = completeProject(older(A_MINOR));
    expect(inKey).toMatchObject({ pickedKey: A_MINOR, isHeard: false });
    expect(inKey).not.toHaveProperty("key");
    expect(paramsOf(inKey, "pitch")).toMatchObject({ root: "A", scale: "minor", tuningCents: 0 });
    expect(paramsOf(inKey, "delay")).toMatchObject({ timeMs: time });

    const nearest = completeProject(older(null));
    expect(songKey(nearest)).toEqual({ key: null, from: null });
    expect(paramsOf(nearest, "pitch")).toMatchObject({ root: "nearest", tuningCents: 0 });
    expect(isUnsureOfKey(nearest)).toBe(false);
  });

  it("knows only what is picked", () => {
    const opened = completeProject(older(null));
    const known = { ...heard, isHeard: opened.isHeard };
    expect([songKey(known).key, songTempo(known)]).toEqual([null, null]);
    expect(songTuning(known).tuningCents).toBe(0);
    expect(songTempo(withPickedTempo(known, 92))).toBe(92);
  });

  it("listens to both tracks once one changes", () => {
    const opened = completeProject(older(null));
    expect(withBeat(opened, beat("next")).isHeard).toBe(true);
    // Taking the beat away brings nothing new to hear.
    expect(withoutBeat(opened).isHeard).toBe(false);
    expect(withUploadedVocal(opened, asset("new"), "new.wav").isHeard).toBe(true);
    expect(withTake(opened, asset("new"), 0, 0).isHeard).toBe(true);
    expect(completeProject(withBeat(opened, beat("next"))).isHeard).toBe(true);
  });
});

describe("what a voice is compared with", () => {
  const clear = study({
    key: A_MINOR,
    likelyKey: A_MINOR,
    tuningCents: 20,
    sureness: SURE_OF_PITCH,
  });

  it("is the beat when its pitch is clear", () => {
    const sung = withSungKey(song, "vocal", { key: A_MINOR, cents: -12 });
    const withClearBeat = withBeatStudy(sung, "beat", clear);
    expect(pitchReference(withClearBeat)).toEqual({ key: A_MINOR, cents: 20, isOwn: false });
  });

  it("is the singer's own pitch without a beat, and with drums", () => {
    const sung = withSungKey(song, "vocal", { key: F_MINOR, cents: -12 });
    const own = { key: F_MINOR, cents: -12, isOwn: true };
    expect(pitchReference(withoutBeat(sung))).toEqual(own);
    const drums = study({ tuningCents: 40 });
    expect(pitchReference(withBeatStudy(sung, "beat", drums))).toEqual(own);
    const unknown = withSungKey(withoutBeat(song), "vocal", null);
    expect(pitchReference(unknown)).toEqual({ key: null, cents: 0, isOwn: true });
  });

  it("is the picked key", () => {
    const known = withBeatStudy(song, "beat", clear);
    expect(pitchReference(withPickedKey(known, C_MAJOR)).key).toEqual(C_MAJOR);
    expect(pitchReference(withPickedKey(known, "nearest")).key).toBeNull();
    // Sung 45 cents above A minor, which is 55 below B flat minor.
    const between = withSungKey(withoutBeat(song), "vocal", { key: A_MINOR, cents: 45 });
    expect(pitchReference(withPickedKey(between, B_FLAT_MINOR))).toEqual({
      key: B_FLAT_MINOR,
      cents: -55,
      isOwn: true,
    });
  });

  it("is the same with a robot on", () => {
    const known = withBeatStudy(song, "beat", clear);
    const robot = withEdit(known, (modules) => withParam(modules, "pitch", "robot", true));
    expect(songKey(robot).key).toBeNull();
    expect(pitchReference(robot)).toEqual({ key: A_MINOR, cents: 20, isOwn: false });
  });
});
