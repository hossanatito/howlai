import {
  toneCurve,
  withoutEffect,
  withParam,
  type BeatStudy,
  type Modules,
  type Singing,
  type SungNote,
  type VoiceTone,
} from "@howlsai/engine";
import { EngineError, type EngineErrorCode, type RenderSession } from "@howlsai/engine/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isChanged, presetOf } from "../projects/chosen-sound";
import { createProject, withBeat, type Project } from "../projects/project";
import { describeError } from "./error-messages";
import { asset, createFakes, deferred, NOTHING_SUNG, toneOf, unmeasured, UNSURE } from "./fakes";
import { createStudioStore } from "./studio-store";

const file = (name = "song.wav") => new File(["audio"], name);
const newBeat = { ...asset("beat", 960_000, 2), name: "Afro 104" };
const newVocal = asset("old-vocal");
/** Everything is known about these two, so nobody listens to them. */
const beat = { ...newBeat, study: UNSURE };
const oldVocal = { ...newVocal, sungKey: null };

let fakes: ReturnType<typeof createFakes>;
let studio: ReturnType<typeof createStudioStore>;
const state = () => studio.getState();

beforeEach(() => {
  vi.useFakeTimers();
  fakes = createFakes();
  studio = createStudioStore(fakes.deps);
});

afterEach(() => {
  vi.useRealTimers();
});

async function open(changes: Partial<Project>) {
  const project = { ...createProject(0), ...changes };
  fakes.saved.set(project.id, project);
  await state().open(project.id);
  fakes.log.length = 0;
  return project;
}

/** Starts recording and waits until the singer is live. */
async function startRecording() {
  const done = state().record();
  await vi.waitUntil(() => state().phase === "recording");
  return done;
}

const pendingId = () => state().project.pendingTake?.assetId;

describe("importing", () => {
  it("creates and saves the project with its first audio", async () => {
    expect(state()).toMatchObject({ phase: "idle", isStored: false });
    await state().importVocal(file("Chorus.wav"));
    expect(state()).toMatchObject({ phase: "idle", isStored: true });
    expect(state().project).toMatchObject({ name: "Chorus", vocal: { id: "vocal-1" } });
    expect(fakes.saved.get(state().project.id)).toEqual(state().project);
  });

  it("removes the old vocal only after the new one is saved", async () => {
    await open({ vocal: oldVocal });
    await state().importVocal(file());
    expect(fakes.log).toEqual(["save vocal=vocal-1 pending=undefined", "delete old-vocal"]);
  });

  it("changes nothing when the file cannot be used", async () => {
    const project = await open({ vocal: oldVocal });
    fakes.engine.importFile.mockRejectedValue(new EngineError("unsupported-file"));
    await state().importVocal(file("notes.pdf"));
    expect(state().project).toEqual(project);
    expect(state().phase).toBe("idle");
    expect(state().message).toEqual({ tone: "error", text: describeError("unsupported-file") });
    expect(fakes.log).toEqual([]);
  });

  it("shows progress and can be cancelled without a complaint", async () => {
    fakes.engine.importFile.mockImplementation((_file, _kind, options) => {
      options?.onProgress?.(0.4);
      return new Promise((_, reject) => {
        options?.signal?.addEventListener("abort", () => {
          reject(new EngineError("cancelled"));
        });
      });
    });
    const importing = state().importVocal(file());
    expect(state()).toMatchObject({ phase: "importing", progress: 0.4 });
    state().cancelTask();
    await importing;
    expect(state()).toMatchObject({ phase: "idle", progress: null, message: null });
  });

  it("keeps the old vocal when cancelled at the last moment", async () => {
    const project = await open({ vocal: oldVocal });
    fakes.engine.importFile.mockImplementation(() => {
      state().cancelTask();
      return Promise.resolve(asset("too-late"));
    });
    await state().importVocal(file());
    expect(state()).toMatchObject({ project, message: null });
    expect(fakes.log).toEqual(["delete too-late"]);
  });

  it("does not leave audio behind that could not be saved to the project", async () => {
    const project = await open({ vocal: oldVocal });
    fakes.deps.projects.save.mockRejectedValueOnce(new DOMException("", "QuotaExceededError"));
    await state().importVocal(file());
    expect(state().project).toEqual(project);
    expect(fakes.log).toEqual(["delete vocal-1"]);
  });

  it("warns about a long song that this browser has to load whole", async () => {
    const decoding = deferred<ReturnType<typeof asset>>();
    fakes.engine.importFile.mockImplementation((_file, _kind, options) => {
      options?.onHeavyFile?.();
      return decoding.promise;
    });
    const importing = state().importBeat(file("Long.m4a"));
    expect(state().message).toMatchObject({ tone: "info" });
    decoding.resolve(asset("beat-1"));
    await importing;
    expect(state().message).toBeNull();
  });

  it("adds, replaces and removes a beat", async () => {
    await open({ vocal: oldVocal });
    await state().importBeat(file("Afro 104.mp3"));
    expect(state().project.beat).toMatchObject({ id: "beat-1", name: "Afro 104" });
    await state().importBeat(file("Slow.mp3"));
    expect(state().project.beat).toMatchObject({ id: "beat-2", name: "Slow" });
    await state().removeBeat();
    expect(state().project.beat).toBeNull();
    expect(fakes.log.filter((entry) => entry.startsWith("delete"))).toEqual([
      "delete beat-1",
      "delete beat-2",
    ]);
  });
});

