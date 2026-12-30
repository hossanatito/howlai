import { toneCurve, withParam } from "@howlsai/engine";
import { describe, expect, it } from "vitest";
import { asset, toneOf } from "../studio/fakes";
import { presetOf } from "./chosen-sound";
import {
  completeProject,
  createProject,
  toRenderSession,
  untouchedSession,
  withEdit,
  withTake,
  withToneMatch,
  withUploadedVocal,
  withVocalTone,
  type Project,
} from "./project";
import { missingTone, takesToneMatch, vocalTone } from "./song-tone";

const blank = { ...createProject(1_000), presetId: "natural" };
const sung = withUploadedVocal(blank, asset("vocal"), "Song.wav");
const [own, other] = [toneOf(-2), toneOf(-1)];
const matched = withToneMatch(sung, { name: "Ada", tone: other });
const heard = (presetId: string, vocalId = "vocal") => ({
  vocal: asset(vocalId),
  presetId,
  modules: presetOf({ presetId }).modules,
});
const measured = withVocalTone(matched, heard("natural"), own);
const withMatch = (project: Project, change: Partial<NonNullable<Project["toneMatch"]>>) => ({
  ...project,
  toneMatch: project.toneMatch && { ...project.toneMatch, ...change },
});

describe("the tone of a song", () => {
  it("is matched at 70 % once the voice has been measured", () => {
    expect(matched.toneMatch).toEqual({ name: "Ada", tone: other, amount: 0.7, isOn: true });
    expect(vocalTone(matched)).toBeNull();
    expect(vocalTone(measured)).toEqual(toneCurve(own, other, 0.7));
    expect(toRenderSession(measured, true).mix.vocalTone).toEqual(vocalTone(measured));
  });

  it("is left alone without a match, while it is off, and with hardly any singing", () => {
    expect(vocalTone(sung)).toBeNull();
    expect(vocalTone(withMatch(measured, { isOn: false }))).toBeNull();
    expect(vocalTone(withVocalTone(matched, heard("natural"), null))).toBeNull();
  });

  it("is left alone while the effects still wait for the voice", () => {
    expect(toRenderSession(measured, false).mix.vocalTone).toBeNull();
  });

  it("is matched under Clean vocal and Tuned only", () => {
    const takes = (presetId: string) => takesToneMatch(presetOf({ presetId }));
    expect(["natural", "afro-snap"].map(takes)).toEqual([true, true]);
    expect(["clean", "telephone"].map(takes)).toEqual([false, false]);
    const underTelephone = withVocalTone(matched, heard("telephone"), own);
    expect(vocalTone({ ...underTelephone, presetId: "telephone" })).toBeNull();
  });

  it("keeps its amount for another recording, which switches it on again", () => {
    const quiet = withMatch(matched, { amount: 0.3, isOn: false });
    expect(withToneMatch(quiet, { name: "Bo", tone: own }).toneMatch).toEqual({
      name: "Bo",
      tone: own,
      amount: 0.3,
      isOn: true,
    });
  });
});

describe("the tone that is still to be measured", () => {
  it("is that of the chosen sound, once for each take", () => {
    expect(missingTone(matched)).toMatchObject({ vocal: { id: "vocal" }, presetId: "natural" });
    expect(missingTone(measured)).toBeNull();
    expect(missingTone({ ...measured, presetId: "pop-gloss" })).toMatchObject({
      presetId: "pop-gloss",
    });
    expect(missingTone(withTake(measured, asset("take"), 0, 0))).toMatchObject({
      vocal: { id: "take" },
    });
  });

  it("is none without a vocal, without a match, while it is off, or where it does not count", () => {
    expect(missingTone(withToneMatch(blank, { name: "Ada", tone: other }))).toBeNull();
    expect(missingTone(sung)).toBeNull();
    expect(missingTone(withMatch(matched, { isOn: false }))).toBeNull();
    expect(missingTone({ ...matched, presetId: "clean" })).toBeNull();
    expect(missingTone({ ...matched, presetId: "telephone" })).toBeNull();
    expect(missingTone(withVocalTone(matched, heard("natural"), null))).toBeNull();
  });

  it("is measured with the sound as we made it", () => {
    const edited = withEdit(matched, (modules) => withParam(modules, "eq", "bell1Db", 9));
    expect(toRenderSession(edited, true).modules).not.toEqual(
      toRenderSession(matched, true).modules,
    );
    expect(untouchedSession(edited)).toEqual(toRenderSession(matched, true));
  });

  it("is asked for again once the sound itself has changed", () => {
    const before = withParam(presetOf(matched).modules, "eq", "bell1Db", 9);
    const outdated = withVocalTone(matched, { ...heard("natural"), modules: before }, own);
    expect(vocalTone(outdated)).toBeNull();
    expect(missingTone(outdated)).toMatchObject({ vocal: { id: "vocal" }, presetId: "natural" });
  });

  it("is known in a project that was stored and opened again", () => {
    const opened = completeProject(structuredClone(measured));
    expect(missingTone(opened)).toBeNull();
    expect(vocalTone(opened)).toEqual(vocalTone(measured));
  });

  it("is asked for again in a project that did not store which sound it was", () => {
    const stored = { ...matched, vocal: { ...asset("vocal"), tones: { natural: own } } };
    expect(missingTone(completeProject(stored))).toMatchObject({ presetId: "natural" });
    expect(vocalTone(completeProject(stored))).toBeNull();
  });

  it("does not end up with another vocal", () => {
    expect(withVocalTone(matched, heard("natural", "gone"), own)).toBe(matched);
  });
});

it("opens a project from before without a match", () => {
  const { toneMatch, ...stored } = sung;
  expect(toneMatch).toBeNull();
  expect(completeProject(stored as Project)).toEqual(sung);
});
