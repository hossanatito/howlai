import type { AudioAsset } from "@howlsai/engine/web";
import { describe, expect, it, vi } from "vitest";
import {
  assetIdsOf,
  createProject,
  lengthInFrames,
  toRenderSession,
  withBeat,
  withLoudness,
  withTake,
  withUploadedVocal,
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

  it("measures only what was not measured before, and leaves other sliders alone", async () => {
    const measure = vi.fn(() => Promise.resolve(-35));
    const old = { id: "vocal", channels: 1, frames: 48_000, peaks: new Float32Array() } as const;
    const silent = { ...beat, loudness: null };
    const project = { ...withBeat(blank, silent), vocal: old as AudioAsset, beatGainDb: -12 };
    const measured = await withLoudness(project, measure);
    expect(measured).toEqual({ ...project, vocal: { ...old, loudness: -35 } });
    expect(measure).toHaveBeenCalledExactlyOnceWith(old);
    expect(await withLoudness(measured, measure)).toBe(measured);
  });

  it("starts an uploaded vocal together with the beat", () => {
    const recorded = withTake(withBeat(blank, beat), vocal, -1_440, -20);
    const uploaded = withUploadedVocal(recorded, asset("new", 10), "new.wav");
    expect(uploaded).toMatchObject({ vocalOffsetFrames: 0, nudgeMs: 0, isSungToBeat: false });
  });

  it("puts the key of the song into the preset", () => {
    const project = { ...blank, vocal, presetId: "hard-tune" };
    const inKey = { ...project, key: { root: 9, scale: "minor" as const } };
    const params = (from: Project) => toRenderSession(from, true).modules[0].params;
    expect(params(inKey)).toMatchObject({ speedMs: 0, root: "A", scale: "minor" });
    expect(params(project)).toMatchObject({ speedMs: 0, root: "nearest" });
  });

  it("tells the engine how loud both tracks are", () => {
    const session = toRenderSession({ ...withBeat(blank, beat), vocal }, true);
    expect(session).toMatchObject({ vocal: { loudness: -20 }, beat: { loudness: -20 } });
  });

  it("leaves out voice effects while the voice is not known", () => {
    const project = { ...blank, vocal, presetId: "hard-tune" };
    expect(toRenderSession(project, false).modules).toEqual([]);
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
