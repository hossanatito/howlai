import type { BeatStudy, Singing, VoiceTone } from "@howlsai/engine";
import type { AudioAsset, EngineClient, Player, Recorder, Take } from "@howlsai/engine/web";
import { vi } from "vitest";
import type { Project } from "../projects/project";
import type { StudioDeps } from "./studio-store";

export const asset = (id: string, frames = 480_000, channels: 1 | 2 = 1): AudioAsset => ({
  id,
  frames,
  channels,
  peaks: new Float32Array(),
  loudness: -20,
});

/** What the engine says about a beat that tells it nothing. */
export const UNSURE: BeatStudy = {
  key: null,
  likelyKey: { root: 0, scale: "major" },
  tempo: null,
  tuningCents: 0,
  firstBeatFrame: 0,
  sureness: { key: 0, tempo: 0, tuning: 0, firstBeat: 0 },
};

/** What the engine says about a vocal without a note. */
export const NOTHING_SUNG: Singing = { line: new Float32Array(), notes: [], hasHeldNotes: false };

/** The tone of a voice that gets louder or softer by `slope` dB from band to band. */
export const toneOf = (slope: number): VoiceTone => ({
  db: Array.from({ length: 21 }, (_, band) => slope * band - 40),
  evidence: Array.from({ length: 21 }, () => 1),
});

/** The same audio as it was stored before loudness was kept with it. */
export function unmeasured<T extends AudioAsset>(audio: T): T {
  return Object.fromEntries(Object.entries(audio).filter(([name]) => name !== "loudness")) as T;
}

/** A promise that the test settles by hand. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** Everything the studio needs, in memory. `log` records what happened to storage, in order. */
export function createFakes() {
  const log: string[] = [];
  const saved = new Map<string, Project>();
  let stoppedListener: (position: number) => void = () => undefined;
  let ids = 0;

  const heard = { position: 0 };
  const player = {
    play: vi.fn<Player["play"]>(() => Promise.resolve()),
    pause: vi.fn<Player["pause"]>(() => heard.position),
    update: vi.fn<Player["update"]>(() => Promise.resolve()),
    get position() {
      return heard.position;
    },
    playing: false,
    onStopped: (listener: (position: number) => void) => {
      stoppedListener = listener;
      return () => undefined;
    },
    hearOriginal: vi.fn<Player["hearOriginal"]>(() => Promise.resolve()),
    onLevel: () => () => undefined,
    dispose: vi.fn<Player["dispose"]>(() => Promise.resolve()),
  } satisfies Player;

  let take = deferred<Take>();
  const recorder = {
    open: vi.fn<Recorder["open"]>(() => Promise.resolve()),
    start: vi.fn<Recorder["start"]>(({ assetId }) => {
      log.push(`record ${assetId}`);
      return take.promise;
    }),
    stop: vi.fn<Recorder["stop"]>(),
    vocalOffsetFrames: -1_440,
    elapsedSeconds: 0,
    onLevel: () => () => undefined,
    close: vi.fn<Recorder["close"]>(() => Promise.resolve()),
  } satisfies Recorder;

  const engine = {
    importFile: vi.fn<EngineClient["importFile"]>((_, kind) =>
      Promise.resolve(asset(`${kind}-${++ids}`, 480_000, kind === "beat" ? 2 : 1)),
    ),
    exportSong: vi.fn<EngineClient["exportSong"]>(() => Promise.resolve(new File([], "export"))),
    exportFormats: vi.fn<EngineClient["exportFormats"]>(() =>
      Promise.resolve(["mp3", "m4a", "wav"]),
    ),
    hearKey: vi.fn<EngineClient["hearKey"]>(() => Promise.resolve(null)),
    studySinging: vi.fn<EngineClient["studySinging"]>(() => Promise.resolve(NOTHING_SUNG)),
    studyBeat: vi.fn<EngineClient["studyBeat"]>(() => Promise.resolve(UNSURE)),
    learnVoice: vi.fn<EngineClient["learnVoice"]>(() =>
      Promise.resolve({ tone: toneOf(-1), isWholeSong: false }),
    ),
    measureSound: vi.fn<EngineClient["measureSound"]>(() => Promise.resolve(toneOf(-2))),
    measureLoudness: vi.fn<EngineClient["measureLoudness"]>(() => Promise.resolve(-20)),
    prepareVoice: vi.fn<EngineClient["prepareVoice"]>(() => Promise.resolve()),
    recoverTake: vi.fn<EngineClient["recoverTake"]>((id) => Promise.resolve(asset(id))),
    deleteAssets: vi.fn<EngineClient["deleteAssets"]>((deleted) => {
      log.push(...deleted.map((id) => `delete ${id}`));
      return Promise.resolve();
    }),
    sweepAssets: vi.fn<EngineClient["sweepAssets"]>(() => Promise.resolve()),
    deleteExports: vi.fn<EngineClient["deleteExports"]>(() => Promise.resolve()),
    freeTakeFrames: vi.fn<EngineClient["freeTakeFrames"]>(() => Promise.resolve(Infinity)),
    createPlayer: () => player,
    createRecorder: () => recorder,
  } satisfies EngineClient;

  const deps = {
    engine,
    projects: {
      list: () => Promise.resolve([...saved.values()]),
      get: (id) => Promise.resolve(saved.get(id) ?? null),
      save: vi.fn((project: Project) => {
        log.push(`save vocal=${project.vocal?.id} pending=${project.pendingTake?.assetId}`);
        saved.set(project.id, project);
        return Promise.resolve();
      }),
      remove: (id) => {
        saved.delete(id);
        return Promise.resolve();
      },
    },
    lockProject: vi.fn<StudioDeps["lockProject"]>(() => Promise.resolve(() => undefined)),
    deviceSettings: { lastNudgeMs: 0, lastFormats: { mix: "mp3", vocal: "wav" } },
    saveFile: vi.fn<StudioDeps["saveFile"]>(),
    wait: vi.fn<StudioDeps["wait"]>(() => Promise.resolve()),
  } satisfies StudioDeps;

  return {
    deps,
    log,
    saved,
    player,
    /** Where playback is. */
    heard,
    recorder,
    engine,
    /** Ends the take being recorded. */
    finishTake: (result: Partial<Take> = {}) => {
      const [{ assetId, beat }] = recorder.start.mock.lastCall ?? [{ assetId: "none", beat: null }];
      const vocalOffsetFrames = beat ? recorder.vocalOffsetFrames : 0;
      take.resolve({ asset: asset(assetId), vocalOffsetFrames, reason: "stopped", ...result });
      take = deferred();
    },
    failTake: (reason: unknown) => {
      take.reject(reason);
      take = deferred();
    },
    stopPlayback: (position: number) => {
      stoppedListener(position);
    },
  };
}
