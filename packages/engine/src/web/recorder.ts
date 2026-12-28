import { vocalOffsetFrames } from "../core/alignment";
import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "../core/constants";
import type { CaptureCommand, CaptureEvent } from "./capture-protocol";
import { EngineError } from "./errors";
import { inputLatencySeconds, outputLatencySeconds } from "./latency";
import { openMicrophone } from "./microphone";
import type { PcmEndReason, PcmMessage } from "./pcm-stream";
import { PlaybackNode } from "./playback-node";
import type { AssetRef, AudioAsset, EngineApi, TakeEndReason } from "./protocol";
import type { RpcClient } from "./rpc";

/** The beat cannot change while recording, so it can be prepared well ahead. */
const BEAT_LEAD_SECONDS = 1;
/** Time for the start signal to reach the audio thread before the frame it names. */
const START_DELAY_SECONDS = 0.1;
/** How long the audio thread gets to hand over the last moments of a take. */
const FINAL_AUDIO_MS = 300;

export interface RecordOptions {
  /** The id to store the take under. */
  readonly assetId: string;
  /** What the singer hears. */
  readonly beat: {
    readonly asset: AssetRef;
    readonly gainDb: number;
    readonly muted: boolean;
  } | null;
}

export interface Take {
  readonly asset: AudioAsset;
  /** Where the take starts, counted from the start of the beat it was sung to. */
  readonly vocalOffsetFrames: number;
  readonly reason: TakeEndReason;
}

export interface Recorder {
  /** Asks for the microphone and starts reporting its level. */
  open(): Promise<void>;
  /** Records until `stop`, the length limit, or trouble. Resolves once the take is stored. */
  start(options: RecordOptions): Promise<Take>;
  stop(): void;
  /** Where a take sung to a beat will start, by the delays this device reports. */
  readonly vocalOffsetFrames: number;
  readonly elapsedSeconds: number;
  /** Reports the loudest input sample about 20 times a second. */
  onLevel(listener: (peak: number) => void): () => void;
  /** Lets go of the microphone. */
  close(): Promise<void>;
}

interface Session {
  readonly context: AudioContext;
  readonly track: MediaStreamTrack;
  readonly capture: AudioWorkletNode;
  readonly playback: PlaybackNode;
}

/** The take being recorded. */
interface Recording {
  readonly startsAt: number;
  /** The latest reading. Once a phone call has stopped the audio, the browser reports nothing. */
  vocalOffsetFrames: number;
  /** Passes audio on to the worker. */
  readonly forward: (message: PcmMessage) => void;
}

export class EngineRecorder implements Recorder {
  private session: Session | null = null;
  private recording: Recording | null = null;
  /** Set by `stop`, which may come while the beat is still being prepared. */
  private isStopRequested = false;
  private readonly levelListeners = new Set<(peak: number) => void>();

  constructor(private readonly rpc: RpcClient<EngineApi>) {}

  get vocalOffsetFrames(): number {
    if (!this.session) return 0;
    const { context, track } = this.session;
    return vocalOffsetFrames(
      { outputSeconds: outputLatencySeconds(context), inputSeconds: inputLatencySeconds(track) },
      SAMPLE_RATE,
    );
  }

  get elapsedSeconds(): number {
    if (!this.session || !this.recording) return 0;
    return Math.max(0, this.session.context.currentTime - this.recording.startsAt);
  }

  async open(): Promise<void> {
    if (this.session) return;
    const stream = await openMicrophone(navigator.mediaDevices);
    const [track] = stream.getAudioTracks();
    // Created only now, because opening the microphone can change the rate the device runs at.
    const context = new AudioContext({ latencyHint: "interactive" });
    try {
      await context.audioWorklet.addModule(
        new URL("./worklets/capture.worklet.js", import.meta.url),
      );
      const playback = await PlaybackNode.create(context, this.rpc);
      const capture = new AudioWorkletNode(context, "howlsai-capture");
      capture.port.onmessage = ({ data }: MessageEvent<CaptureEvent>) => {
        this.receive(data);
      };
      context.createMediaStreamSource(stream).connect(capture);
      // Its output is silent, but some browsers only run nodes that lead somewhere.
      capture.connect(context.destination);
      await context.resume();

      track.addEventListener("ended", () => {
        this.stopEarly();
      });
      context.addEventListener("statechange", () => {
        if (context.state !== "running") this.stopEarly();
      });
      this.session = { context, track, capture, playback };
    } catch (reason) {
      track.stop();
      await context.close();
      throw reason;
    }
  }

