import type { RenderMode } from "../core/renderer";
import type { PlayerCommand, PlayerEvent } from "./player-protocol";
import type { EngineApi, RenderSession } from "./protocol";
import type { RpcClient } from "./rpc";

export interface PlaybackRequest {
  readonly session: RenderSession;
  readonly mode: RenderMode;
  readonly fromFrame: number;
  /** How much to keep rendered ahead. More is safer; less makes changes audible sooner. */
  readonly leadSeconds: number;
}

/** An audio node that plays what the engine worker renders. */
export class PlaybackNode {
  /** Called with the context frame that playback began on. */
  onStarted: (contextFrame: number) => void = () => undefined;
  onEnded: () => void = () => undefined;
  /** Counts playbacks, so that news about an old one can be told apart. */
  private current = 0;
  private readonly node: AudioWorkletNode;

  private constructor(
    private readonly context: AudioContext,
    private readonly rpc: RpcClient<EngineApi>,
  ) {
    this.node = new AudioWorkletNode(context, "howlsai-player", {
      numberOfInputs: 0,
      outputChannelCount: [2],
    });
    this.node.port.onmessage = ({ data }: MessageEvent<PlayerEvent>) => {
      if (data.id !== this.current) return;
      if (data.type === "started") this.onStarted(data.contextFrame);
      else this.onEnded();
    };
    this.node.connect(context.destination);
  }

  static async create(context: AudioContext, rpc: RpcClient<EngineApi>): Promise<PlaybackNode> {
    const worklet = new URL("./worklets/player.worklet.js", import.meta.url);
    await context.audioWorklet.addModule(worklet);
    return new PlaybackNode(context, rpc);
  }

  /**
   * Gets audio ready. Whatever is playing goes on until `start` or `stop`. Returns false if `stop` or
   * another `prepare` came in the meantime.
   */
  async prepare(request: PlaybackRequest): Promise<boolean> {
    const id = ++this.current;
    const { port1, port2 } = new MessageChannel();
    this.send({ type: "open", id, port: port2 }, [port2]);
    try {
      const { sampleRate } = this.context;
      const params = { ...request, sampleRate, port: port1 };
      await this.rpc.call("startPreview", params, { transfer: [port1] });
    } catch (reason) {
      if (id === this.current) throw reason;
    }
    return id === this.current;
  }

  /** Starts what was prepared on context frame `atFrame`, or right away if it is null. */
  start(atFrame: number | null): void {
    this.send({ type: "start", id: this.current, atFrame });
  }

  stop(): void {
    this.current++;
    this.send({ type: "stop" });
  }

  private send(command: PlayerCommand, transfer: Transferable[] = []): void {
    this.node.port.postMessage(command, transfer);
  }
}
