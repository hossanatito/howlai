import type { EngineClient, EngineErrorCode } from "@howlsai/engine/web";
import {
  untouchedSession,
  withBeatStudy,
  withSungKey,
  withVocalTone,
  type Beat,
  type Project,
  type Vocal,
} from "../projects/project";
import { missingTone, type MissingTone } from "../projects/song-tone";

export interface SongListenerDeps {
  readonly engine: Pick<EngineClient, "studyBeat" | "hearKey" | "measureSound">;
  readonly getProject: () => Project;
  /** Saves an answer, and shows it. */
  readonly keep: (change: (project: Project) => Project) => Promise<void>;
  readonly log: (reason: unknown) => EngineErrorCode;
}

/** Hears the key and the tempo of a song, and the tone of its voice. */
export interface SongListener {
  /** The beat, if nobody has listened to it yet. */
  newBeat(): Beat | null;
  /** The vocal, if nobody has listened for its key yet. */
  newVocal(): Vocal | null;
  /** The tone that a match still needs, unless it could not be measured. */
  newTone(): MissingTone | null;
  hearBeat(signal: AbortSignal): Promise<void>;
  /** Only once the voice is known. */
  hearVocal(signal: AbortSignal): Promise<void>;
  /**
   * Goes on until no tone is missing, as somebody may choose another sound meanwhile. Only once the
   * voice is known.
   */
  hearTones(signal: AbortSignal): Promise<void>;
}

/** Whatever fails is left alone until the next visit, and the song goes on without it. */
export function createSongListener(deps: SongListenerDeps): SongListener {
  const { engine, getProject, keep, log } = deps;
  const failedIds = new Set<string>();

  const newBeat = () => {
    const { isHeard, beat } = getProject();
    return isHeard && beat && !beat.study && !failedIds.has(beat.id) ? beat : null;
  };
  const newVocal = () => {
    const { isHeard, vocal } = getProject();
    const isNew = isHeard && vocal && vocal.sungKey === undefined && !failedIds.has(vocal.id);
    return isNew ? vocal : null;
  };

  const newTone = () => {
    const missing = missingTone(getProject());
    return missing && !failedIds.has(toneId(missing)) ? missing : null;
  };

  /** Returns whether to go on, which it is not once something else goes first. */
  async function attempt(id: string, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
    } catch (reason) {
      if (log(reason) === "cancelled") return false;
      failedIds.add(id);
    }
    return true;
  }

  function hearTone(missing: MissingTone, signal: AbortSignal): Promise<boolean> {
    const { vocal, presetId } = missing;
    return attempt(toneId(missing), async () => {
      const tone = await engine.measureSound(untouchedSession(getProject()), { signal });
      await keep((project) => withVocalTone(project, vocal.id, presetId, tone));
    });
  }

  return {
    newBeat,
    newVocal,
    newTone,
    hearBeat: async (signal) => {
      const beat = newBeat();
      if (!beat) return;
      await attempt(beat.id, async () => {
        const study = await engine.studyBeat(beat, { signal });
        await keep((project) => withBeatStudy(project, beat.id, study));
      });
    },
    hearVocal: async (signal) => {
      const vocal = newVocal();
      if (!vocal) return;
      await attempt(vocal.id, async () => {
        const key = await engine.hearKey(vocal, { signal });
        await keep((project) => withSungKey(project, vocal.id, key));
      });
    },
    hearTones: async (signal) => {
      let isGoingOn = true;
      while (isGoingOn && !signal.aborted) {
        const missing = newTone();
        isGoingOn = missing !== null && (await hearTone(missing, signal));
      }
    },
  };
}

function toneId({ vocal, presetId }: MissingTone): string {
  return `${vocal.id} ${presetId}`;
}