describe("recording", () => {
  it("notes the take before it starts, then saves it and lets go of the microphone", async () => {
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    const id = pendingId();
    expect(fakes.log).toEqual([`save vocal=undefined pending=${id}`, `record ${id}`]);
    state().stopRecording();
    expect(fakes.recorder.stop).toHaveBeenCalledOnce();
    fakes.finishTake();
    await done;
    expect(state()).toMatchObject({ phase: "idle", isStored: true, message: null });
    expect(state().project).toMatchObject({ vocal: { id }, pendingTake: null });
    expect(fakes.recorder.close).toHaveBeenCalledOnce();
  });

  it("counts the singer in", async () => {
    const seen: (number | null)[] = [];
    studio.subscribe(({ countdown }) => seen.push(countdown));
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    expect([...new Set(seen)]).toEqual([null, 3, 2, 1]);
    fakes.finishTake();
    await done;
  });

  it("can be called off during the count-in", async () => {
    const pause = deferred<undefined>();
    fakes.deps.wait.mockReturnValueOnce(pause.promise);
    const done = state().record();
    await vi.waitUntil(() => state().phase === "countdown");
    state().stopRecording();
    pause.resolve(undefined);
    await done;
    expect(state().phase).toBe("idle");
    expect(fakes.recorder.start).not.toHaveBeenCalled();
    expect(fakes.recorder.close).toHaveBeenCalledOnce();
    expect(fakes.log).toEqual([]);
  });

  it("can be called off just before it begins", async () => {
    const noting = deferred<undefined>();
    fakes.deps.projects.save.mockImplementationOnce(() => noting.promise);
    const done = state().record();
    await vi.waitUntil(() => fakes.deps.projects.save.mock.calls.length > 0);
    state().stopRecording();
    noting.resolve(undefined);
    await done;
    expect(fakes.recorder.start).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ phase: "idle", message: null });
    expect(state().project.pendingTake).toBeNull();
  });

  it("starts once however often Record is pressed", async () => {
    const attempts = [state().record(), state().record(), state().record()];
    await vi.waitUntil(() => state().phase === "recording");
    fakes.finishTake();
    await Promise.all(attempts);
    expect(fakes.recorder.start).toHaveBeenCalledOnce();
  });

  it("stops playback first, and plays the beat to the singer", async () => {
    await open({ vocal: oldVocal, beat, beatGainDb: -9 });
    await state().play();
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    expect(fakes.player.pause).toHaveBeenCalled();
    expect(fakes.recorder.start.mock.lastCall?.[0].beat).toMatchObject({
      asset: { id: "beat" },
      gainDb: -9,
      muted: false,
    });
    fakes.finishTake();
    await done;
  });

  it("lines a take up with the beat, starting from the device's usual nudge", async () => {
    await open({ beat });
    fakes.deps.deviceSettings.lastNudgeMs = -35;
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    fakes.finishTake();
    await done;
    expect(state().project).toMatchObject({ vocalOffsetFrames: -1_440, nudgeMs: -35 });
  });

  it("removes the old take last", async () => {
    // Its key would be saved after that.
    fakes.engine.hearKey.mockReturnValue(new Promise(() => undefined));
    await open({ vocal: oldVocal });
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    const id = pendingId();
    fakes.finishTake();
    await done;
    expect(fakes.log).toEqual([
      `save vocal=old-vocal pending=${id}`,
      `record ${id}`,
      `save vocal=${id} pending=undefined`,
      "delete old-vocal",
    ]);
  });

  it("keeps the old take when the new one cannot be saved", async () => {
    await open({ vocal: oldVocal });
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    fakes.deps.projects.save.mockRejectedValueOnce(new DOMException("", "QuotaExceededError"));
    fakes.finishTake();
    await done;
    expect(state().project.vocal).toEqual(oldVocal);
    expect(state().message?.text).toBe(describeError("storage-full"));
    expect(fakes.log).not.toContain("delete old-vocal");
  });

  it.each([
    ["mic-lost", /microphone/i],
    ["storage-full", /space/i],
    ["limit", /10 minutes/i],
  ] as const)("keeps the take and explains when it ended by %s", async (reason, text) => {
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    const id = pendingId();
    fakes.finishTake({ reason });
    await done;
    expect(state().project.vocal?.id).toBe(id);
    expect(state().message).toMatchObject({
      tone: "info",
      text: expect.stringMatching(text) as string,
    });
  });

  it.each(["mic-lost", "storage-full", "storage-failed"] as const)(
    "lets the singer choose when a retake ended by %s",
    async (reason) => {
      await open({ vocal: oldVocal, beat });
      const done = startRecording();
      await vi.waitUntil(() => state().phase === "recording");
      const id = pendingId();
      fakes.finishTake({ reason, vocalOffsetFrames: -2_000 });
      await done;
      expect(state().project).toMatchObject({ vocal: oldVocal, pendingTake: { assetId: id } });
      expect(state().recoveredTake?.asset.id).toBe(id);
      expect(fakes.log).not.toContain("delete old-vocal");
      await state().chooseTake("new");
      expect(state().project).toMatchObject({ vocal: { id }, vocalOffsetFrames: -2_000 });
      expect(fakes.log.at(-1)).toBe("delete old-vocal");
    },
  );

  it("replaces the old take when the new one reached the longest length", async () => {
    await open({ vocal: oldVocal });
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    const id = pendingId();
    fakes.finishTake({ reason: "limit" });
    await done;
    expect(state()).toMatchObject({ project: { vocal: { id } }, recoveredTake: null });
  });

  it("changes nothing when the microphone is lost during the count-in", async () => {
    await open({ vocal: oldVocal });
    fakes.recorder.start.mockRejectedValueOnce(new EngineError("mic-lost"));
    await state().record();
    expect(state()).toMatchObject({
      phase: "idle",
      project: { vocal: oldVocal, pendingTake: null },
      message: { tone: "error", text: describeError("mic-lost") },
    });
  });

  it("can be called off while the browser asks about the microphone", async () => {
    fakes.recorder.open.mockImplementationOnce(
      (signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new EngineError("cancelled"));
          });
        }),
    );
    const done = state().record();
    await vi.waitUntil(() => fakes.recorder.open.mock.calls.length > 0);
    state().stopRecording();
    await done;
    expect(state()).toMatchObject({ phase: "idle", message: null });
  });

  it("does not start without room for a take", async () => {
    fakes.engine.freeTakeFrames.mockResolvedValue(10 * 48_000);
    await state().record();
    expect(fakes.recorder.open).not.toHaveBeenCalled();
    expect(state().message).toEqual({ tone: "error", text: describeError("storage-full") });
  });

  it("says so beforehand when there is only room for a short take", async () => {
    fakes.engine.freeTakeFrames.mockResolvedValue(200 * 48_000);
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    expect(state().message).toMatchObject({
      tone: "info",
      text: expect.stringMatching("3:20") as string,
    });
    fakes.finishTake();
    await done;
    expect(state().message).toBeNull();
  });

  describe("after a take that could not be saved", () => {
    async function failToSave(changes: Partial<Project>) {
      await open(changes);
      const done = startRecording();
      await vi.waitUntil(() => state().phase === "recording");
      const id = pendingId();
      fakes.deps.projects.save.mockRejectedValueOnce(new DOMException("", "QuotaExceededError"));
      fakes.finishTake();
      await done;
      fakes.recorder.start.mockClear();
      return id;
    }

    it("gets that take back instead of recording over it", async () => {
      const id = await failToSave({});
      await state().record();
      expect(fakes.recorder.start).not.toHaveBeenCalled();
      expect(state().project).toMatchObject({ vocal: { id }, pendingTake: null });
      expect(state().message).toMatchObject({ tone: "info" });
    });

    it("asks which take to keep if there is an older one", async () => {
      const id = await failToSave({ vocal: oldVocal });
      await state().record();
      expect(fakes.recorder.start).not.toHaveBeenCalled();
      expect(state().recoveredTake?.asset.id).toBe(id);
    });

    it("does not record while that take cannot be read", async () => {
      const id = await failToSave({});
      fakes.engine.recoverTake.mockRejectedValueOnce(new EngineError("asset-busy"));
      await state().record();
      expect(fakes.recorder.start).not.toHaveBeenCalled();
      expect(state().message?.text).toBe(describeError("asset-busy"));
      expect(pendingId()).toBe(id);
    });

    it("records if nothing is left of it", async () => {
      await failToSave({});
      fakes.engine.recoverTake.mockResolvedValueOnce(null);
      const done = startRecording();
      await vi.waitUntil(() => state().phase === "recording");
      const id = pendingId();
      fakes.finishTake();
      await done;
      expect(state().project.vocal?.id).toBe(id);
    });
  });

  it("explains a blocked microphone and leaves the project alone", async () => {
    const project = await open({ vocal: oldVocal });
    fakes.recorder.open.mockRejectedValue(new EngineError("mic-blocked"));
    await state().record();
    expect(state()).toMatchObject({ phase: "idle", project });
    expect(state().message?.text).toBe(describeError("mic-blocked"));
    expect(fakes.recorder.close).toHaveBeenCalled();
  });

  it("can still recover a take after the engine itself failed", async () => {
    await open({});
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    const id = pendingId();
    fakes.failTake(new EngineError("internal"));
    await done;
    expect(fakes.saved.get(state().project.id)?.pendingTake?.assetId).toBe(id);
  });

  it("finishes and saves the take when the studio is closed", async () => {
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    const id = pendingId();
    const closing = state().close();
    expect(fakes.recorder.stop).toHaveBeenCalledOnce();
    fakes.finishTake();
    await Promise.all([done, closing]);
    expect(fakes.saved.get(state().project.id)?.vocal?.id).toBe(id);
  });

  it("forgets a take that failed", async () => {
    await open({ vocal: oldVocal });
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    fakes.failTake(new EngineError("empty-file"));
    await done;
    expect(state().project).toMatchObject({ vocal: oldVocal, pendingTake: null });
    expect(fakes.saved.get(state().project.id)?.pendingTake).toBeNull();
  });
});

