import {
  MAX_TAKE_FRAMES,
  SAMPLE_RATE,
  type Modules,
  type Singing,
  type SongKey,
  type SungNote,
} from "@howlsai/engine";
import {
  EngineError,
  toEngineError,
  type EngineErrorCode,
  type AudioAsset,
  type EngineClient,
  type ExportFormat,
  type ExportMode,
  type ImportOptions,
  type RenderSession,
  type Take,
  type TrackKind,
} from "@howlsai/engine/web";
import { createStore, type StoreApi } from "zustand";
import {
  clampAmount,
  clampBeatGain,
  clampDuck,
  clampNudge,
  createProject,
  isMeasured,
  lengthInFrames,
  titleOf,
  toRenderSession,
  usesVoiceEffects,
  vocalStart,
  withBeat,
  withEdit,
  withLoudness,
  withOffNotes,
  withoutBeat,
  withoutEdit,
  withPickedKey,
  withPickedTempo,
  withTake,
  withToneMatch,
  withUploadedVocal,
  type PendingTake,
  type Project,
  type ToneMatch,
} from "../projects/project";
import type { LockProject } from "../projects/project-lock";
import type { ProjectRepository } from "../projects/project-repository";
import { isSameKey } from "../projects/same-key";
import { pitchReference } from "../projects/song-facts";
import { isMatched } from "../projects/song-tone";
import { describeError, describeTakeEnd, noVoiceIn } from "./error-messages";
import { FORMAT_NAMES, type Formats } from "./export-formats";
import { formatTime } from "./format";
import { createSingingWatcher, type SingingQuestion } from "./singing-watcher";
import { createSongListener } from "./song-listener";

const COUNT_IN = [3, 2, 1];
const COUNT_IN_STEP_MS = 1_000;
const AUTOSAVE_MS = 1_000;
/** With less room than this, recording is not worth starting. */
const MIN_TAKE_FRAMES = 30 * SAMPLE_RATE;
/** Playback that stops this close to the end has finished; the rest is the device's own delay. */
const END_TOLERANCE_FRAMES = SAMPLE_RATE / 2;
/** What is played around a missed note: enough to know the place, and to sing along the next time. */
const BEFORE_SPOT_FRAMES = 2 * SAMPLE_RATE;
const AFTER_SPOT_FRAMES = SAMPLE_RATE;

export interface StudioDeps {
  readonly engine: EngineClient;
  readonly projects: ProjectRepository;
  readonly lockProject: LockProject;
  /** What was learned about this device, kept between visits. */
  readonly deviceSettings: { lastNudgeMs: number; lastFormats: Formats };
  saveFile(file: File, name: string): void;
  wait(milliseconds: number): Promise<void>;
}

export type StudioPhase =
  | "loading"
  /** There is no project with this id. */
  | "missing"
  /** The project is open in another tab. */
  | "busy"
  | "idle"
  | "importing"
  /** Waiting for the microphone. */
  | "preparing"
  | "countdown"
  | "recording"
  | "saving"
  /** Learning the tone of another voice. */
  | "matching"
  | "exporting";

/** Whether the voice in the vocal is known, which voice effects need. */
export type VoiceState =
  /** There is no vocal. */
  "none" | "studying" | "ready" | "failed";

export interface StudioMessage {
  readonly tone: "error" | "info";
  readonly text: string;
}

/** A take that is on the device but not in the project yet. */
export type NewTake = Pick<Take, "asset" | "vocalOffsetFrames">;

/** What goes on in the background: first the voice, then the beat, then the key and the tone. */
interface Listening {
  readonly control: AbortController;
  /** The part that can be called off. It has let go of the audio once this resolves. */
  hearing?: Promise<void>;
  done?: Promise<void>;
}

/** A missed note that is being played as it was sung. */
interface Spot {
  readonly note: SungNote;
  readonly from: number;
  /** Whether the original stays on afterwards. */
  keepsOriginal: boolean;
}

