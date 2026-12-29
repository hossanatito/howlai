import { SAMPLE_RATE } from "../core/constants";
import { outputLatencySeconds } from "./latency";
import { PlaybackNode } from "./playback-node";
import type { EngineApi, RenderSession } from "./protocol";
import type { RpcClient } from "./rpc";

/** Together with the device's own delay, this keeps changes audible within about 200 ms. */
const LEAD_SECONDS = 0.16;
/** A change that needs a new start waits this long, so that it begins with all of that lead. */
const CHANGE_OVER_SECONDS = 0.1;
/** How long to keep the audio device awake after playback, so the last sounds get out. */
const IDLE_MS = 500;

export interface Player {
  /** Plays from `fromFrame`, replacing whatever was playing. Must first be called from a click. */
  play(session: RenderSession, fromFrame: number): Promise<void>;
  /** Stops and returns the frame that was being heard. */
  pause(): number;
  /** Applies a change to the level, timing or effects while playing. */
  update(session: RenderSession): Promise<void>;
  /** The frame being heard now. */
  readonly position: number;
  readonly playing: boolean;
  /**
   * Reports playback that stops by itself, at the end or because the device took the audio away.
   * Returns a function that ends the subscription.
   */
  onStopped(listener: (position: number) => void): () => void;
  dispose(): Promise<void>;
}

export class EnginePlayer implements Player {
  private context: AudioContext | null = null;
  private node: Promise<PlaybackNode> | null = null;
  private readonly listeners = new Set<(position: number) => void>();
  private isPlaying = false;
  /** What should be heard, which can be ahead of what the engine renders. */
  private session: RenderSession | null = null;
  private startFrame = 0;
  /** The context time playback began at, or null before it has. */
  private startedAt: number | null = null;
  /** Tells the latest `play` or `pause` from earlier ones that are still waiting. */
  private latest = 0;

  constructor(private readonly rpc: RpcClient<EngineApi>) {}

  get playing(): boolean {
    return this.isPlaying;
  }

  get position(): number {
    if (!this.context || this.startedAt === null) return this.startFrame;
    const seconds = this.context.currentTime - this.startedAt - outputLatencySeconds(this.context);
    return this.startFrame + Math.max(0, Math.round(seconds * SAMPLE_RATE));
  }

  async play(session: RenderSession, fromFrame: number): Promise<void> {
    this.session = session;
    this.startFrame = fromFrame;
    this.startedAt = null;
    this.isPlaying = true;
    await this.begin(session, fromFrame, null);
  }

  pause(): number {
    const { position } = this;
    this.halt(position);
    return position;
  }

  async update(session: RenderSession): Promise<void> {
    if (!this.isPlaying) return;
    const attempt = this.latest;
    this.session = session;
    const { mix, modules } = session;
    const isApplied = await this.rpc.call("updatePreview", {
      mix,
      modules,
      hearsOriginal: false,
    });
    if (isApplied || attempt !== this.latest) return;
    // Another change may have come while this one was on its way.
    await this.changeOver(this.session);
  }

  onStopped(listener: (position: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async dispose(): Promise<void> {
    this.halt(this.position);
    await this.context?.close();
    this.context = null;
    this.node = null;
  }

  /** Starts anew without a break: the song goes on in time, and so does the clock. */
  private async changeOver(session: RenderSession): Promise<void> {
    if (!this.context || this.startedAt === null) {
      await this.play(session, this.startFrame);
      return;
    }
    const { currentTime, sampleRate } = this.context;
    const atFrame = Math.round((currentTime + CHANGE_OVER_SECONDS) * sampleRate);
    const seconds = atFrame / sampleRate - this.startedAt;
    await this.begin(session, this.startFrame + Math.round(seconds * SAMPLE_RATE), atFrame);
  }

  /** Has the engine render from `fromFrame`, to be heard on context frame `atFrame` or right away. */
  private async begin(
    session: RenderSession,
    fromFrame: number,
    atFrame: number | null,
  ): Promise<void> {
    const attempt = ++this.latest;
    try {
      // Browsers only let a click start audio, so this comes before anything that waits.
      const context = (this.context ??= this.openContext());
      void context.resume();
      const node = await (this.node ??= this.createNode(context));
      if (attempt !== this.latest) return;
      const request = {
        session,
        mode: "mix",
        fromFrame,
        hearsOriginal: false,
        leadSeconds: LEAD_SECONDS,
      } as const;
      if (await node.prepare(request)) node.start(atFrame);
    } catch (reason) {
      if (attempt !== this.latest) return;
      // What was playing before goes on until it is told to stop.
      this.stopByItself();
      throw reason;
    }
  }

  private openContext(): AudioContext {
    const context = new AudioContext({ latencyHint: "playback" });
    context.addEventListener("statechange", () => {
      // A phone call, for example, stops the audio without asking.
      if (context.state !== "running" && this.startedAt !== null) this.stopByItself();
    });
    return context;
  }

  private async createNode(context: AudioContext): Promise<PlaybackNode> {
    const node = await PlaybackNode.create(context, this.rpc);
    node.onStarted = (contextFrame) => {
      this.startedAt ??= contextFrame / context.sampleRate;
    };
    node.onEnded = () => {
      this.stopByItself();
    };
    return node;
  }

  private stopByItself(): void {
    const { position } = this;
    this.halt(position);
    for (const listener of this.listeners) listener(position);
  }

  private halt(position: number): void {
    this.latest++;
    this.isPlaying = false;
    this.startFrame = position;
    this.startedAt = null;
    this.node?.then(
      (node) => {
        if (!this.isPlaying) node.stop();
      },
      // `play` has already said so.
      () => undefined,
    );
    setTimeout(() => {
      if (!this.isPlaying) void this.context?.suspend();
    }, IDLE_MS);
  }
}