describe("reopening", () => {
  const pendingTake = { assetId: "cut-off", vocalOffsetFrames: -1_440 };

  it("recovers a take that was cut off", async () => {
    await open({ beat, pendingTake });
    expect(state().project).toMatchObject({
      vocal: { id: "cut-off" },
      vocalOffsetFrames: -1_440,
      pendingTake: null,
    });
    expect(state().message).toMatchObject({ tone: "info" });
  });

  it("carries on when nothing usable was captured", async () => {
    fakes.engine.recoverTake.mockResolvedValue(null);
    await open({ vocal: oldVocal, pendingTake });
    expect(state().project).toMatchObject({ vocal: oldVocal, pendingTake: null });
    expect(state().recoveredTake).toBeNull();
  });

  it.each([
    ["new", "cut-off", "delete old-vocal"],
    ["old", "old-vocal", "delete cut-off"],
  ] as const)("asks which take to keep, and keeps the %s one", async (choice, kept, deleted) => {
    await open({ vocal: oldVocal, pendingTake });
    expect(state().recoveredTake?.asset.id).toBe("cut-off");
    await state().chooseTake(choice);
    expect(state().project).toMatchObject({ vocal: { id: kept }, pendingTake: null });
    expect(state().recoveredTake).toBeNull();
    expect(fakes.log.at(-1)).toBe(deleted);
  });

  it("does not record over an unanswered question", async () => {
    await open({ vocal: oldVocal, pendingTake });
    await state().record();
    expect(fakes.recorder.open).not.toHaveBeenCalled();
  });

  it("measures the audio of an older project once", async () => {
    const old = { vocal: unmeasured(oldVocal), beat: unmeasured(beat), beatGainDb: -12 };
    fakes.engine.measureLoudness.mockImplementation(({ id }) =>
      Promise.resolve(id === "beat" ? -8 : -31),
    );
    const { id } = await open(old);
    // The slider now counts from a beat that sits just under the voice.
    const measured = { vocal: { loudness: -31 }, beat: { loudness: -8 }, beatGainDb: 0 };
    expect(state()).toMatchObject({ phase: "idle", project: measured });
    expect(fakes.saved.get(id)).toMatchObject(measured);

    state().setBeatGain(-3);
    await state().close();
    await state().open(id);
    expect(state().project.beatGainDb).toBe(-3);
    expect(fakes.engine.measureLoudness).toHaveBeenCalledTimes(2);
  });

  it("opens an older project whose audio cannot be measured", async () => {
    fakes.engine.measureLoudness.mockRejectedValue(new EngineError("asset-missing"));
    const old = { vocal: unmeasured(oldVocal), beat: unmeasured(beat), beatGainDb: -12 };
    const project = await open(old);
    expect(state()).toMatchObject({ phase: "idle", project, message: null });
    expect(fakes.saved.get(project.id)).toEqual(project);
    await state().play();
    expect(state().playing).toBe(true);
  });

  it("keeps edits made while an older project is measured", async () => {
    const loudness = deferred<number>();
    fakes.engine.measureLoudness.mockReturnValue(loudness.promise);
    const project = { ...createProject(0), vocal: unmeasured(oldVocal) };
    fakes.saved.set(project.id, project);
    const opening = state().open(project.id);
    await vi.waitUntil(() => fakes.engine.measureLoudness.mock.calls.length > 0);
    state().rename("My hit");
    await state().save();
    state().setNudge(-30);
    loudness.resolve(-31);
    await opening;
    const expected = { name: "My hit", nudgeMs: -30, vocal: { loudness: -31 } };
    expect(state().project).toMatchObject(expected);
    await state().save();
    expect(fakes.saved.get(project.id)).toMatchObject(expected);
  });

  it("measures one track of an older project if the other is gone", async () => {
    fakes.engine.measureLoudness.mockImplementation(({ id }) =>
      id === "beat" ? Promise.resolve(-8) : Promise.reject(new EngineError("asset-missing")),
    );
    const old = { vocal: unmeasured(oldVocal), beat: unmeasured(beat), beatGainDb: -12 };
    const { id } = await open(old);
    const expected = { vocal: old.vocal, beat: { loudness: -8 }, beatGainDb: 0 };
    expect(fakes.saved.get(id)).toMatchObject(expected);
    expect(fakes.saved.get(id)?.vocal).not.toHaveProperty("loudness");
  });

  it("lets go of an older project at once when it is closed while being measured", async () => {
    const release = vi.fn();
    fakes.deps.lockProject.mockResolvedValue(release);
    fakes.engine.measureLoudness.mockImplementation(
      (_, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(new EngineError("cancelled"));
          });
        }),
    );
    const project = { ...createProject(0), vocal: unmeasured(oldVocal) };
    fakes.saved.set(project.id, project);
    const opening = state().open(project.id);
    await vi.waitUntil(() => fakes.engine.measureLoudness.mock.calls.length > 0);
    await Promise.all([opening, state().close()]);
    expect(release).toHaveBeenCalledOnce();
    expect(fakes.saved.get(project.id)).toEqual(project);
  });

  it("does not keep the project locked when it is closed while still opening", async () => {
    const lock = deferred<() => void>();
    const release = vi.fn();
    fakes.deps.lockProject.mockReturnValue(lock.promise);
    const project = { ...createProject(0), vocal: oldVocal };
    fakes.saved.set(project.id, project);
    const opening = state().open(project.id);
    const closing = state().close();
    await vi.advanceTimersByTimeAsync(0);
    lock.resolve(release);
    await Promise.all([opening, closing]);
    expect(release).toHaveBeenCalledOnce();
  });

  it("opens again right after it was closed, as React does in development", async () => {
    // Like the browser's locks: whoever comes later waits, and gives up after a while.
    let holder = Promise.resolve();
    fakes.deps.lockProject.mockImplementation(async () => {
      const before = holder;
      const next = deferred<undefined>();
      const release = () => {
        next.resolve(undefined);
      };
      holder = before.then(() => next.promise);
      const patience = new Promise((resolve) => setTimeout(resolve, 1_500, "busy"));
      return (await Promise.race([before, patience])) === "busy" ? null : release;
    });
    const project = { ...createProject(0), vocal: oldVocal };
    fakes.saved.set(project.id, project);
    const all = [state().open(project.id), state().close(), state().open(project.id)];
    await vi.advanceTimersByTimeAsync(2_000);
    await Promise.all(all);
    expect(state().phase).toBe("idle");
  });

  it("lets other tabs in once it is closed", async () => {
    const release = vi.fn();
    fakes.deps.lockProject.mockResolvedValue(release);
    await open({ vocal: oldVocal });
    expect(release).not.toHaveBeenCalled();
    await state().close();
    expect(release).toHaveBeenCalledOnce();
  });

  it("keeps other tabs out of a project it has just created", async () => {
    await state().importVocal(file());
    expect(fakes.deps.lockProject).toHaveBeenCalledWith(state().project.id);
  });

  it("says when the project is missing", async () => {
    await state().open("nowhere");
    expect(state().phase).toBe("missing");
  });

  it("stays out of a project that is open in another tab", async () => {
    fakes.deps.lockProject.mockResolvedValue(null);
    const project = await open({ vocal: oldVocal, pendingTake });
    expect(state().phase).toBe("busy");
    expect(fakes.engine.recoverTake).not.toHaveBeenCalled();
    await state().record();
    expect(fakes.saved.get(project.id)).toEqual(project);
  });
});

describe("playback", () => {
  it("plays from where it stands, and pauses there", async () => {
    await open({ vocal: oldVocal });
    state().seek(96_000);
    await state().play();
    expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 96_000);
    expect(state().playing).toBe(true);
    fakes.heard.position = 120_000;
    state().pause();
    expect(state()).toMatchObject({ playing: false, position: 120_000 });
  });

  it("jumps while playing", async () => {
    await open({ vocal: oldVocal });
    await state().play();
    state().seek(240_000);
    expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 240_000);
    state().seek(500_000);
    expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 480_000);
    expect(state().playing).toBe(true);
  });

  it("goes back to the start at the end, and stays put when interrupted", async () => {
    await open({ vocal: oldVocal });
    await state().play();
    fakes.stopPlayback(100_000);
    expect(state()).toMatchObject({ playing: false, position: 100_000 });
    await state().play();
    fakes.stopPlayback(479_900);
    expect(state()).toMatchObject({ playing: false, position: 0 });
  });

  it("starts over when it was paused in the echo after the end, or moved there", async () => {
    await open({ vocal: oldVocal });
    await state().play();
    fakes.heard.position = 576_000;
    state().pause();
    expect(state().position).toBe(480_000);
    await state().play();
    expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 0);
    state().pause();
    state().seek(480_000);
    await state().play();
    expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 0);
  });

  it("does nothing without audio", async () => {
    await state().play();
    expect(fakes.player.play).not.toHaveBeenCalled();
  });

  it("explains when playback fails", async () => {
    await open({ vocal: oldVocal });
    fakes.player.play.mockRejectedValue(new EngineError("asset-missing"));
    await state().play();
    expect(state()).toMatchObject({ playing: false, message: { tone: "error" } });
  });
});

