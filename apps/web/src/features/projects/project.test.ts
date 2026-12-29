import { withEffect, withParam, withSwitch } from "@howlsai/engine";
import { presets } from "@howlsai/presets";
import { describe, expect, it } from "vitest";
import { unmeasured } from "../studio/fakes";
import { isChanged, soundOf } from "./chosen-sound";
import {
  assetIdsOf,
  completeProject,
  createProject,
  keyUse,
  lastCount,
  lengthInFrames,
  toRenderSession,
  withBeat,
  withEdit,
  withLoudness,
  withOffNotes,
  withoutBeat,
  withoutEdit,
  withTake,
  withUploadedVocal,
  usesVoiceEffects,
  type Project,
} from "./project";

const asset = (id: string, frames: number, channels: 1 | 2 = 1) => ({
  id,
  frames,
  channels,
  peaks: new Float32Array(),
  loudness: -20,
});
const vocal = asset("vocal", 48_000);
const beat = { ...asset("beat", 96_000, 2), name: "Afro 104" };
const blank = createProject(1_000);

describe("project", () => {
  it("starts empty", () => {
    expect(blank).toMatchObject({
      name: "Untitled take",
      vocal: null,
      beat: null,
      createdAt: 1_000,
    });
    expect(lengthInFrames(blank)).toBe(0);
    expect(assetIdsOf(blank)).toEqual([]);
  });

  it("is named after the first file, unless it already has a name", () => {
    expect(withUploadedVocal(blank, vocal, "My song.final.wav").name).toBe("My song.final");
    expect(withUploadedVocal({ ...blank, name: "Demo" }, vocal, "x.wav").name).toBe("Demo");
    expect(withUploadedVocal(blank, vocal, ".wav").name).toBe("Untitled take");
    expect(withBeat(blank, beat).name).toBe("Afro 104");
  });

  it("puts a take sung to a beat where it belongs, starting from the usual nudge", () => {
    const project = withTake(withBeat(blank, beat), vocal, -1_440, -20);
    expect(project).toMatchObject({ vocalOffsetFrames: -1_440, nudgeMs: -20, isSungToBeat: true });
    expect(toRenderSession(project, true).mix.vocalOffsetFrames).toBe(-1_440 - 960);
    expect(lengthInFrames(project)).toBe(96_000);
  });

  it("does not shift a take sung without a beat", () => {
    expect(withTake(blank, vocal, -1_440, -20)).toMatchObject({ vocalOffsetFrames: 0, nudgeMs: 0 });
  });

  it("adds the loudness of audio from before it was measured", () => {
    const project = { ...withBeat(blank, beat), vocal, beatGainDb: -12 };
    expect(withLoudness(project, "vocal", -35)).toEqual({
      ...project,
      vocal: { ...vocal, loudness: -35 },
    });
    // The slider counted from the beat's own level, and now counts from just under the voice.
    expect(withLoudness(project, "beat", -8)).toEqual({
      ...project,
      beat: { ...beat, loudness: -8 },
      beatGainDb: 0,
    });
    expect(withLoudness(project, "gone", -8)).toBe(project);
  });

  it("keeps the slider for the next beat, unless the last one was never measured", () => {
    const next = { ...beat, id: "next" };
    const project = { ...withBeat(blank, beat), beatGainDb: -12 };
    expect(withBeat(project, next).beatGainDb).toBe(-12);
    expect(withoutBeat(project)).toEqual({ ...project, beat: null });
    const old = { ...project, beat: unmeasured(beat) };
    expect(withBeat(old, next).beatGainDb).toBe(0);
    expect(withoutBeat(old)).toEqual({ ...project, beat: null, beatGainDb: 0 });
  });

  it("starts an uploaded vocal together with the beat", () => {
    const recorded = withTake(withBeat(blank, beat), vocal, -1_440, -20);
    const uploaded = withUploadedVocal(recorded, asset("new", 10), "new.wav");
    expect(uploaded).toMatchObject({ vocalOffsetFrames: 0, nudgeMs: 0, isSungToBeat: false });
  });

  it("puts the key of the song into the preset", () => {
    const project = { ...blank, vocal, presetId: "afro-snap" };
    const inKey = { ...project, pickedKey: { root: 9, scale: "minor" as const } };
    const params = (from: Project) =>
      toRenderSession(from, true).modules.find(({ type }) => type === "pitch")?.params;
    expect(params(inKey)).toMatchObject({ speedMs: 0, root: "A", scale: "minor" });
    expect(params(project)).toMatchObject({ speedMs: 0, root: "nearest" });
  });

  it("knows what the chosen preset uses the key for", () => {
    const useOf = (presetId: string) => keyUse({ ...blank, vocal, presetId });
    expect(["clean", "afro-snap", "worship-harmony", "no longer there"].map(useOf)).toEqual([
      "none",
      "notes",
      "harmony",
      "none",
    ]);
  });

  it("tells the engine how loud both tracks are", () => {
    const session = toRenderSession({ ...withBeat(blank, beat), vocal }, true);
    expect(session).toMatchObject({ vocal: { loudness: -20 }, beat: { loudness: -20 } });
  });

  it("makes the beat go down by 3 dB for the voice, unless told otherwise", () => {
    const duckDb = (project: Project) => toRenderSession(project, true).mix.duckDb;
    expect(duckDb(blank)).toBe(3);
    expect(duckDb({ ...blank, duckDb: 0 })).toBe(0);
  });

  it.each([true, false])("sends the trim of the chosen preset (voice known: %s)", (isKnown) => {
    const trimOf = (presetId: string) =>
      toRenderSession({ ...blank, vocal, presetId }, isKnown).mix.vocalTrimDb;
    const preset = presets.find(({ trimDb }) => trimDb !== 0);
    expect(trimOf(preset?.id ?? "")).toBe(preset?.trimDb);
    expect(trimOf("clean")).toBe(0);
    expect(trimOf("no longer there")).toBe(0);
  });

  it("leaves out voice effects while the voice is not known", () => {
    const project = { ...blank, vocal, presetId: "afro-snap" };
    const { modules } = soundOf(project);
    const soundEffects = modules.filter(({ type }) => type !== "gate" && type !== "pitch");
    expect(soundEffects.length).toBeLessThan(modules.length);
    expect(toRenderSession(project, false).modules).toEqual(soundEffects);
  });

  it("is as long as whatever ends last", () => {
    const late = { ...withBeat(blank, beat), vocal, vocalOffsetFrames: 72_000 };
    expect(lengthInFrames(late)).toBe(120_000);
    expect(lengthInFrames({ ...blank, vocal, vocalOffsetFrames: 5_000 })).toBe(48_000);
  });

  it("knows every file it depends on, including a take still being recorded", () => {
    const pendingTake = { assetId: "pending", vocalOffsetFrames: 0 };
    expect(assetIdsOf({ ...withBeat(blank, beat), vocal, pendingTake })).toEqual([
      "vocal",
      "beat",
      "pending",
    ]);
  });
});

