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
  /**
   * Plays from `fromFrame` to `toFrame` or the end, replacing whatever was playing. Must first be
   * called from a click.
   */
  play(session: RenderSession, fromFrame: number, toFrame?: number): Promise<void>;
  /** Stops and returns the frame that was being heard. */
  pause(): number;
  /**
   * Applies a change to the level, timing or effects while playing. Resolves once it is in place, or a
   * later change is.
   */
  update(session: RenderSession): Promise<void>;
  /** Plays the vocal without its effects, or with them again. It stays that way between playbacks. */
  hearOriginal(isOn: boolean): Promise<void>;
  /** The frame being heard now. */
  readonly position: number;
  readonly playing: boolean;
  /**
   * Reports playback that stops by itself, at the end or because the device took the audio away.
   * Returns a function that ends the subscription.
   */
  onStopped(listener: (position: number) => void): () => void;
  /**
   * Reports the loudest sample of what is heard, many times a second, and 0 when playback stops.
   * Returns a function that ends the subscription.
   */
  onLevel(listener: (peak: number) => void): () => void;
  dispose(): Promise<void>;
}

export class EnginePlayer implements Player {
  private context: AudioContext | null = null;
  private node: Promise<PlaybackNode> | null = null;
  private readonly stopListeners = new Set<(position: number) => void>();
  private readonly levelListeners = new Set<(peak: number) => void>();
  private isPlaying = false;
  /** What should be heard, which can be ahead of what the engine renders. */
  private session: RenderSession | null = null;
  private hearsOriginal = false;
  /** Whether the engine has all of that. */
  private isUpToDate = false;
  /** What the engine is busy with: it gets one thing at a time. */
  private work: Promise<void> | null = null;
  /** Brings the engine up to date after that, however many changes come until then. */
  private nextWork: Promise<void> | null = null;
  private startFrame = 0;
  private endFrame: number | null = null;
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

  async play(session: RenderSession, fromFrame: number, toFrame?: number): Promise<void> {
    this.session = session;
    this.startFrame = fromFrame;
    this.endFrame = toFrame ?? null;
    this.startedAt = null;
    this.isPlaying = true;
    await this.track(this.begin(fromFrame, null));
  }

  pause(): number {
    const { position } = this;
    this.halt(position);
    return position;
  }

  async update(session: RenderSession): Promise<void> {
    if (!this.isPlaying) return;
    this.session = session;
    await this.catchUp();
  }

  async hearOriginal(isOn: boolean): Promise<void> {
    this.hearsOriginal = isOn;
    if (this.isPlaying) await this.catchUp();
  }

  onStopped(listener: (position: number) => void): () => void {
    this.stopListeners.add(listener);
    return () => this.stopListeners.delete(listener);
  }

  onLevel(listener: (peak: number) => void): () => void {
    this.levelListeners.add(listener);
    return () => this.levelListeners.delete(listener);
  }

  async dispose(): Promise<void> {
    this.halt(this.position);
    await this.context?.close();
    this.context = null;
    this.node = null;
  }

  /**
   * Has the engine render what is wanted now. While a finger moves a slider, changes come faster than
   * the engine can take them, so those that are overtaken are never sent.
   */
  private catchUp(): Promise<void> {
    this.isUpToDate = false;
    if (!this.work) return this.sendChange();
    return (this.nextWork ??= this.waitAndSendChange());
  }

  private async waitAndSendChange(): Promise<void> {
    // If that fails, whoever asked for it is told.
    while (this.work) await this.work.catch(() => undefined);
    this.nextWork = null;
    await this.sendChange();
  }

  private async sendChange(): Promise<void> {
    if (this.isPlaying && !this.isUpToDate) await this.track(this.change());
  }

  private track(work: Promise<void>): Promise<void> {
    this.work = work;
    const finish = () => {
      if (this.work === work) this.work = null;
    };
    work.then(finish, finish);
    return work;
  }

  private async change(): Promise<void> {
    if (!this.session) return;
    const attempt = this.latest;
    const { mix, modules } = this.session;
    const { hearsOriginal } = this;
    this.isUpToDate = true;
    const isApplied = await this.rpc.call("updatePreview", { mix, modules, hearsOriginal });
    if (!isApplied && attempt === this.latest) await this.changeOver();
  }

  /** Starts anew without a break: the song goes on in time, and so does the clock. */
  private async changeOver(): Promise<void> {
    if (!this.context || this.startedAt === null) {
      await this.begin(this.startFrame, null);
      return;
    }
    const { currentTime, sampleRate } = this.context;
    const atFrame = Math.round((currentTime + CHANGE_OVER_SECONDS) * sampleRate);
    const seconds = atFrame / sampleRate - this.startedAt;
    await this.begin(this.startFrame + Math.round(seconds * SAMPLE_RATE), atFrame);
  }

  /** Has the engine render from `fromFrame`, to be heard on context frame `atFrame` or right away. */
  private async begin(fromFrame: number, atFrame: number | null): Promise<void> {
    const attempt = ++this.latest;
    try {
      // Browsers only let a click start audio, so this comes before anything that waits.
      const context = (this.context ??= this.openContext());
      void context.resume();
      const node = await (this.node ??= this.createNode(context));
      const { session, hearsOriginal, endFrame: toFrame } = this;
      if (attempt !== this.latest || !session) return;
      this.isUpToDate = true;
      const isReady = await node.prepare({
        session,
        mode: "mix",
        fromFrame,
        toFrame,
        hearsOriginal,
        leadSeconds: LEAD_SECONDS,
      });
      if (isReady) node.start(atFrame);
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
    const node = await PlaybackNode.create(context, this.rpc).catch((reason: unknown) => {
      // The next attempt has to begin from scratch.
      this.context = null;
      this.node = null;
      void context.close();
      throw reason;
    });
    node.onStarted = (contextFrame) => {
      this.startedAt ??= contextFrame / context.sampleRate;
    };
    node.onEnded = () => {
      this.stopByItself();
    };
    node.onLevel = (peak) => {
      if (this.isPlaying) this.reportLevel(peak);
    };
    return node;
  }

  private stopByItself(): void {
    const { position } = this;
    this.halt(position);
    for (const listener of this.stopListeners) listener(position);
  }

  private reportLevel(peak: number): void {
    for (const listener of this.levelListeners) listener(peak);
  }

  private halt(position: number): void {
    this.latest++;
    this.isPlaying = false;
    this.startFrame = position;
    this.startedAt = null;
    this.reportLevel(0);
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