describe("sound", () => {
  /** Tuning and nothing else. */
  const tuneOnly = {
    presetId: "afro-snap",
    edits: { "afro-snap": [{ type: "pitch", bypass: false, params: { speedMs: 0 } }] },
  };
  const tuned = { modules: [expect.objectContaining({ type: "pitch" })] };
  const untuned = { modules: [] };

  /** Keeps every study waiting until the test settles it. */
  function holdStudies() {
    const studies: { vocal: string; finish(): void; fail(reason: unknown): void }[] = [];
    fakes.engine.prepareVoice.mockImplementation(({ id }) => {
      const study = deferred<undefined>();
      const finish = () => {
        study.resolve(undefined);
      };
      studies.push({ vocal: id, finish, fail: study.reject });
      return study.promise;
    });
    return studies;
  }

  it("plays the original until the voice is known, then the preset, without losing its place", async () => {
    const studies = holdStudies();
    await open({ vocal: oldVocal, ...tuneOnly });
    expect(state()).toMatchObject({ phase: "idle", voice: "studying" });
    await state().play();
    expect(fakes.player.play).toHaveBeenLastCalledWith(expect.objectContaining(untuned), 0);

    studies[0].finish();
    await vi.waitUntil(() => state().voice === "ready");
    expect(fakes.player.update).toHaveBeenLastCalledWith(expect.objectContaining(tuned));
    expect(fakes.player.play).toHaveBeenCalledOnce();
    expect(state().playing).toBe(true);
  });

  it("shows how far the study is", async () => {
    fakes.engine.prepareVoice.mockImplementation((_, options) => {
      options?.onProgress?.(0.4);
      return new Promise(() => undefined);
    });
    await open({ vocal: oldVocal });
    expect(state()).toMatchObject({ voice: "studying", voiceProgress: 0.4 });
  });

  it("studies a new vocal, and has nothing to study without one", async () => {
    await open({ beat });
    expect(state().voice).toBe("none");
    expect(fakes.engine.prepareVoice).not.toHaveBeenCalled();
    await state().importVocal(file());
    await vi.waitUntil(() => state().voice === "ready");
    expect(fakes.engine.prepareVoice.mock.lastCall?.[0]).toMatchObject({ id: "vocal-1" });
  });

  it("ignores the study of a vocal that was replaced", async () => {
    const studies = holdStudies();
    await open({ vocal: oldVocal });
    await state().importVocal(file());
    expect(studies.map(({ vocal }) => vocal)).toEqual(["old-vocal", "vocal-1"]);
    studies[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(state().voice).toBe("studying");
    studies[1].fail(new EngineError("internal", "Out of memory"));
    vi.spyOn(console, "error").mockReturnValue();
    await vi.waitUntil(() => state().voice === "failed");
  });

  it("studies the old vocal again when a new recording fails", async () => {
    const studies = holdStudies();
    await open({ vocal: oldVocal });
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    // The engine makes way for the singer.
    studies[0].fail(new EngineError("cancelled"));
    fakes.failTake(new EngineError("empty-file"));
    await done;
    expect(state().voice).toBe("studying");
    studies[1].finish();
    await vi.waitUntil(() => state().voice === "ready");
    expect(studies.map(({ vocal }) => vocal)).toEqual(["old-vocal", "old-vocal"]);
  });

  it("leaves the engine to the next studio once it is closed", async () => {
    const studies = holdStudies();
    const loading = deferred<ReturnType<typeof asset>>();
    fakes.engine.importFile.mockReturnValue(loading.promise);
    await open({ vocal: oldVocal });
    const importing = state().importBeat(file("Long.m4a"));
    const closing = state().close();

    studio = createStudioStore(fakes.deps);
    await open({ vocal: asset("next-vocal") });
    loading.resolve(asset("beat-1"));
    await Promise.all([importing, closing]);
    expect(studies.map(({ vocal }) => vocal)).toEqual(["old-vocal", "next-vocal"]);
  });

  it("goes on when something that another studio left behind interrupts it", async () => {
    const studies = holdStudies();
    await open({ vocal: oldVocal });
    studies[0].fail(new EngineError("cancelled"));
    await vi.waitUntil(() => studies.length === 2);
    studies[1].finish();
    await vi.waitUntil(() => state().voice === "ready");
  });

  it("studies the first vocal of a blank studio that was closed and used again", async () => {
    // In development, React does this to every studio.
    await state().close();
    await state().importVocal(file());
    await vi.waitUntil(() => state().voice === "ready");
  });

  it("exports with the preset while the study is still running", async () => {
    holdStudies();
    await open({ vocal: oldVocal, ...tuneOnly });
    await state().exportSong("mix", "wav");
    expect(fakes.engine.exportSong.mock.lastCall?.[0]).toMatchObject(tuned);
  });

  it("says when a vocal could not be studied, and can try again", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    fakes.engine.prepareVoice.mockRejectedValueOnce(new EngineError("internal", "Out of memory"));
    await open({ vocal: oldVocal, ...tuneOnly });
    await vi.waitUntil(() => state().voice === "failed");

    await state().exportSong("mix", "wav");
    expect(fakes.engine.exportSong.mock.lastCall?.[0]).toMatchObject(untuned);
    expect(state().message?.text).toContain("original");
    expect(state().voice).toBe("failed");
    expect(fakes.engine.prepareVoice).toHaveBeenCalledOnce();

    await state().studyVoice();
    expect(state().voice).toBe("ready");
  });

  it("saves the preset and the key with the project", async () => {
    const { id } = await open({ vocal: oldVocal });
    const key = { root: 9, scale: "minor" } as const;
    state().setPreset("afro-glide");
    state().setKey(key);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fakes.saved.get(id)).toMatchObject({ presetId: "afro-glide", pickedKey: key });
  });

  it("is heard at once when changed", async () => {
    await open({ vocal: oldVocal, edits: tuneOnly.edits });
    await vi.waitUntil(() => state().voice === "ready");
    await state().play();
    state().setPreset("afro-snap");
    expect(fakes.player.update).toHaveBeenLastCalledWith(expect.objectContaining(tuned));
  });

  describe("changed by hand", () => {
    const mixOf = (session?: RenderSession) => session?.modules.at(-1)?.params.mix;
    const softer = (modules: Modules) => withParam(modules, "reverb", "mix", 5);

    beforeEach(async () => {
      await open({ vocal: oldVocal, presetId: "natural" });
      await vi.waitUntil(() => state().voice === "ready");
    });

    it("is heard at once and saved shortly after", async () => {
      state().editSound(softer);
      expect(mixOf(fakes.player.update.mock.lastCall?.[0])).toBe(5);
      expect(state().isSaved).toBe(false);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fakes.saved.get(state().project.id)?.edits).toEqual(state().project.edits);
      expect(isChanged(state().project, "natural")).toBe(true);
    });

    it("can be brought back to the preset", () => {
      state().editSound(softer);
      state().resetSound();
      expect(mixOf(fakes.player.update.mock.lastCall?.[0])).toBe(20);
      expect(state().project.edits).toEqual({});
    });

    it("is in the file", async () => {
      state().editSound(softer);
      await state().exportSong("mix", "wav");
      expect(mixOf(fakes.engine.exportSong.mock.lastCall?.[0])).toBe(5);
    });
  });

  describe("compared with the original", () => {
    beforeEach(async () => {
      await open({ vocal: oldVocal, presetId: "natural" });
    });

    it("switches to the original and back", () => {
      state().hearOriginal(true);
      expect(state().hearsOriginal).toBe(true);
      expect(fakes.player.hearOriginal).toHaveBeenLastCalledWith(true);
      state().hearOriginal(false);
      expect(state().hearsOriginal).toBe(false);
      expect(fakes.player.hearOriginal).toHaveBeenLastCalledWith(false);
    });

    it.each([
      [
        "another card is chosen",
        () => {
          state().setPreset("trap-snap");
        },
      ],
      [
        "the sound is changed",
        () => {
          state().editSound((modules) => withoutEffect(modules, "eq"));
        },
      ],
      [
        "the key is changed",
        () => {
          state().setKey({ root: 0, scale: "major" });
        },
      ],
      ["a recording begins", () => void startRecording()],
      ["a vocal comes in", () => void state().importVocal(file())],
      ["it is exported", () => void state().exportSong("mix", "wav")],
    ])("goes back to the effects when %s", (_, act) => {
      state().hearOriginal(true);
      act();
      expect(state().hearsOriginal).toBe(false);
      expect(fakes.player.hearOriginal).toHaveBeenLastCalledWith(false);
    });
  });
});