export interface StudioState {
  readonly phase: StudioPhase;
  readonly project: Project;
  /** Whether the project exists on this device. A blank one is only stored once it has audio. */
  readonly isStored: boolean;
  /** Whether the stored project has every change. */
  readonly isSaved: boolean;
  /** How far an import, a match or an export is, from 0 to 1. */
  readonly progress: number | null;
  /** What this browser can make. */
  readonly exportFormats: readonly ExportFormat[];
  /** The formats of the last exports. */
  readonly lastFormats: Formats;
  /** The format of the export under way, or of the last one. */
  readonly exportingAs: ExportFormat | null;
  readonly countdown: number | null;
  /** Until the voice is known, the original plays in place of the preset. */
  readonly voice: VoiceState;
  /** How far the study of the voice is, from 0 to 1. It stays at 0 if there is little to do. */
  readonly voiceProgress: number;
  /** Whether the key and the tempo of the beat are still to come. */
  readonly isListening: boolean;
  /** Whether the tone of the voice is still to come, which a match needs. */
  readonly isToneComing: boolean;
  /** A recording that sounds like more than a voice. The user has to decide. */
  readonly wholeSong: Pick<ToneMatch, "name" | "tone"> | null;
  /** Why the last recording could not be matched. */
  readonly matchProblem: string | null;
  readonly message: StudioMessage | null;
  /** A take that was cut off while another one exists. The user has to choose. */
  readonly recoveredTake: NewTake | null;
  readonly playing: boolean;
  /** Where playback starts next, in frames. */
  readonly position: number;
  /** Whether the vocal is heard without its effects, to compare. An export always has them. */
  readonly hearsOriginal: boolean;
  /** Whether the notes that were sung are in view. */
  readonly isPitchOpen: boolean;
  /** The notes that were sung, or null until they are worked out. */
  readonly singing: Singing | null;
  /** Whether they could not be worked out. */
  readonly hasNoSinging: boolean;
  /** The missed note that is being played. */
  readonly playingSpot: SungNote | null;

  readonly open: (id: string) => Promise<void>;
  readonly importVocal: (file: File) => Promise<void>;
  readonly importBeat: (file: File) => Promise<void>;
  readonly removeBeat: () => Promise<void>;
  /** Learns the tone of the voice in a file, and gives it to this one. */
  readonly matchVoice: (file: File) => Promise<void>;
  readonly answerWholeSong: (isWanted: boolean) => void;
  readonly setToneMatch: (change: Partial<Pick<ToneMatch, "amount" | "isOn">>) => void;
  readonly removeToneMatch: () => void;
  /** Calls off the import, match or export that is under way. */
  readonly cancelTask: () => void;
  /** Resolves once the take is saved, or recording was given up. */
  readonly record: () => Promise<void>;
  /** Ends the take, or calls it off if it has not begun. */
  readonly stopRecording: () => void;
  readonly chooseTake: (choice: "old" | "new") => Promise<void>;
  readonly play: () => Promise<void>;
  readonly pause: () => void;
  readonly seek: (frame: number) => void;
  readonly setBeatGain: (decibels: number) => void;
  readonly setBeatMuted: (muted: boolean) => void;
  readonly setDuck: (decibels: number) => void;
  readonly setNudge: (milliseconds: number) => void;
  readonly setPreset: (id: string) => void;
  /** Changes the effects of the chosen preset, in this project only. */
  readonly editSound: (change: (modules: Modules) => Modules) => void;
  /** Brings the chosen preset back to how it was. */
  readonly resetSound: () => void;
  readonly hearOriginal: (isOn: boolean) => void;
  readonly openPitch: () => void;
  readonly closePitch: () => void;
  /** Plays a missed note as it was sung, with what is around it, or stops that. */
  readonly playSpot: (note: SungNote) => void;
  readonly setKey: (key: SongKey | "nearest") => void;
  readonly setTempo: (tempo: number) => void;
  /** Gets to know the voice, in the background. Happens by itself, except after a failure. */
  readonly studyVoice: () => Promise<void>;
  readonly rename: (name: string) => void;
  readonly exportSong: (mode: ExportMode, format: ExportFormat) => Promise<void>;
  readonly dismissMessage: () => void;
  /** Saves recent edits now instead of in a moment. */
  readonly save: () => Promise<void>;
  /** Finishes and saves what is under way, then lets go of everything. */
  readonly close: () => Promise<void>;