describe("changes to a sound", () => {
  const natural = { ...blank, presetId: "natural" };
  const softer = withEdit(natural, (modules) => withParam(modules, "reverb", "mix", 5));

  it("are what is played, and leave the preset alone", () => {
    expect(isChanged(softer, "natural")).toBe(true);
    const { modules, mix } = toRenderSession(softer, true);
    expect(modules.at(-1)).toMatchObject({ type: "reverb", params: { mix: 5, size: 35 } });
    expect(mix.vocalTrimDb).toBe(soundOf(natural).trimDb);
    expect(toRenderSession(natural, true).modules.at(-1)?.params.mix).toBe(20);
  });

  it("are kept apart for each card", () => {
    const hall = { ...softer, presetId: "worship-hall" };
    const both = withEdit(hall, (modules) => withSwitch(modules, "eq", false));
    expect(isChanged(hall, "worship-hall")).toBe(false);
    expect(Object.keys(both.edits)).toEqual(["natural", "worship-hall"]);
    expect(withoutEdit(both).edits).toEqual(softer.edits);
  });

  it("count as none once every control is back", () => {
    const back = withEdit(softer, (modules) => withParam(modules, "reverb", "mix", 20));
    expect(isChanged(back, "natural")).toBe(false);
    expect(back.edits).toEqual({});
  });

  it("cannot be made to the original", () => {
    expect(withEdit(blank, (modules) => withEffect(modules, "reverb"))).toBe(blank);
  });

  it("bring in the key of the song and the study of the voice when they need them", () => {
    const telephone = {
      ...blank,
      presetId: "telephone",
      pickedKey: { root: 9, scale: "minor" } as const,
    };
    const joined = withEdit(telephone, (modules) =>
      withParam(withSwitch(modules, "pitch", true), "pitch", "harmony1", "third above"),
    );
    expect([keyUse(telephone), usesVoiceEffects(telephone)]).toEqual(["none", false]);
    expect([keyUse(joined), usesVoiceEffects(joined)]).toEqual(["harmony", true]);
    expect(toRenderSession(joined, true).modules[0].params).toMatchObject({ root: "A" });
  });
});