describe("listening", () => {
  const known = { ...UNSURE, key: { root: 5, scale: "minor" } as const, tempo: 100 };
  const sound = { presetId: "afro-snap" };
  const heardBeat = { ...beat, study: known };

  /** Keeps every beat waiting until the test says what is heard in it. */
  function holdBeats() {
    const beats: { id: string; hear(study: BeatStudy): void; fail(reason: unknown): void }[] = [];
    fakes.engine.studyBeat.mockImplementation(({ id }, options) => {
      const { promise, resolve, reject } = deferred<BeatStudy>();
      options?.signal?.addEventListener("abort", () => {
        fakes.log.push(`let go of ${id}`);
        reject(new EngineError("cancelled"));
      });
      beats.push({ id, hear: resolve, fail: reject });
      return promise;
    });
    return beats;
  }

  const settle = () => vi.advanceTimersByTimeAsync(0);
  /** What the last session holds for one kind of effect. */
  const paramsIn = (session: RenderSession | undefined, type: string) =>
    session?.modules.find((module) => module.type === type)?.params;

  it("hears a new beat while it can already be played", async () => {
    const beats = holdBeats();
    await open({ vocal: oldVocal, ...sound });
    await state().importBeat(file("Afro.wav"));
    await settle();
    expect(state()).toMatchObject({ phase: "idle", isListening: true });
    await state().play();
    beats[0].hear(known);
    await vi.waitUntil(() => !state().isListening);
    const session = fakes.player.update.mock.lastCall?.[0];
    expect(paramsIn(session, "pitch")).toMatchObject({ root: "F", scale: "minor" });
    expect(paramsIn(session, "delay")).toMatchObject({ timeMs: 150 });
    expect(state().playing).toBe(true);
    expect(fakes.player.play).toHaveBeenCalledOnce();
    expect(fakes.saved.get(state().project.id)?.beat?.study).toEqual(known);
  });

  it("gets to know the voice first, then the beat, then the key of the voice", async () => {
    const beats = holdBeats();
    const voice = deferred<undefined>();
    fakes.engine.prepareVoice.mockReturnValue(voice.promise);
    fakes.engine.hearKey.mockResolvedValue({ key: { root: 2, scale: "major" }, cents: 5 });
    const { id } = await open({ vocal: newVocal, beat: newBeat });
    await settle();
    expect(state().isListening).toBe(true);
    expect(beats).toEqual([]);
    voice.resolve(undefined);
    await settle();
    expect(beats).toHaveLength(1);
    expect(fakes.engine.hearKey).not.toHaveBeenCalled();
    beats[0].hear(UNSURE);
    await settle();
    expect(fakes.saved.get(id)?.vocal?.sungKey).toEqual({
      key: { root: 2, scale: "major" },
      cents: 5,
    });
  });

  it("does not listen twice", async () => {
    await open({ vocal: oldVocal, beat: heardBeat });
    await settle();
    expect(state().isListening).toBe(false);
    expect(fakes.engine.studyBeat).not.toHaveBeenCalled();
    expect(fakes.engine.hearKey).not.toHaveBeenCalled();
    expect(fakes.log).toEqual([]);
  });

  it("lets go of a beat before it is deleted", async () => {
    holdBeats();
    await open({ beat: newBeat });
    await settle();
    await state().removeBeat();
    expect(fakes.log).toEqual([
      "let go of beat",
      "save vocal=undefined pending=undefined",
      "delete beat",
    ]);
    expect(state().isListening).toBe(false);
  });

  it("does not put an old answer on a new beat", async () => {
    const beats = holdBeats();
    await open({ beat: newBeat });
    await settle();
    const importing = state().importBeat(file("Next.wav"));
    beats[0].hear(known);
    await importing;
    await settle();
    expect(state().project.beat?.study).toBeUndefined();
    expect(beats.map(({ id }) => id)).toEqual(["beat", "beat-1"]);
    beats[1].hear(UNSURE);
    await settle();
    expect(state().project.beat).toMatchObject({ id: "beat-1", study: UNSURE });
  });

  it("listens again after a recording", async () => {
    const beats = holdBeats();
    await open({ beat: newBeat });
    await settle();
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    expect(state().isListening).toBe(false);
    expect(beats).toHaveLength(1);
    fakes.finishTake();
    await done;
    await settle();
    expect(beats).toHaveLength(2);
    beats[1].hear(known);
    await vi.waitUntil(() => state().project.vocal !== null && !state().isListening);
    expect(state().project.beat?.study).toEqual(known);
  });

  it("exports with what it hears", async () => {
    const beats = holdBeats();
    await open({ vocal: oldVocal, beat: newBeat, ...sound });
    await settle();
    const exporting = state().exportSong("mix", "wav");
    await settle();
    expect(state().phase).toBe("exporting");
    expect(fakes.engine.exportSong).not.toHaveBeenCalled();
    beats[0].hear(known);
    await exporting;
    const session = fakes.engine.exportSong.mock.lastCall?.[0];
    expect(paramsIn(session, "pitch")).toMatchObject({ root: "F" });
    expect(paramsIn(session, "delay")).toMatchObject({ timeMs: 150 });
    expect(beats).toHaveLength(1);
  });

  it("gives up waiting when the export is called off", async () => {
    const beats = holdBeats();
    await open({ vocal: oldVocal, beat: newBeat });
    await settle();
    const exporting = state().exportSong("mix", "wav");
    state().cancelTask();
    await exporting;
    expect(state()).toMatchObject({ phase: "idle", message: null, isListening: true });
    expect(fakes.engine.exportSong).not.toHaveBeenCalled();
    // The beat is still wanted, and nobody starts over.
    beats[0].hear(known);
    await vi.waitUntil(() => !state().isListening);
    expect(beats).toHaveLength(1);
    expect(state().project.beat?.study).toEqual(known);
  });

  it("leaves an older project alone until its audio changes", async () => {
    await open({ vocal: newVocal, beat: newBeat, isHeard: false });
    await settle();
    expect(state().isListening).toBe(false);
    expect(fakes.engine.studyBeat).not.toHaveBeenCalled();
    expect(fakes.engine.hearKey).not.toHaveBeenCalled();
    await state().importVocal(file());
    await settle();
    expect(fakes.engine.studyBeat).toHaveBeenCalledOnce();
    expect(fakes.engine.hearKey.mock.lastCall?.[0]).toMatchObject({ id: "vocal-1" });
  });

  it("goes on without a key when listening fails, and tries again on the next visit", async () => {
    const complaint = vi.spyOn(console, "error").mockReturnValue();
    fakes.engine.studyBeat.mockRejectedValue(new EngineError("internal", "Out of memory"));
    const project = await open({ vocal: newVocal, beat: newBeat });
    await settle();
    expect(complaint).toHaveBeenCalledOnce();
    expect(state()).toMatchObject({ isListening: false, message: null, voice: "ready" });
    expect(fakes.engine.hearKey).toHaveBeenCalledOnce();
    await state().exportSong("mix", "wav");
    expect(fakes.engine.exportSong).toHaveBeenCalledOnce();
    expect(fakes.engine.studyBeat).toHaveBeenCalledOnce();

    await state().close();
    studio = createStudioStore(fakes.deps);
    await state().open(project.id);
    await settle();
    expect(fakes.engine.studyBeat).toHaveBeenCalledTimes(2);
  });

  it("stops when the studio is closed, and saves nothing afterwards", async () => {
    const beats = holdBeats();
    await open({ beat: newBeat });
    await settle();
    await state().close();
    expect(fakes.log).toEqual(["let go of beat"]);
    beats[0].hear(known);
    await settle();
    expect(fakes.log).toEqual(["let go of beat"]);
  });

  it("hears the key of a voice that could be studied at the second try", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    fakes.engine.prepareVoice.mockRejectedValueOnce(new EngineError("internal", "Out of memory"));
    await open({ vocal: newVocal });
    await settle();
    expect(state().voice).toBe("failed");
    expect(fakes.engine.hearKey).not.toHaveBeenCalled();
    await state().studyVoice();
    await settle();
    expect(state().project.vocal?.sungKey).toBeNull();
  });

  it("takes a key and a tempo from the user at once", async () => {
    const { id } = await open({ vocal: oldVocal, beat: heardBeat, ...sound });
    state().hearOriginal(true);
    state().setTempo(120);
    expect(paramsIn(fakes.player.update.mock.lastCall?.[0], "delay")).toMatchObject({
      timeMs: 125,
    });
    expect(state().hearsOriginal).toBe(false);
    state().setKey("nearest");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fakes.saved.get(id)).toMatchObject({ pickedKey: "nearest", pickedTempo: 120 });
  });
});

