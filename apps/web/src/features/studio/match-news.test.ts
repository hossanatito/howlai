import type { VoiceTone } from "@howlsai/engine";
import { describe, expect, it } from "vitest";
import {
  createProject,
  withToneMatch,
  withUploadedVocal,
  withVocalTone,
} from "../projects/project";
import { missingTone } from "../projects/song-tone";
import { asset, toneOf } from "./fakes";
import { matchNews } from "./match-news";

const sung = withUploadedVocal(
  { ...createProject(0), presetId: "natural" },
  asset("vocal"),
  "Song.wav",
);
const project = withToneMatch(sung, { name: "Ada", tone: toneOf(-1) });
const waiting = { project, voice: "ready", isToneComing: true, matchProblem: null } as const;

function measuredAs(tone: VoiceTone | null) {
  const missing = missingTone(project);
  if (!missing) throw new Error("There is nothing to measure.");
  return withVocalTone(project, missing, tone);
}

describe("what is said about a match", () => {
  it("is that it is on its way", () => {
    expect(matchNews(waiting)).toEqual({ text: "Matching your voice…", isProblem: false });
  });

  it("is nothing once it is there, or without one", () => {
    const measured = measuredAs(toneOf(-2));
    expect(matchNews({ ...waiting, project: measured, isToneComing: false })).toBeNull();
    expect(matchNews({ ...waiting, project: sung, isToneComing: false })).toBeNull();
  });

  it("is what went wrong, first of all", () => {
    const text = "We couldn't hear a voice in “Bo”.";
    expect(matchNews({ ...waiting, matchProblem: text })).toEqual({ text, isProblem: true });
  });

  it("is that there is hardly any singing in the take", () => {
    const silent = measuredAs(null);
    const news = { text: "There isn't enough singing in your take to match.", isProblem: true };
    expect(matchNews({ ...waiting, project: silent, isToneComing: false })).toEqual(news);
    const off = {
      ...silent,
      toneMatch: project.toneMatch && { ...project.toneMatch, isOn: false },
    };
    expect(matchNews({ ...waiting, project: off, isToneComing: false })).toBeNull();
  });

  it("is that it could not be made, unless the voice is the problem", () => {
    const failed = { ...waiting, isToneComing: false };
    expect(matchNews(failed)).toEqual({
      text: "We couldn't match your voice this time. Reload the page to try again.",
      isProblem: true,
    });
    expect(matchNews({ ...failed, voice: "failed" })).toBeNull();
  });
});