  async start({ assetId, beat }: RecordOptions): Promise<Take> {
    const { session } = this;
    if (!session || this.recording) throw new EngineError("internal", "Not ready to record");
    this.isStopRequested = false;
    if (beat) {
      const mix = { vocalOffsetFrames: 0, beatGainDb: beat.gainDb, beatMuted: beat.muted };
      await session.playback.prepare({
        session: { vocal: null, beat: beat.asset, mix, modules: [] },
        mode: "beat",
        fromFrame: 0,
        leadSeconds: BEAT_LEAD_SECONDS,
      });
    }
    const wakeLock = await keepScreenOn();
    try {
      return await this.capture(session, assetId, beat !== null);
    } finally {
      void wakeLock?.release();
    }
  }

  stop(): void {
    this.isStopRequested = true;
    if (this.session && this.recording)
      send(this.session.capture, { type: "stop", reason: "stopped" });
  }

  onLevel(listener: (peak: number) => void): () => void {
    this.levelListeners.add(listener);
    return () => this.levelListeners.delete(listener);
  }

  async close(): Promise<void> {
    const { session } = this;
    this.session = null;
    session?.track.stop();
    if (session && session.context.state !== "closed") await session.context.close();
  }

  /** Records from the same moment that the beat starts, if there is one. */
  private async capture(
    { context, capture, playback }: Session,
    id: string,
    hasBeat: boolean,
  ): Promise<Take> {
    const { sampleRate } = context;
    const { port1, port2 } = new MessageChannel();
    const taken = this.rpc.call(
      "captureTake",
      { id, sampleRate, port: port2 },
      { transfer: [port2] },
    );
    const atFrame = Math.ceil((context.currentTime + START_DELAY_SECONDS) * sampleRate);
    const recording: Recording = {
      startsAt: atFrame / sampleRate,
      vocalOffsetFrames: this.vocalOffsetFrames,
      forward: (message) => {
        const transfer =
          message.type === "audio" ? message.channels.map(({ buffer }) => buffer) : [];
        port1.postMessage(message, transfer);
      },
    };
    this.recording = recording;
    const maxFrames = Math.ceil((MAX_TAKE_FRAMES / SAMPLE_RATE) * sampleRate);
    send(capture, { type: "record", atFrame, maxFrames });
    if (hasBeat) playback.start(atFrame);
    if (this.isStopRequested) this.stop();
    try {
      const { asset, reason } = await taken;
      return { asset, reason, vocalOffsetFrames: hasBeat ? recording.vocalOffsetFrames : 0 };
    } finally {
      // The worker may have ended the take itself, so the audio thread might still be recording.
      send(capture, { type: "stop", reason: "stopped" });
      playback.stop();
      port1.close();
      this.recording = null;
    }
  }

  private receive(event: CaptureEvent): void {
    if (event.type === "level") {
      for (const listener of this.levelListeners) listener(event.peak);
    } else if (event.type === "audio" && this.recording) {
      this.recording.vocalOffsetFrames = this.vocalOffsetFrames;
      this.recording.forward(event);
    } else if (event.type === "ended") {
      this.end(event.reason);
    }
  }

  private end(reason: PcmEndReason): void {
    this.recording?.forward({ type: "end", reason });
  }

  /** The microphone is gone. The audio thread may be too, so this does not wait for it for long. */
  private stopEarly(): void {
    const { recording, session } = this;
    if (!recording || !session) return;
    send(session.capture, { type: "stop", reason: "mic-lost" });
    setTimeout(() => {
      if (this.recording === recording) this.end("mic-lost");
    }, FINAL_AUDIO_MS);
  }
}

function send(node: AudioWorkletNode, command: CaptureCommand): void {
  node.port.postMessage(command);
}

/** A phone that locks its screen stops recording. Browsers without this feature just carry on. */
async function keepScreenOn(): Promise<WakeLockSentinel | null> {
  try {
    return await navigator.wakeLock.request("screen");
  } catch {
    return null;
  }
}