describe("matching the tone of a voice", () => {
  const [own, other] = [toneOf(-2), toneOf(-1)];
  const natural = { vocal: oldVocal, presetId: "natural" };
  const match = { name: "Ada", tone: other, amount: 0.7, isOn: true };
  const soundTone = (presetId: string, tone: VoiceTone) => ({
    modules: presetOf({ presetId }).modules,
    tone,
  });
  const measured = {
    ...natural,
    vocal: { ...oldVocal, soundTones: { natural: soundTone("natural", own) } },
    toneMatch: match,
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const playedTone = () => fakes.player.update.mock.lastCall?.[0].mix.vocalTone;
  const measuredWith = () =>
    fakes.engine.measureSound.mock.calls.map(([session]) =>
      session.modules.map(({ type }) => type),
    );

  /** Keeps every measurement waiting until the test says what comes of it. */
  function holdTones() {
    const tones: { finish(tone: VoiceTone | null): void; fail(reason: unknown): void }[] = [];
    fakes.engine.measureSound.mockImplementation((_, options) => {
      const { promise, resolve, reject } = deferred<VoiceTone | null>();
      options?.signal?.addEventListener("abort", () => {
        reject(new EngineError("cancelled"));
      });
      tones.push({ finish: resolve, fail: reject });
      return promise;
    });
    return tones;
  }

  it("learns the voice, measures the song, and is heard and saved", async () => {
    const tones = holdTones();
    const { id } = await open(natural);
    await settle();
    await state().matchVoice(file("Ada.wav"));
    expect(state()).toMatchObject({ phase: "idle", isToneComing: true, matchProblem: null });
    expect(state().project.toneMatch).toEqual(match);
    expect(playedTone()).toBeNull();
    tones[0].finish(own);
    await settle();
    expect(state().isToneComing).toBe(false);
    expect(playedTone()).toEqual(toneCurve(own, other, 0.7));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fakes.saved.get(id)).toMatchObject({
      toneMatch: match,
      vocal: { soundTones: { natural: soundTone("natural", own) } },
    });
  });

  it("shows how far it is, and can be called off", async () => {
    fakes.engine.learnVoice.mockImplementation((_, options) => {
      options?.onProgress?.(0.4);
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => {
          reject(new EngineError("cancelled"));
        });
      });
    });
    await open(measured);
    await settle();
    const matching = state().matchVoice(file("Bo.wav"));
    await settle();
    expect(state()).toMatchObject({ phase: "matching", progress: 0.4 });
    state().cancelTask();
    await matching;
    expect(state()).toMatchObject({ phase: "idle", matchProblem: null, message: null });
    expect(state().project.toneMatch).toEqual(match);
  });

  it.each([
    [
      "has no voice in it",
      () => Promise.resolve({ tone: null, isWholeSong: true }),
      "We couldn't hear a voice in “Bo”. Try a recording of one person singing.",
    ],
    [
      "cannot be read",
      () => Promise.reject(new EngineError("unsupported-file")),
      describeError("unsupported-file"),
    ],
  ])("keeps the old match when the recording %s, and says so", async (_, learn, problem) => {
    fakes.engine.learnVoice.mockImplementationOnce(learn);
    await open(measured);
    await settle();
    await state().matchVoice(file("Bo.wav"));
    expect(state()).toMatchObject({ phase: "idle", matchProblem: problem, message: null });
    expect(state().wholeSong).toBeNull();
    expect(state().project.toneMatch).toEqual(match);
    await state().matchVoice(file("Bo.wav"));
    expect(state()).toMatchObject({ matchProblem: null, project: { toneMatch: { name: "Bo" } } });
  });

  it("forgets what went wrong once the sound is changed", async () => {
    fakes.engine.learnVoice.mockResolvedValue({ tone: null, isWholeSong: false });
    await open(measured);
    await state().matchVoice(file("Bo.wav"));
    expect(state().matchProblem).not.toBeNull();
    state().setToneMatch({ amount: 0.5 });
    expect(state().matchProblem).toBeNull();
  });

  it("asks before it uses a whole song", async () => {
    fakes.engine.learnVoice.mockResolvedValue({ tone: own, isWholeSong: true });
    await open(measured);
    await settle();
    await state().matchVoice(file("Album.wav"));
    expect(state().wholeSong).toEqual({ name: "Album", tone: own });
    expect(state().project.toneMatch).toEqual(match);
    state().answerWholeSong(false);
    expect(state()).toMatchObject({ wholeSong: null, project: { toneMatch: match } });
    await state().matchVoice(file("Album.wav"));
    state().answerWholeSong(true);
    expect(state().wholeSong).toBeNull();
    expect(state().project.toneMatch).toEqual({ ...match, name: "Album", tone: own });
  });

  it("measures the first match right after the answer about a whole song", async () => {
    fakes.engine.learnVoice.mockResolvedValue({ tone: other, isWholeSong: true });
    await open(natural);
    await settle();
    await state().matchVoice(file("Album.wav"));
    await settle();
    expect(fakes.engine.measureSound).not.toHaveBeenCalled();
    state().answerWholeSong(true);
    await settle();
    expect(playedTone()).toEqual(toneCurve(own, other, 0.7));
  });

  it("changes and goes at once", async () => {
    await open(measured);
    await settle();
    state().setToneMatch({ amount: 0.25 });
    expect(playedTone()).toEqual(toneCurve(own, other, 0.25));
    state().setToneMatch({ amount: 7 });
    expect(state().project.toneMatch?.amount).toBe(1);
    state().setToneMatch({ isOn: false });
    expect(playedTone()).toBeNull();
    state().removeToneMatch();
    expect(state().project.toneMatch).toBeNull();
    await settle();
    expect(fakes.engine.measureSound).not.toHaveBeenCalled();
  });

  it("measures each sound once, and a new take afresh", async () => {
    await open(measured);
    await settle();
    expect(fakes.engine.measureSound).not.toHaveBeenCalled();
    for (const presetId of ["afro-snap", "natural", "afro-snap"]) {
      state().setPreset(presetId);
      await settle();
    }
    expect(measuredWith()).toEqual([expect.arrayContaining(["pitch"])]);
    await state().importVocal(file());
    await settle();
    expect(fakes.engine.measureSound).toHaveBeenCalledTimes(2);
    expect(fakes.engine.measureSound.mock.lastCall?.[0].vocal).toMatchObject({ id: "vocal-1" });
  });

  it("measures the next sound when it is chosen while another is measured", async () => {
    const tones = holdTones();
    await open({ ...natural, toneMatch: match });
    await settle();
    state().setPreset("afro-snap");
    await settle();
    expect(tones).toHaveLength(1);
    tones[0].finish(own);
    await settle();
    expect(tones).toHaveLength(2);
    expect(state().isToneComing).toBe(true);
    tones[1].finish(other);
    await settle();
    expect(state().project.vocal?.soundTones).toEqual({
      natural: soundTone("natural", own),
      "afro-snap": soundTone("afro-snap", other),
    });
    expect(state().isToneComing).toBe(false);
  });

  it("measures nothing where the match does not count", async () => {
    await open({ ...natural, presetId: "clean", toneMatch: match });
    await settle();
    state().setPreset("telephone");
    state().setToneMatch({ isOn: false });
    state().setPreset("natural");
    await settle();
    expect(fakes.engine.measureSound).not.toHaveBeenCalled();
    expect(state().isToneComing).toBe(false);
    state().setToneMatch({ isOn: true });
    await settle();
    expect(fakes.engine.measureSound).toHaveBeenCalledOnce();
  });

  it("lets a new match go first, and measures after it", async () => {
    const tones = holdTones();
    await open({ ...natural, toneMatch: match });
    await settle();
    await state().matchVoice(file("Bo.wav"));
    await settle();
    expect(tones).toHaveLength(2);
    // Learning the other voice has ended the study of this one.
    expect(fakes.engine.prepareVoice).toHaveBeenCalledTimes(2);
    tones[1].finish(own);
    await settle();
    expect(playedTone()).toEqual(toneCurve(own, other, 0.7));
  });

  it("waits for the tone before an export", async () => {
    const tones = holdTones();
    await open({ ...natural, toneMatch: match });
    await settle();
    const exporting = state().exportSong("mix", "wav");
    await settle();
    expect(fakes.engine.exportSong).not.toHaveBeenCalled();
    tones[0].finish(own);
    await exporting;
    expect(fakes.engine.exportSong.mock.lastCall?.[0].mix.vocalTone).toEqual(
      toneCurve(own, other, 0.7),
    );
  });

  it.each([
    ["could not be measured", () => Promise.reject(new EngineError("internal", "Out of memory"))],
    ["has hardly any singing in it", () => Promise.resolve(null)],
  ])("says that an export is without the match when the take %s", async (_, measure) => {
    vi.spyOn(console, "error").mockReturnValue();
    fakes.engine.measureSound.mockImplementation(measure);
    await open({ ...natural, toneMatch: match });
    await settle();
    await state().exportSong("mix", "wav");
    const text = "Your WAV is saved without the tone match. Look in your downloads.";
    expect(state().message).toEqual({ tone: "info", text });
    state().setToneMatch({ isOn: false });
    await state().exportSong("mix", "wav");
    expect(state().message?.text).toBe("Your WAV is saved. Look in your downloads.");
  });

  it("measures a sound that is chosen during an export", async () => {
    const exported = deferred<File>();
    fakes.engine.exportSong.mockReturnValue(exported.promise);
    await open(measured);
    await settle();
    const exporting = state().exportSong("mix", "wav");
    state().setPreset("afro-snap");
    await settle();
    expect(state().project.vocal?.soundTones).toHaveProperty("afro-snap");
    exported.resolve(new File([], "export"));
    await exporting;
  });

  it("goes on without a tone that could not be measured, until the next visit", async () => {
    const complaint = vi.spyOn(console, "error").mockReturnValue();
    fakes.engine.measureSound.mockRejectedValueOnce(new EngineError("internal", "Out of memory"));
    const project = await open({ ...natural, toneMatch: match });
    await settle();
    expect(complaint).toHaveBeenCalledOnce();
    expect(state()).toMatchObject({ isToneComing: false, message: null });
    state().setPreset("afro-snap");
    await settle();
    state().setPreset("natural");
    await settle();
    expect(playedTone()).toBeNull();
    expect(fakes.engine.measureSound).toHaveBeenCalledTimes(2);

    await state().close();
    studio = createStudioStore(fakes.deps);
    await state().open(project.id);
    await settle();
    expect(state().project.vocal?.soundTones).toHaveProperty("natural");
  });

  it("is not on its way while the voice cannot be studied", async () => {
    vi.spyOn(console, "error").mockReturnValue();
    fakes.engine.prepareVoice.mockRejectedValueOnce(new EngineError("internal", "Out of memory"));
    await open({ ...natural, toneMatch: match });
    await settle();
    expect(state()).toMatchObject({ voice: "failed", isToneComing: false });
    expect(fakes.engine.measureSound).not.toHaveBeenCalled();
    await state().studyVoice();
    await settle();
    expect(playedTone()).toEqual(toneCurve(own, other, 0.7));
  });
});