  /** Values that change all the time, to be read while drawing. */
  readonly live: {
    /** The frame being heard. */
    position(): number;
    recordedSeconds(): number;
    onInputLevel(listener: (peak: number) => void): () => void;
    onOutputLevel(listener: (peak: number) => void): () => void;
  };
}

export type StudioStore = StoreApi<StudioState>;

export function createStudioStore(deps: StudioDeps): StudioStore {
  const { engine, projects, deviceSettings } = deps;
  const player = engine.createPlayer();
  const recorder = engine.createRecorder();

  return createStore<StudioState>()((set, get, store) => {
    /** The task under way. Only one runs at a time. */
    let task: Promise<void> = Promise.resolve();
    let taskControl = new AbortController();
    /** Calls off what can wait until the next visit. */
    let opening = new AbortController();
    let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
    let unlock: (() => void) | null = null;
    /** The latest write to the project database. */
    let writing: Promise<unknown> = Promise.resolve();
    /** The vocal that `voice` is about. */
    let studiedId: string | undefined;
    /** Null while there is nothing left to hear, or while a task goes first. */
    let listening: Listening | null = null;
    /** Whether the user has left. The engine then belongs to the next studio. */
    let isClosed = false;
    let spot: Spot | null = null;

    const withinSong = (position: number) =>
      Math.min(Math.max(0, position), lengthInFrames(get().project));
    const isAtEnd = (position: number) =>
      position >= lengthInFrames(get().project) - END_TOLERANCE_FRAMES;

    player.onStopped((position) => {
      const next = spot?.from ?? position;
      set({ playing: false, position: isAtEnd(next) ? 0 : next });
      leaveSpot();
    });

    engine.exportFormats().then((exportFormats) => {
      set({ exportFormats });
    }, log);

    const listener = createSongListener({
      engine,
      getProject: () => get().project,
      keep: async (change) => {
        await commit(change);
        updatePlayback();
      },
      log,
    });

    const watchSinging = createSingingWatcher({
      engine,
      getQuestion: () => {
        const { isPitchOpen, project } = get();
        const { vocal, beat } = project;
        if (!isPitchOpen || !vocal) return null;
        return { vocal, beatId: beat?.id ?? null, reference: pitchReference(project) };
      },
      isSettled: () => {
        const { phase, voice } = get();
        const isFree = phase === "idle" || phase === "exporting";
        return isFree && voice === "ready" && !(listener.newBeat() ?? listener.newVocal());
      },
      show: (singing) => {
        set({ singing, hasNoSinging: false });
      },
      answer: (question, singing) => {
        set({ singing });
        if (singing.hasHeldNotes) keepCount(question, singing);
      },
      fail: () => {
        set({ hasNoSinging: true });
      },
      log,
    });
    store.subscribe(watchSinging);
    store.subscribe(watchTone);

    function watchTone(): void {
      const isToneComing = listener.newTone() !== null && get().voice !== "failed";
      if (isToneComing !== get().isToneComing) set({ isToneComing });
    }

    /** Remembers how many notes were off, for the next take to compare with. */
    function keepCount({ vocal, beatId, reference }: SingingQuestion, { notes }: Singing): void {
      const { key } = reference;
      const count = notes.filter(({ miss }) => miss).length;
      const known = get().project.vocal?.offNotes;
      const isKnown =
        known?.count === count && known.beatId === beatId && isSameKey(known.key, key);
      if (isKnown) return;
      commit((project) => withOffNotes(project, vocal.id, { count, key, beatId })).catch(log);
    }

    function report(reason: unknown): void {
      const text = describeError(log(reason));
      if (text) set({ message: { tone: "error", text } });
    }

    /** Only what should never happen goes to the console. */
    function log(reason: unknown): EngineErrorCode {
      const { code } = toEngineError(reason);
      if (code === "internal") console.error(reason);
      return code;
    }

    function inform(text: string | null): void {
      set({ message: text ? { tone: "info", text } : null });
    }

    /** Runs `work` unless something else is going on, and explains whatever goes wrong. */
    async function run(phase: StudioPhase, work: () => Promise<void>): Promise<void> {
      if (get().phase !== "idle") return;
      isClosed = false;
      get().pause();
      hearOriginal(false);
      set({ phase, message: null });
      taskControl = new AbortController();
      // An export can go on with what is heard meanwhile. Everything else needs the engine, or
      // changes the audio.
      const mustWait = phase !== "exporting" && listening !== null;
      const start = mustWait ? stopListening().then(work) : work();
      task = start.catch(report).finally(() => {
        set({ phase: "idle", progress: null, countdown: null });
        void resumeListening();
      });
      await task;
    }

    function runWhenSettled(phase: StudioPhase, work: () => Promise<void>): Promise<void> {
      return get().recoveredTake ? Promise.resolve() : run(phase, work);
    }

    /** Writes one version after another, so that an older one can never end up on top. */
    function writeInTurn(write: () => Promise<void>): Promise<void> {
      const turn = writing.then(write);
      writing = turn.catch(() => undefined);
      return turn;
    }

    /**
     * Saves a change and only then shows it, so that a failed save changes nothing. Edits made in
     * the meantime are kept.
     */
    function commit(change: (project: Project) => Project): Promise<void> {
      return writeInTurn(async () => {
        const before = get().project;
        const updatedAt = Date.now();
        const next = { ...change(before), updatedAt };
        unlock ??= await deps.lockProject(next.id);
        await projects.save(next);
        set(({ project }) => ({
          project: { ...change(project), updatedAt },
          isStored: true,
          isSaved: project === before,
        }));
      });
    }

    /** Shows a change at once and saves it once the user pauses. */
    function edit(change: Partial<Project>): void {
      set(({ project }) => ({ project: { ...project, ...change }, isSaved: false }));
      updatePlayback();
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => void save(), AUTOSAVE_MS);
    }

    /** What someone changes about the sound, they want to hear. It can need a tone that is missing. */
    function editVoice(change: Partial<Project>): void {
      if (spot) get().pause();
      hearOriginal(false);
      set({ matchProblem: null });
      edit(change);
      const { phase, voice, isToneComing } = get();
      const isFree = phase === "idle" || phase === "exporting";
      if (isFree && voice === "ready" && isToneComing) void resumeListening();
    }

    function hearOriginal(isOn: boolean): void {
      if (get().hearsOriginal === isOn) return;
      set({ hearsOriginal: isOn });
      player.hearOriginal(isOn).catch(report);
    }

    /** What to play right now. */
    function currentSession(): RenderSession {
      const { project, voice } = get();
      return toRenderSession(project, voice === "ready");
    }

    /** Goes back to the sound from before a spot, once that has stopped. */
    function leaveSpot(): void {
      const left = spot;
      spot = null;
      set({ playingSpot: null });
      if (left && !left.keepsOriginal) hearOriginal(false);
    }

    async function playSpot(note: SungNote): Promise<void> {
      const { phase, project, hearsOriginal } = get();
      if (phase !== "idle" || !note.miss) return;
      const start = vocalStart(project);
      const from = withinSong(start + note.miss.startFrame - BEFORE_SPOT_FRAMES);
      const to = withinSong(start + note.miss.endFrame + AFTER_SPOT_FRAMES);
      // Stopped first, so that what plays now does not change its sound on the way out.
      player.pause();
      const mine: Spot = { note, from, keepsOriginal: spot?.keepsOriginal ?? hearsOriginal };
      spot = mine;
      set({ playingSpot: note });
      hearOriginal(true);
      await playFrom(from, to);
      if (spot === mine && !get().playing) leaveSpot();
    }

    async function playFrom(...stretch: [from: number, to?: number]): Promise<void> {
      const [position] = stretch;
      const { phase, project } = get();
      if (phase !== "idle" || lengthInFrames(project) === 0) return;
      set({ playing: true, position, message: null });
      try {
        await player.play(currentSession(), ...stretch);
      } catch (reason) {
        set({ playing: false });
        report(reason);
      }
    }

    function updatePlayback(): void {
      player.update(currentSession()).catch(report);
    }

    async function studyVoice(signal: AbortSignal): Promise<void> {
      const { vocal } = get().project;
      const isNew = vocal?.id !== studiedId;
      studiedId = vocal?.id;
      if (!vocal) {
        set({ voice: "none" });
        return;
      }
      // A voice that is known stays usable. The engine only has to find its notes again.
      if (isNew || get().voice !== "ready") set({ voice: "studying", voiceProgress: 0 });
      const settle = (voice: VoiceState) => {
        if (studiedId !== vocal.id) return;
        set({ voice });
        updatePlayback();
      };
      try {
        await engine.prepareVoice(vocal, {
          onProgress: (voiceProgress) => {
            if (studiedId === vocal.id) set({ voice: "studying", voiceProgress });
          },
        });
        settle("ready");
      } catch (reason) {
        if (toEngineError(reason).code === "cancelled") {
          // It made way for a recording or an import. If that is one of ours, the study goes on
          // after it. If another studio left it behind, nobody else would see to that.
          if (!signal.aborted) await studyVoice(signal);
          return;
        }
        console.error(reason);
        settle("failed");
      }
    }

    /**
     * Goes on with whatever nobody knows yet about the song. After its voice could not be studied, the
     * user has to ask for that.
     */
    async function resumeListening(isAsked = false): Promise<void> {
      if (isClosed || listening) return;
      const { project, voice } = get();
      const isVoiceNext = isAsked || voice !== "failed" || project.vocal?.id !== studiedId;
      const mine: Listening = { control: new AbortController() };
      listening = mine;
      set({ isListening: listener.newBeat() !== null });
      mine.done = listen(mine, isVoiceNext);
      await mine.done;
      if (listening === mine) listening = null;
      // What could not be heard leaves no other trace.
      watchSinging();
      watchTone();
    }

    async function listen(mine: Listening, isVoiceNext: boolean): Promise<void> {
      const { signal } = mine.control;
      if (isVoiceNext) await studyVoice(signal);
      if (signal.aborted) return;
      mine.hearing = hearSong(signal);
      await mine.hearing;
    }

    async function hearSong(signal: AbortSignal): Promise<void> {
      await listener.hearBeat(signal);
      set({ isListening: false });
      if (signal.aborted || get().voice !== "ready") return;
      await listener.hearVocal(signal);
      await listener.hearTones(signal);
    }

    /** Resolves once nothing reads the audio any more. */
    async function stopListening(): Promise<void> {
      const stopped = listening;
      listening = null;
      set({ isListening: false });
      stopped?.control.abort();
      await stopped?.hearing;
    }

    function isAnythingNew(): boolean {
      return (listener.newBeat() ?? listener.newVocal() ?? listener.newTone()) !== null;
    }

    /** Waits until the song is known as well as it can be, or fails once the task is called off. */
    async function knowSong(signal: AbortSignal): Promise<void> {
      const done = listening?.done;
      if (!done || !isAnythingNew()) return;
      const calledOff = new Promise<never>((_, reject) => {
        const fail = () => {
          reject(new EngineError("cancelled"));
        };
        signal.addEventListener("abort", fail, { once: true });
      });
      await Promise.race([done, calledOff]);
    }

    function save(): Promise<void> {
      clearTimeout(autosaveTimer);
      return writeInTurn(async () => {
        const { project, isStored, isSaved } = get();
        if (!isStored || isSaved) return;
        const next = { ...project, updatedAt: Date.now() };
        await projects.save(next);
        if (get().project === project) set({ project: next, isSaved: true });
      }).catch(report);
    }

    /** The project no longer uses this audio. If deleting fails, the next clean-up gets it. */
    async function discard(asset: { readonly id: string } | null): Promise<void> {
      if (asset) await engine.deleteAssets([asset.id]).catch(() => undefined);
    }

    async function importTrack(
      file: File,
      kind: TrackKind,
      place: (project: Project, asset: AudioAsset) => Project,
    ): Promise<void> {
      const { signal } = taskControl;
      const replaced = get().project[kind];
      const options: ImportOptions = {
        signal,
        onProgress: (progress) => {
          set({ progress });
        },
        onHeavyFile: () => {
          inform(
            "This browser has to load the whole song at once, so a long one can take a while.",
          );
        },
      };
      const asset = await engine.importFile(file, kind, options);
      try {
        signal.throwIfAborted();
        await commit((project) => place(project, asset));
      } catch (reason) {
        await discard(asset);
        throw reason;
      }
      set({ message: null });
      if (kind === "vocal") get().closePitch();
      await discard(replaced);
    }

    /** Whatever goes wrong is said where the match is made. */
    async function learnVoice(file: File): Promise<void> {
      const { signal } = taskControl;
      const name = titleOf(file.name) || "Voice";
      try {
        const { tone, isWholeSong } = await engine.learnVoice(file, {
          signal,
          onProgress: (progress) => {
            set({ progress });
          },
        });
        signal.throwIfAborted();
        if (!tone) set({ matchProblem: noVoiceIn(name) });
        else if (isWholeSong) set({ wholeSong: { name, tone } });
        else editVoice(withToneMatch(get().project, { name, tone }));
      } catch (reason) {
        set({ matchProblem: describeError(log(reason)) });
      }
    }

    /** Puts a take in place of the current vocal. */
    async function keepTake({ asset, vocalOffsetFrames }: NewTake): Promise<void> {
      const replaced = get().project.vocal;
      const nudgeMs = deviceSettings.lastNudgeMs;
      await commit((project) => ({
        ...withTake(project, asset, vocalOffsetFrames, nudgeMs),
        pendingTake: null,
      }));
      set({ recoveredTake: null, position: 0 });
      await discard(replaced);
    }

    /** A take that was cut off must not push out a finished one, so then the user decides. */
    async function keepCutOffTake(take: NewTake): Promise<void> {
      if (get().project.vocal) set({ recoveredTake: take });
      else await keepTake(take);
    }

    const forgetPendingTake = () => commit((project) => ({ ...project, pendingTake: null }));

    /** Looks for a take that never made it into the project. Returns whether there was one. */
    async function recoverPendingTake({
      assetId,
      vocalOffsetFrames,
    }: PendingTake): Promise<boolean> {
      const asset = await engine.recoverTake(assetId);
      if (!asset) {
        await forgetPendingTake();
        return false;
      }
      await keepCutOffTake({ asset, vocalOffsetFrames });
      if (!get().recoveredTake) {
        inform("Your last recording was cut off. We saved everything up to that point.");
      }
      return true;
    }

    /** Audio that cannot be measured plays at its own level. The next visit tries again. */
    async function measureOlderAudio(): Promise<void> {
      const { vocal, beat } = get().project;
      for (const asset of [vocal, beat]) {
        if (!asset || isMeasured(asset)) continue;
        try {
          const loudness = await engine.measureLoudness(asset, { signal: opening.signal });
          await commit((project) => withLoudness(project, asset.id, loudness));
        } catch (reason) {
          log(reason);
        }
      }
    }

    async function openProject(id: string): Promise<void> {
      opening = new AbortController();
      set({ phase: "loading" });
      try {
        unlock = await deps.lockProject(id);
        const project = unlock && (await projects.get(id));
        if (!project) {
          set({ phase: unlock ? "missing" : "busy" });
          return;
        }
        set({ project, isStored: true });
        if (project.pendingTake) await recoverPendingTake(project.pendingTake).catch(report);
        await measureOlderAudio();
        set({ phase: "idle" });
        void resumeListening();
      } catch (reason) {
        report(reason);
        set({ phase: "missing" });
      }
    }

    /** Makes sure that there is room for a take, and mentions it if that room is tight. */
    async function checkSpace(): Promise<void> {
      const frames = await engine.freeTakeFrames();
      if (frames < MIN_TAKE_FRAMES) throw new EngineError("storage-full");
      if (frames < MAX_TAKE_FRAMES) {
        inform(`This device is nearly full. There's room for about ${formatTime(frames)}.`);
      }
    }

    async function countIn(signal: AbortSignal): Promise<void> {
      for (const countdown of COUNT_IN) {
        signal.throwIfAborted();
        set({ phase: "countdown", countdown });
        await deps.wait(COUNT_IN_STEP_MS);
      }
      signal.throwIfAborted();
    }

    async function recordTake(): Promise<void> {
      const { signal } = taskControl;
      // A new take would make the project forget this one.
      const { pendingTake } = get().project;
      if (pendingTake && (await recoverPendingTake(pendingTake))) return;

      await checkSpace();
      await recorder.open(signal);
      await countIn(signal);

      const assetId = crypto.randomUUID();
      const { beat, beatGainDb, beatMuted } = get().project;
      const { vocalOffsetFrames } = recorder;
      await commit((project) => ({ ...project, pendingTake: { assetId, vocalOffsetFrames } }));
      try {
        signal.throwIfAborted();
        set({ phase: "recording", countdown: null });
        const take = await recorder.start({
          assetId,
          beat: beat && { asset: beat, gainDb: beatGainDb, muted: beatMuted },
        });
        set({ phase: "saving" });
        const isComplete = take.reason === "stopped" || take.reason === "limit";
        await (isComplete ? keepTake(take) : keepCutOffTake(take));
        inform(describeTakeEnd(take.reason));
      } catch (reason) {
        // Unless it is clear that nothing was kept, the next recording or visit looks for the take.
        const { code } = toEngineError(reason);
        if (code === "empty-file" || code === "cancelled" || code === "mic-lost") {
          await forgetPendingTake();
        }
        throw reason;
      }
    }

    return {
      phase: "idle",
      project: createProject(),
      isStored: false,
      isSaved: true,
      progress: null,
      exportFormats: ["mp3", "wav"],
      lastFormats: deviceSettings.lastFormats,
      exportingAs: null,
      countdown: null,
      voice: "none",
      voiceProgress: 0,
      isListening: false,
      isToneComing: false,
      wholeSong: null,
      matchProblem: null,
      message: null,
      recoveredTake: null,
      playing: false,
      position: 0,
      hearsOriginal: false,
      isPitchOpen: false,
      singing: null,
      hasNoSinging: false,
      playingSpot: null,

      open: (id) => {
        isClosed = false;
        return (task = openProject(id));
      },

      importVocal: (file) =>
        runWhenSettled("importing", () =>
          importTrack(file, "vocal", (project, vocal) =>
            withUploadedVocal(project, vocal, file.name),
          ),
        ),
      importBeat: (file) =>
        runWhenSettled("importing", () =>
          importTrack(file, "beat", (project, asset) =>
            withBeat(project, { ...asset, name: titleOf(file.name) || "Beat" }),
          ),
        ),
      removeBeat: () =>
        runWhenSettled("saving", async () => {
          const { beat } = get().project;
          await commit(withoutBeat);
          await discard(beat);
        }),
      matchVoice: (file) =>
        runWhenSettled("matching", async () => {
          set({ wholeSong: null, matchProblem: null });
          await learnVoice(file);
        }),
      answerWholeSong: (isWanted) => {
        const { wholeSong, project } = get();
        set({ wholeSong: null });
        if (wholeSong && isWanted) editVoice(withToneMatch(project, wholeSong));
      },
      setToneMatch: (change) => {
        const { toneMatch } = get().project;
        if (!toneMatch) return;
        const { amount, isOn } = { ...toneMatch, ...change };
        editVoice({ toneMatch: { ...toneMatch, amount: clampAmount(amount), isOn } });
      },
      removeToneMatch: () => {
        editVoice({ toneMatch: null });
      },
      cancelTask: () => {
        taskControl.abort();
      },

      record: () =>
        runWhenSettled("preparing", async () => {
          get().closePitch();
          try {
            await recordTake();
          } finally {
            await recorder.close();
          }
        }),
      stopRecording: () => {
        taskControl.abort();
        if (get().phase === "recording") recorder.stop();
      },
      chooseTake: (choice) =>
        run("saving", async () => {
          const { recoveredTake } = get();
          if (!recoveredTake) return;
          if (choice === "new") {
            get().closePitch();
            await keepTake(recoveredTake);
          } else {
            await forgetPendingTake();
            set({ recoveredTake: null });
            await discard(recoveredTake.asset);
          }
        }),

      play: async () => {
        if (spot) get().pause();
        const { position } = get();
        await playFrom(isAtEnd(position) ? 0 : position);
      },
      pause: () => {
        // What rings on after the end is no place to go on from.
        if (get().playing) set({ playing: false, position: withinSong(player.pause()) });
        if (spot) leaveSpot();
      },
      seek: (frame) => {
        const { playing } = get();
        if (spot) get().pause();
        const position = withinSong(Math.round(frame));
        set({ position });
        if (playing) void playFrom(position);
      },

      setBeatGain: (decibels) => {
        edit({ beatGainDb: clampBeatGain(decibels) });
      },
      setBeatMuted: (beatMuted) => {
        edit({ beatMuted });
      },
      setDuck: (decibels) => {
        edit({ duckDb: clampDuck(decibels) });
      },
      setNudge: (milliseconds) => {
        const nudgeMs = clampNudge(milliseconds);
        if (get().project.isSungToBeat) deviceSettings.lastNudgeMs = nudgeMs;
        edit({ nudgeMs });
      },
      setPreset: (presetId) => {
        editVoice({ presetId });
      },
      editSound: (change) => {
        editVoice(withEdit(get().project, change));
      },
      resetSound: () => {
        editVoice(withoutEdit(get().project));
      },
      setKey: (key) => {
        editVoice(withPickedKey(get().project, key));
      },
      setTempo: (tempo) => {
        editVoice(withPickedTempo(get().project, tempo));
      },
      hearOriginal: (isOn) => {
        // A spot is always played as it was sung. What was asked for counts after it.
        if (spot) spot.keepsOriginal = isOn;
        else hearOriginal(isOn);
      },
      openPitch: () => {
        if (get().project.vocal) set({ isPitchOpen: true });
      },
      closePitch: () => {
        if (spot) get().pause();
        if (get().isPitchOpen) set({ isPitchOpen: false });
      },
      playSpot: (note) => {
        if (spot?.note !== note) {
          void playSpot(note);
          return;
        }
        const { from } = spot;
        get().pause();
        set({ position: from });
      },
      studyVoice: async () => {
        if (get().phase !== "idle") return;
        await stopListening();
        await resumeListening(true);
      },
      rename: (name) => {
        if (name.trim()) edit({ name: name.trim() });
      },

      exportSong: (mode, format) =>
        runWhenSettled("exporting", async () => {
          const { signal } = taskControl;
          const lastFormats = { ...get().lastFormats, [mode]: format };
          deviceSettings.lastFormats = lastFormats;
          set({ lastFormats, exportingAs: format });
          await knowSong(signal);
          // The engine waits for a study of the voice that is still under way.
          const { project, voice } = get();
          const session = toRenderSession(project, voice !== "failed");
          const file = await engine.exportSong(session, mode, format, {
            signal,
            onProgress: (progress) => {
              set({ progress });
            },
          });
          deps.saveFile(file, exportName(project.name, mode, format));
          const missing =
            voice === "failed" && usesVoiceEffects(project)
              ? " with your original voice"
              : isMatched(project) && !session.mix.vocalTone
                ? " without the tone match"
                : "";
          inform(`Your ${FORMAT_NAMES[format]} is saved${missing}. Look in your downloads.`);
        }),
      dismissMessage: () => {
        set({ message: null });
      },

      save,
      close: async () => {
        isClosed = true;
        opening.abort();
        get().stopRecording();
        get().pause();
        get().closePitch();
        // It may be opened again meanwhile, and that waits for this.
        const running = task;
        await stopListening();
        await running;
        await save();
        await player.dispose();
        unlock?.();
        unlock = null;
      },

      live: {
        position: () => {
          const { playing, position } = get();
          return playing ? withinSong(player.position) : position;
        },
        recordedSeconds: () => recorder.elapsedSeconds,
        onInputLevel: (listener) => recorder.onLevel(listener),
        onOutputLevel: (listener) => player.onLevel(listener),
      },
    };
  });
}

/** Leaves out characters that some systems do not allow in file names. */
function exportName(projectName: string, mode: ExportMode, format: ExportFormat): string {
  const name = projectName.replace(/[<>:"/\\|?*\p{Cc}]/gu, "").trim() || "HowlsAI";
  return mode === "vocal" ? `${name} (vocal).${format}` : `${name}.${format}`;
}
