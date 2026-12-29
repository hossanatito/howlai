/** From the page to the player worklet. `id` tells one playback from the next. */
export type PlayerCommand =
  /** Announces what comes next. Audio arrives through `port`. What is playing goes on until then. */
  | { readonly type: "open"; readonly id: number; readonly port: MessagePort }
  /**
   * Plays as if from context frame `atFrame`, even if that is in the past, or as soon as there is
   * audio if it is null.
   */
  | { readonly type: "start"; readonly id: number; readonly atFrame: number | null }
  | { readonly type: "stop" };

/** From the player worklet to the page. */
export type PlayerEvent =
  | { readonly type: "started"; readonly id: number; readonly contextFrame: number }
  | { readonly type: "ended"; readonly id: number }
  /** The loudest sample that was played since the last report. */
  | { readonly type: "level"; readonly id: number; readonly peak: number };

/** From the engine worker to the player worklet. Positions count from the start of the stream. */
export interface PlayerChunk {
  readonly type: "chunk";
  readonly position: number;
  readonly channels: Float32Array[];
  readonly last: boolean;
}

/** From the player worklet to the engine worker. */
export type PlayerFeedback =
  { readonly type: "played"; readonly position: number } | { readonly type: "stop" };
