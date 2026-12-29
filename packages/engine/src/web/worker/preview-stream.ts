import { createBlock } from "../../core/audio";
import { SAMPLE_RATE } from "../../core/constants";
import { createResampler, type Resampler } from "../../core/resampler";
import { EngineError } from "../errors";
import type { PlayerChunk, PlayerFeedback } from "../player-protocol";
import type { PreviewSettings, StartPreviewParams } from "../protocol";
import { openSession, type OpenSession, type SessionDeps } from "./open-session";

const FRAMES_PER_CHUNK = 2_048;

/** A stretch of a song ends this gently, so that nothing clicks. */
const FADE_FRAMES = 0.02 * SAMPLE_RATE;

/**
 * How far ahead a preview is rendered that is about to be replaced. Getting the next one ready can keep
 * a slow device busy for longer than the usual lead lasts.
 */
const PARTING_LEAD_SECONDS = 0.5;

/** The one that is heard, the one to follow it, and one that has just been overtaken. */
const MAX_OPEN_STREAMS = 3;

/** Runs the preview, and the one before it for as long as the player still needs that. */
export class PreviewHost {
  private current: PreviewStream | null = null;
  /** Those that may still be open, oldest first. */
  private streams: PreviewStream[] = [];
  private starts = 0;

  constructor(private readonly deps: SessionDeps) {}

  /** Resolves once enough is rendered to start playing. */
  async start(params: StartPreviewParams): Promise<void> {
    const start = ++this.starts;
    // From here on, a change is for the new one, which cannot take it yet.
    this.current?.stockUp();
    this.current = null;
    const session = await openSession(this.deps, params.session, {
      mode: params.mode,
      isLevelled: true,
      canCompare: true,
    });
    if (start !== this.starts) {
      session.close();
      throw new EngineError("cancelled");
    }
    this.current = new PreviewStream(session, params);
    // The player closes those it is done with. Should it forget one, the file must not stay open.
    this.streams = [...this.streams.filter(({ isOpen }) => isOpen), this.current];
    if (this.streams.length > MAX_OPEN_STREAMS) this.streams.shift()?.close();
  }

  /** Changes what is rendered from now on. Returns false if playback has to be restarted instead. */
  update(settings: PreviewSettings): boolean {
    return this.current?.update(settings) ?? false;
  }
}

/** Renders a little ahead of the player, and further only as audio gets played. */
class PreviewStream {
  private readonly resampler: Resampler;
  private readonly port: MessagePort;
  private leadFrames: number;
  /** The next frame to render, at the engine's rate. */
  private renderPosition: number;
  /** How much was sent and played, at the player's rate. */
  private sentFrames = 0;
  private playedFrames = 0;
  /** Whether there is more to render. */
  isOpen = true;

  constructor(
    private readonly session: OpenSession,
    private readonly params: StartPreviewParams,
  ) {
    const { fromFrame, sampleRate, leadSeconds, port } = params;
    this.renderPosition = fromFrame;
    this.leadFrames = Math.ceil(leadSeconds * sampleRate);
    this.resampler = createResampler({
      fromRate: SAMPLE_RATE,
      toRate: sampleRate,
      channels: session.renderer.channels,
    });
    this.port = port;
    port.onmessage = ({ data }: MessageEvent<PlayerFeedback>) => {
      if (data.type === "stop") this.close();
      else this.fill(data.position);
    };
    session.renderer.hearOriginal(params.hearsOriginal);
    session.renderer.seek(fromFrame);
    this.fill(0);
  }

  update({ mix, modules, hearsOriginal }: PreviewSettings): boolean {
    const { renderer } = this.session;
    // Until its successor is ready, a preview that cannot take the change goes on as it was.
    if (!this.isOpen || !renderer.updateModules(modules)) return false;
    renderer.updateMix(mix);
    renderer.hearOriginal(hearsOriginal);
    return true;
  }

  /** Renders further ahead from now on. Changes would take longer to be heard, so none may follow. */
  stockUp(): void {
    this.leadFrames = Math.ceil(PARTING_LEAD_SECONDS * this.params.sampleRate);
    this.fill(this.playedFrames);
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.session.close();
    this.port.close();
  }

  private fill(playedFrames: number): void {
    this.playedFrames = playedFrames;
    while (this.isOpen && this.sentFrames < this.playedFrames + this.leadFrames) this.sendChunk();
  }

  private sendChunk(): void {
    const { renderer } = this.session;
    const toFrame = this.params.toFrame ?? Infinity;
    const end = Math.min(toFrame, renderer.totalFrames);
    const frames = Math.min(FRAMES_PER_CHUNK, end - this.renderPosition);
    if (frames <= 0) {
      this.send(this.resampler.flush(), true);
      // The player still needs the port, but nothing more will be read from disk.
      this.isOpen = false;
      this.session.close();
      return;
    }
    const block = createBlock(renderer.channels, frames);
    renderer.render(block, frames);
    this.renderPosition += frames;
    if (toFrame < renderer.totalFrames) fadeOut(block, frames, toFrame - this.renderPosition);
    this.send(this.resampler.process(block, frames), false);
  }

  private send(channels: Float32Array[], last: boolean): void {
    const chunk: PlayerChunk = { type: "chunk", position: this.sentFrames, channels, last };
    this.sentFrames += channels[0].length;
    this.port.postMessage(
      chunk,
      channels.map((channel) => channel.buffer),
    );
  }
}

/** Fades out what is within reach of the end, which comes `framesAfter` this block. */
function fadeOut(block: readonly Float32Array[], frames: number, framesAfter: number): void {
  for (let i = Math.max(0, frames + framesAfter - FADE_FRAMES); i < frames; i++) {
    const gain = (frames + framesAfter - 1 - i) / FADE_FRAMES;
    for (const channel of block) channel[i] *= gain;
  }
}
