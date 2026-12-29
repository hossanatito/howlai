import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import { vi } from "vitest";
import { serveRpc } from "../web/rpc";
import { createMp3Handlers, type Mp3Api } from "../web/worker/mp3-api";

type Behaviour = "works" | "cannot be loaded" | "never arrives";

/** Stands in for the worker that makes MP3s, as Node has none like it. Returns every one that was started. */
export function installStandInMp3Worker(behaviour: Behaviour = "works"): { isRunning: boolean }[] {
  const started: { isRunning: boolean }[] = [];

  class StandInWorker extends EventTarget {
    private readonly channel = new MessageChannel();
    isRunning = true;

    constructor() {
      super();
      started.push(this);
      // The encoder starts a worker too, and finds one of Node's own as long as this is not there.
      vi.stubGlobal("Worker", undefined);
      const { port1, port2 } = this.channel;
      port2.onmessage = ({ data }: MessageEvent<unknown>) => {
        this.dispatchEvent(new MessageEvent("message", { data }));
      };
      if (behaviour === "works") {
        serveRpc<Mp3Api>(port1, createMp3Handlers());
        port1.start();
      }
      if (behaviour === "cannot be loaded") {
        queueMicrotask(() => this.dispatchEvent(new Event("error")));
      }
    }

    postMessage(message: unknown, transfer: Transferable[]): void {
      this.channel.port2.postMessage(message, transfer);
    }

    terminate(): void {
      this.isRunning = false;
      vi.stubGlobal("Worker", StandInWorker);
      this.channel.port1.close();
      this.channel.port2.close();
    }
  }

  registerMp3Encoder();
  vi.stubGlobal("Worker", StandInWorker);
  return started;
}
