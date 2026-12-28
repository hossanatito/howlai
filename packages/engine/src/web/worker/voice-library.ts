import type { FrameSource } from "../../core/audio";
import {
  decodeVoice,
  encodeVoice,
  VOICE_HOP_FRAMES,
  type VoiceAnalysis,
} from "../../core/voice/analysis";
import { studyVoice, VoiceStudy } from "../../core/voice/study";
import { toEngineError } from "../errors";
import type { AssetRef } from "../protocol";
import type { AssetPool } from "./asset-pool";
import type { StoredListener } from "./asset-writer";
import { writeFully, type AudioStore } from "./audio-store";
import { yieldToEvents } from "./yield-to-events";

type ProgressListener = (progress: number) => void;

/** What was learned about a vocal while it came in. */
interface Heard {
  readonly id: string;
  readonly study: VoiceStudy;
  frames: number;
}

/** A study that is under way or done. */
interface Study {
  readonly id: string;
  readonly control: AbortController;
  readonly listeners: ProgressListener[];
  readonly result: Promise<VoiceAnalysis>;
}

/**
 * Knows the voices of the vocals on this device. Each vocal is studied once, and the result is kept
 * in a file. Only one study runs at a time, and the latest vocal always wins.
 */
export class VoiceLibrary {
  private heard: Heard | null = null;
  private current: Study | null = null;
  /** Resolves when every study that was ended has let go of its files. */
  private ended: Promise<unknown> = Promise.resolve();

  /** `files` holds the results, under the same ids as the vocals in `pool`. */
  constructor(
    private readonly pool: AssetPool,
    private readonly files: AudioStore,
  ) {}

  /** Studies a vocal while it comes in, which leaves little to do at the end. */
  listen(id: string): StoredListener {
    this.endStudy();
    const heard: Heard = { id, study: new VoiceStudy(), frames: 0 };
    this.heard = heard;
    return (block, frames) => {
      heard.study.add(block, frames);
      heard.frames += frames;
    };
  }

  /**
   * Studies a vocal unless that is done. Calls for the same vocal share one study. A call for
   * another vocal ends it with "cancelled".
   */
  prepare(vocal: AssetRef, onProgress?: ProgressListener): Promise<VoiceAnalysis> {
    if (this.current?.id !== vocal.id) {
      this.endStudy();
      this.current = this.startStudy(vocal);
    }
    if (onProgress) this.current.listeners.push(onProgress);
    return this.current.result;
  }

  /** Forgets vocals. When it resolves, no study has them open any more. */
  async remove(ids: readonly string[]): Promise<void> {
    if (this.heard && ids.includes(this.heard.id)) this.heard = null;
    if (this.current && ids.includes(this.current.id)) this.endStudy();
    await this.ended;
    // A result that is open in another tab stays for the next sweep. It must not keep the audio here.
    await Promise.allSettled(ids.map((id) => this.files.remove(id)));
  }

  private startStudy(vocal: AssetRef): Study {
    const control = new AbortController();
    const listeners: ProgressListener[] = [];
    const report = (progress: number) => {
      for (const listener of listeners) listener(progress);
    };
    const result = this.study(vocal, control.signal, report).catch((reason: unknown) => {
      // The next call gets a fresh start.
      if (this.current?.control === control) this.current = null;
      throw toEngineError(reason);
    });
    return { id: vocal.id, control, listeners, result };
  }

  private endStudy(): void {
    if (!this.current) return;
    const { control, result } = this.current;
    this.current = null;
    control.abort();
    this.ended = Promise.allSettled([this.ended, result]).then(() => undefined);
  }

  private async study(
    vocal: AssetRef,
    signal: AbortSignal,
    report: ProgressListener,
  ): Promise<VoiceAnalysis> {
    const stored = await this.load(vocal);
    signal.throwIfAborted();
    if (stored) return stored;

    const audio = await this.pool.open(vocal);
    try {
      const steps = this.stepsFor(vocal, audio.source);
      for (;;) {
        await yieldToEvents();
        signal.throwIfAborted();
        const step = steps.next();
        if (step.done) {
          await this.save(vocal.id, step.value);
          report(1);
          return step.value;
        }
        report(step.value);
      }
    } finally {
      audio.release();
    }
  }

  /** Goes on from what was heard, unless a part of the vocal is missing there. */
  private stepsFor({ id, frames }: AssetRef, source: FrameSource) {
    const { heard } = this;
    if (heard?.id !== id) return studyVoice(source);
    this.heard = null;
    return heard.frames === frames ? heard.study.finish(source) : studyVoice(source);
  }

  /** Returns null if there is no result that can be used. */
  private async load({ id, frames }: AssetRef): Promise<VoiceAnalysis | null> {
    try {
      const file = await this.files.open(id);
      const bytes = new Uint8Array(file.getSize());
      file.read(bytes, { at: 0 });
      file.close();
      const voice = decodeVoice(bytes);
      return voice?.pitch.length === Math.ceil(frames / VOICE_HOP_FRAMES) ? voice : null;
    } catch {
      return null;
    }
  }

  /** Saves the work for next time. Without room for the file, the result still serves this visit. */
  private async save(id: string, voice: VoiceAnalysis): Promise<void> {
    try {
      const file = await this.files.create(id);
      try {
        writeFully(file, encodeVoice(voice), 0);
      } finally {
        file.close();
      }
    } catch {
      await this.files.remove(id).catch(() => undefined);
    }
  }
}