describe("mixing", () => {
  it("is heard at once and saved shortly after", async () => {
    await open({ vocal: oldVocal, beat });
    state().setBeatGain(-12);
    state().setBeatMuted(true);
    state().setDuck(6);
    state().setNudge(40);
    expect(fakes.player.update.mock.lastCall?.[0].mix).toEqual({
      vocalOffsetFrames: 1_920,
      beatGainDb: -12,
      beatMuted: true,
      duckDb: 6,
      vocalTrimDb: 0,
      vocalTone: null,
    });
    expect(fakes.log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fakes.log).toHaveLength(1);
    expect(fakes.saved.get(state().project.id)).toMatchObject({ nudgeMs: 40, beatGainDb: -12 });
  });

  it("remembers a take's nudge for the next one, within its limits", async () => {
    await open({ vocal: oldVocal, beat, isSungToBeat: true });
    state().setNudge(9_999);
    expect(state().project.nudgeMs).toBe(500);
    expect(fakes.deps.deviceSettings.lastNudgeMs).toBe(500);
  });

  it("does not learn anything about the device from nudging an uploaded vocal", async () => {
    await open({ vocal: oldVocal, beat });
    state().setNudge(120);
    expect(fakes.deps.deviceSettings.lastNudgeMs).toBe(0);
  });

  it("keeps the beat level within its limits", async () => {
    await open({ vocal: oldVocal, beat });
    state().setBeatGain(40);
    expect(state().project.beatGainDb).toBe(6);
  });

  it("keeps ducking within its limits", async () => {
    await open({ vocal: oldVocal, beat });
    state().setDuck(40);
    expect(state().project.duckDb).toBe(12);
    state().setDuck(-1);
    expect(state().project.duckDb).toBe(0);
  });

  it("shows whether everything is saved", async () => {
    await open({ vocal: oldVocal, beat });
    expect(state().isSaved).toBe(true);
    state().setBeatGain(-3);
    expect(state().isSaved).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(state().isSaved).toBe(true);
  });

  it("keeps a change made while something else is being saved", async () => {
    await open({ vocal: oldVocal });
    const save = deferred<undefined>();
    fakes.deps.projects.save.mockImplementationOnce(() => save.promise);
    const importing = state().importBeat(file("Slow.mp3"));
    await vi.waitUntil(() => fakes.deps.projects.save.mock.calls.length > 0);
    state().rename("Final mix");
    save.resolve(undefined);
    await importing;
    expect(state().project).toMatchObject({ name: "Final mix", beat: { name: "Slow" } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fakes.saved.get(state().project.id)).toEqual(state().project);
  });

  it("is all saved once a project that was named first gets its take", async () => {
    state().rename("Hook");
    expect(state().isSaved).toBe(false);
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    fakes.finishTake();
    await done;
    expect(fakes.saved.get(state().project.id)?.name).toBe("Hook");
    expect(state().isSaved).toBe(true);
  });

  it("never lets an older version be written last", async () => {
    await open({ vocal: oldVocal });
    const slow = deferred<undefined>();
    const save = fakes.deps.projects.save.getMockImplementation();
    fakes.deps.projects.save.mockImplementationOnce(async (project) => {
      await slow.promise;
      await save?.(project);
    });
    state().rename("Final mix");
    const saving = state().save();
    await vi.waitUntil(() => fakes.deps.projects.save.mock.calls.length > 0);
    const importing = state().importBeat(file("Slow.mp3"));
    await vi.advanceTimersByTimeAsync(0);
    slow.resolve(undefined);
    await Promise.all([saving, importing]);
    expect(fakes.saved.get(state().project.id)).toEqual(state().project);
    expect(state().project.beat).not.toBeNull();
  });

  it("does not lose the last change when the studio closes", async () => {
    await open({ vocal: oldVocal, beat });
    state().rename("  Final mix ");
    await state().close();
    expect(fakes.saved.get(state().project.id)?.name).toBe("Final mix");
  });

  it("can save at once, for when the page is about to go away", async () => {
    await open({ vocal: oldVocal, beat });
    state().setBeatGain(-6);
    await state().save();
    expect(fakes.saved.get(state().project.id)?.beatGainDb).toBe(-6);
  });

  it("does not accept an empty name", async () => {
    await open({ vocal: oldVocal, name: "Keep me" });
    state().rename("   ");
    expect(state().project.name).toBe("Keep me");
  });
});

describe("exporting", () => {
  it("hands over a named file", async () => {
    await open({ ...withBeat(createProject(0), beat), vocal: oldVocal, name: "Hook: v2/final" });
    await state().exportSong("mix", "wav");
    expect(fakes.engine.exportSong.mock.lastCall?.[1]).toBe("mix");
    expect(fakes.deps.saveFile).toHaveBeenCalledWith(expect.any(File), "Hook v2final.wav");
    await state().exportSong("vocal", "wav");
    expect(fakes.deps.saveFile).toHaveBeenLastCalledWith(
      expect.any(File),
      "Hook v2final (vocal).wav",
    );
    expect(state()).toMatchObject({ phase: "idle", message: { tone: "info" } });
  });

  it("makes the format that was asked for, and says so", async () => {
    await open({ vocal: oldVocal, name: "Hook" });
    const { promise, resolve } = deferred<File>();
    fakes.engine.exportSong.mockReturnValueOnce(promise);
    const exporting = state().exportSong("mix", "mp3");
    expect(state()).toMatchObject({ phase: "exporting", exportingAs: "mp3" });
    resolve(new File([], "export"));
    await exporting;
    expect(fakes.engine.exportSong.mock.lastCall?.[2]).toBe("mp3");
    expect(fakes.deps.saveFile).toHaveBeenLastCalledWith(expect.any(File), "Hook.mp3");
    expect(state().message?.text).toBe("Your MP3 is saved. Look in your downloads.");
  });

  it("offers what the browser can make", async () => {
    const fresh = createStudioStore(fakes.deps);
    expect(fresh.getState().exportFormats).toEqual(["mp3", "wav"]);
    await vi.waitUntil(() => fresh.getState().exportFormats.length > 2);
    expect(fresh.getState().exportFormats).toEqual(["mp3", "m4a", "wav"]);
  });

  it("remembers the format for songs and for vocals apart", async () => {
    await open({ ...withBeat(createProject(0), beat), vocal: oldVocal });
    expect(state().lastFormats).toEqual({ mix: "mp3", vocal: "wav" });
    await state().exportSong("mix", "wav");
    await state().exportSong("vocal", "m4a");
    expect(state().lastFormats).toEqual({ mix: "wav", vocal: "m4a" });
    const later = createStudioStore(fakes.deps);
    expect(later.getState().lastFormats).toEqual({ mix: "wav", vocal: "m4a" });
  });

  it("says what to do when the MP3 maker cannot be loaded", async () => {
    await open({ vocal: oldVocal });
    fakes.engine.exportSong.mockRejectedValueOnce(new EngineError("encoder-missing"));
    await state().exportSong("mix", "mp3");
    expect(state()).toMatchObject({ phase: "idle", message: { tone: "error" } });
    expect(state().message?.text).toContain("choose WAV");
    expect(fakes.deps.saveFile).not.toHaveBeenCalled();
  });
});

describe("messages", () => {
  const codes: Record<EngineErrorCode, true> = {
    "unsupported-file": true,
    "empty-file": true,
    "too-long": true,
    "storage-full": true,
    "storage-unavailable": true,
    "asset-busy": true,
    "asset-missing": true,
    "mic-blocked": true,
    "mic-missing": true,
    "mic-busy": true,
    "mic-unsupported": true,
    "mic-lost": true,
    "encoder-missing": true,
    cancelled: true,
    internal: true,
  };

  it("exist for every error, except for something the user called off", () => {
    for (const code of Object.keys(codes) as EngineErrorCode[]) {
      if (code === "cancelled") expect(describeError(code)).toBeNull();
      else expect(describeError(code)?.length).toBeGreaterThan(20);
    }
  });

  it("can be dismissed", async () => {
    fakes.recorder.open.mockRejectedValue(new EngineError("mic-missing"));
    await state().record();
    state().dismissMessage();
    expect(state().message).toBeNull();
  });
});

describe("the notes that were sung", () => {
  const C_MAJOR = { root: 0, scale: "major" } as const;
  const A_MINOR = { root: 9, scale: "minor" } as const;
  const settle = () => vi.advanceTimersByTimeAsync(0);

  const missAt = (startFrame: number, endFrame = startFrame + 24_000): SungNote => ({
    startFrame,
    endFrame,
    note: 60,
    miss: { startFrame, endFrame, cents: -40, where: "all" },
  });
  const sung = (...notes: SungNote[]): Singing => ({
    line: new Float32Array(),
    notes,
    hasHeldNotes: true,
  });

  /** Keeps every question waiting until the test answers it. */
  function holdQuestions() {
    const questions: {
      key: unknown;
      vocalId: string;
      signal: AbortSignal | undefined;
      answer(singing: Singing): void;
      fail(reason: unknown): void;
    }[] = [];
    fakes.engine.studySinging.mockImplementation(({ id }, { key }, options) => {
      const { promise, resolve, reject } = deferred<Singing>();
      const signal = options?.signal;
      questions.push({ key, vocalId: id, signal, answer: resolve, fail: reject });
      return promise;
    });
    return questions;
  }

  /** Opens a song with its notes in view. */
  async function openSung(changes: Partial<Project> = {}) {
    fakes.engine.studySinging.mockResolvedValue(sung(missAt(240_000)));
    const project = await open({ vocal: oldVocal, ...changes });
    await settle();
    state().openPitch();
    await settle();
    return project;
  }

  it("are worked out only while they are in view", async () => {
    const { id } = await open({ vocal: oldVocal, pickedKey: C_MAJOR });
    await settle();
    expect(fakes.engine.studySinging).not.toHaveBeenCalled();
    const answer = sung(missAt(0), { ...missAt(48_000), miss: null });
    fakes.engine.studySinging.mockResolvedValue(answer);
    state().openPitch();
    expect(state()).toMatchObject({ isPitchOpen: true, singing: null });
    await settle();
    expect(state().singing).toBe(answer);
    expect(fakes.saved.get(id)?.vocal?.offNotes).toEqual({
      count: 1,
      key: C_MAJOR,
      beatId: null,
    });
    state().closePitch();
    expect(state()).toMatchObject({ isPitchOpen: false, singing: null });
    state().setKey(A_MINOR);
    await settle();
    expect(fakes.engine.studySinging).toHaveBeenCalledOnce();
  });

  it("are not saved again when nothing is new", async () => {
    await openSung();
    fakes.log.length = 0;
    state().closePitch();
    state().openPitch();
    await settle();
    expect(state().singing).not.toBeNull();
    expect(fakes.log).toEqual([]);
  });

  it("are not counted when hardly a note was held", async () => {
    const { id } = await open({ vocal: oldVocal });
    await settle();
    state().openPitch();
    await settle();
    expect(state().singing).toEqual(NOTHING_SUNG);
    expect(fakes.saved.get(id)?.vocal?.offNotes).toBeUndefined();
  });

  it("are never those of an old question", async () => {
    const questions = holdQuestions();
    const { id } = await open({ vocal: oldVocal, pickedKey: C_MAJOR });
    await settle();
    state().openPitch();
    state().setKey(A_MINOR);
    expect(questions.map(({ key }) => key)).toEqual([C_MAJOR, A_MINOR]);
    expect(questions[0].signal?.aborted).toBe(true);
    questions[0].answer(sung(missAt(0), missAt(48_000)));
    await settle();
    expect(state().singing).toBeNull();
    expect(fakes.saved.get(id)?.vocal?.offNotes).toBeUndefined();
    questions[1].answer(sung(missAt(0)));
    await settle();
    expect(state().singing?.notes).toHaveLength(1);
    expect(fakes.saved.get(id)?.vocal?.offNotes).toMatchObject({ count: 1, key: A_MINOR });
  });

  it("wait for the key of the song", async () => {
    const heard = deferred<BeatStudy>();
    fakes.engine.studyBeat.mockReturnValue(heard.promise);
    const sungKey = deferred<null>();
    fakes.engine.hearKey.mockReturnValue(sungKey.promise);
    await open({ vocal: newVocal, beat: newBeat });
    await settle();
    state().openPitch();
    await settle();
    expect(state().voice).toBe("ready");
    expect(fakes.engine.studySinging).not.toHaveBeenCalled();
    heard.resolve({ ...UNSURE, key: A_MINOR });
    await settle();
    expect(fakes.engine.studySinging).not.toHaveBeenCalled();
    sungKey.resolve(null);
    await settle();
    expect(fakes.engine.studySinging).toHaveBeenCalledOnce();
    expect(fakes.engine.studySinging.mock.lastCall?.[1]).toMatchObject({ key: A_MINOR });
  });

  it("do not wait for ever when the key cannot be heard", async () => {
    fakes.engine.hearKey.mockRejectedValue(new EngineError("asset-missing"));
    await open({ vocal: newVocal });
    state().openPitch();
    await settle();
    expect(fakes.engine.studySinging).toHaveBeenCalledOnce();
  });

  it("are asked for again after something else needed the voice", async () => {
    const questions = holdQuestions();
    await open({ vocal: oldVocal });
    await settle();
    state().openPitch();
    questions[0].fail(new EngineError("cancelled"));
    await settle();
    await state().importBeat(file());
    await settle();
    expect(questions).toHaveLength(2);
    expect(state().hasNoSinging).toBe(false);
  });

  it("say so when they cannot be worked out, and can be tried again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await open({ vocal: oldVocal });
    await settle();
    fakes.engine.studySinging.mockRejectedValueOnce(new Error("Out of memory"));
    state().openPitch();
    await settle();
    expect(state()).toMatchObject({ singing: null, hasNoSinging: true, message: null });
    expect(fakes.engine.studySinging).toHaveBeenCalledOnce();
    state().closePitch();
    state().openPitch();
    expect(state().hasNoSinging).toBe(false);
    await settle();
    expect(state().singing).not.toBeNull();
  });

  it("go out of view for a recording, which knows the count of the take before", async () => {
    await openSung({ pickedKey: C_MAJOR });
    const done = startRecording();
    await vi.waitUntil(() => state().phase === "recording");
    expect(state()).toMatchObject({ isPitchOpen: false, singing: null });
    fakes.finishTake();
    await done;
    expect(state().project.lastOffNotes).toMatchObject({ count: 1, key: C_MAJOR });
  });

  it("go out of view with another vocal, and when the studio is left", async () => {
    await openSung();
    await state().importVocal(file());
    expect(state().isPitchOpen).toBe(false);
    await settle();
    state().openPitch();
    await state().close();
    expect(state().isPitchOpen).toBe(false);
  });

  describe("and the spots in them", () => {
    /** A miss of half a second, five seconds into the vocal. */
    const note = missAt(240_000);
    const playsOriginal = () => fakes.player.hearOriginal.mock.lastCall?.[0] ?? false;

    it("play from two seconds before to one after", async () => {
      await openSung({
        beat,
        vocalOffsetFrames: 72_000,
        nudgeMs: -40,
        isSungToBeat: true,
      });
      const start = 72_000 - 1_920;
      state().playSpot(note);
      expect(fakes.player.play).toHaveBeenLastCalledWith(
        expect.anything(),
        start + 240_000 - 96_000,
        start + 264_000 + 48_000,
      );
      expect(state()).toMatchObject({ playing: true, playingSpot: note, hearsOriginal: true });
      expect(playsOriginal()).toBe(true);
    });

    it("never begin before the song", async () => {
      await openSung();
      state().playSpot(missAt(38_400));
      expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 0, 110_400);
    });

    it("begin again after they ended", async () => {
      await openSung();
      state().playSpot(note);
      fakes.stopPlayback(312_000);
      const over = { playing: false, playingSpot: null, hearsOriginal: false, position: 144_000 };
      expect(state()).toMatchObject(over);
      expect(playsOriginal()).toBe(false);
      await state().play();
      expect(fakes.player.play).toHaveBeenLastCalledWith(expect.anything(), 144_000);

      state().playSpot(note);
      fakes.heard.position = 200_000;
      state().playSpot(note);
      expect(state()).toMatchObject(over);
    });

    it.each<[string, () => void, object]>([
      [
        "a pause",
        () => {
          state().pause();
        },
        { playing: false, position: 200_000 },
      ],
      [
        "a jump",
        () => {
          state().seek(20_000);
        },
        { playing: true, position: 20_000 },
      ],
      ["play", () => void state().play(), { playing: true }],
      [
        "a new key",
        () => {
          state().setKey(A_MINOR);
        },
        { playing: false },
      ],
      [
        "another sound",
        () => {
          state().setPreset("telephone");
        },
        { playing: false },
      ],
      [
        "closing the view",
        () => {
          state().closePitch();
        },
        { playing: false },
      ],
      ["an import", () => void state().importBeat(file()), { playing: false }],
    ])("bring the sound back after %s", async (_, act, expected) => {
      await openSung();
      state().playSpot(note);
      fakes.heard.position = 200_000;
      act();
      expect(state()).toMatchObject({ ...expected, playingSpot: null, hearsOriginal: false });
      expect(playsOriginal()).toBe(false);
      // Whatever plays now goes on to the end of the song.
      if (state().playing) expect(fakes.player.play.mock.lastCall?.[2]).toBeUndefined();
    });

    it("follow each other without the sound in between", async () => {
      await openSung();
      const next = missAt(400_000);
      state().playSpot(note);
      state().playSpot(next);
      expect(state()).toMatchObject({ playingSpot: next, hearsOriginal: true });
      expect(fakes.player.hearOriginal).toHaveBeenCalledOnce();
      state().pause();
      expect(state().hearsOriginal).toBe(false);
    });

    it("leave the original on if it was on before", async () => {
      await openSung();
      state().hearOriginal(true);
      state().playSpot(note);
      state().playSpot(missAt(400_000));
      fakes.stopPlayback(300_000);
      expect(state()).toMatchObject({ playingSpot: null, hearsOriginal: true });
    });

    it("stay as they were sung when the button for the original is let go", async () => {
      await openSung();
      state().playSpot(note);
      state().hearOriginal(false);
      expect(state()).toMatchObject({ playingSpot: note, hearsOriginal: true });
      expect(playsOriginal()).toBe(true);
      fakes.stopPlayback(300_000);
      expect(state().hearsOriginal).toBe(false);
    });

    it("leave the original off if it was switched off meanwhile", async () => {
      await openSung();
      state().hearOriginal(true);
      state().playSpot(note);
      state().hearOriginal(false);
      expect(state().hearsOriginal).toBe(true);
      fakes.stopPlayback(300_000);
      expect(state()).toMatchObject({ playingSpot: null, hearsOriginal: false });
    });

    it("are over when they cannot be played", async () => {
      await openSung();
      fakes.player.play.mockRejectedValueOnce(new EngineError("asset-missing"));
      state().playSpot(note);
      await settle();
      expect(state()).toMatchObject({ playing: false, playingSpot: null, hearsOriginal: false });
      expect(state().message).toMatchObject({ tone: "error" });
    });
  });
});