describe("opening a stored project", () => {
  const eq = { type: "eq", bypass: false, params: {} };
  const stored = (edits: unknown) => ({ ...blank, edits }) as Project;

  it("keeps its changes", () => {
    const changed = { ...eq, params: { bell1Db: 5 } };
    const project = completeProject(stored({ telephone: [changed] }));
    expect(soundOf({ ...project, presetId: "telephone" }).modules).toMatchObject([changed]);
  });

  it("knows one from before there were changes", () => {
    expect(completeProject(stored(undefined)).edits).toEqual({});
  });

  it("opens with Original when its sound is gone, and keeps the changes to others", () => {
    const edits = { "hard-tune": [eq], telephone: [eq] };
    const project = completeProject({ ...stored(edits), presetId: "hard-tune" });
    expect(soundOf(project)).toMatchObject({ name: "Original", modules: [] });
    expect(Object.keys(project.edits)).toEqual(["telephone"]);
  });

  it("brings values into range", () => {
    const wild = [{ ...eq, params: { bell1Db: 900, bell2Db: "loud", unknown: 1 } }];
    const project = completeProject(stored({ telephone: wild }));
    expect(project.edits.telephone?.[0].params).toMatchObject({ bell1Db: 12, bell2Db: 0 });
    expect(project.edits.telephone?.[0].params).not.toHaveProperty("unknown");
  });

  it.each([
    ["an effect that does not exist", { telephone: [{ ...eq, type: "vocoder" }] }],
    ["voice effects out of order", { telephone: [eq, { ...eq, type: "gate" }] }],
    ["an effect that is there twice", { telephone: [eq, eq] }],
    ["effects that are none", { telephone: [null, 7] }],
    ["no list of effects", { telephone: "eq" }],
    ["a preset that is gone", { "disco-duck": [eq] }],
    ["effects on the original", { clean: [eq] }],
    ["no changes at all", { telephone: presets.find(({ id }) => id === "telephone")?.modules }],
    ["a list", [[eq]]],
    ["something else", "loud"],
  ])("leaves out %s", (_, edits) => {
    expect(completeProject(stored(edits)).edits).toEqual({});
  });
});

describe("the notes that were off", () => {
  const A_MINOR = { root: 9, scale: "minor" } as const;
  const first = { count: 20, key: A_MINOR, beatId: "beat" };
  const sung = withOffNotes(withTake(withBeat(blank, beat), vocal, 0, 0), "vocal", first);
  const again = withTake(sung, asset("again", 48_000), 0, 0);
  const counted = (changes: object) =>
    withOffNotes(again, "again", { ...first, count: 14, ...changes });

  it("are counted for one vocal only", () => {
    expect(sung.vocal?.offNotes).toEqual(first);
    expect(withOffNotes(sung, "another", { ...first, count: 3 })).toEqual(sung);
  });

  it("are those of the take before after another take", () => {
    expect(again.vocal?.offNotes).toBeUndefined();
    expect(lastCount(again)).toBeNull();
    expect(lastCount(counted({}))).toBe(20);
    // Nobody looked at the one in between.
    expect(withTake(again, vocal, 0, 0).lastOffNotes).toBeNull();
  });

  it("are forgotten with an upload", () => {
    expect(withUploadedVocal(sung, vocal, "song.wav").lastOffNotes).toBeNull();
  });

  it("do not compare with those of another key or beat", () => {
    expect(lastCount(counted({ key: { root: 9, scale: "major" } }))).toBeNull();
    expect(lastCount(counted({ key: { root: 4, scale: "minor" } }))).toBeNull();
    expect(lastCount(counted({ key: null }))).toBeNull();
    expect(lastCount(counted({ beatId: null }))).toBeNull();
  });

  it("are not known in a project from before", () => {
    const { lastOffNotes, ...before } = sung;
    expect(lastOffNotes).toBeNull();
    const project = completeProject(before as Project);
    expect(project.lastOffNotes).toBeNull();
    expect(toRenderSession(project, true)).toEqual(toRenderSession(sung, true));
  });
});
