import type { EngineClient, EngineErrorCode } from "@howlsai/engine/web";
import {
  withBeatStudy,
  withSungKey,
  type Beat,
  type Project,
  type Vocal,
} from "../projects/project";

export interface SongListenerDeps {
  readonly engine: Pick<EngineClient, "studyBeat" | "hearKey">;
  readonly getProject: () => Project;
  /** Saves an answer, and shows it. */
  readonly keep: (change: (project: Project) => Project) => Promise<void>;
  readonly log: (reason: unknown) => EngineErrorCode;
}

/** Hears the key and the tempo of a song. */
export interface SongListener {
  /** The beat, if nobody has listened to it yet. */
  newBeat(): Beat | null;
  /** The vocal, if nobody has listened for its key yet. */
  newVocal(): Vocal | null;
  hearBeat(signal: AbortSignal): Promise<void>;
  /** Only once the voice is known. */
  hearVocal(signal: AbortSignal): Promise<void>;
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

  async function attempt(id: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (reason) {
      if (log(reason) !== "cancelled") failedIds.add(id);
    }
  }

  return {
    newBeat,
    newVocal,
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
  };
}
