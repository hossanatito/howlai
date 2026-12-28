export type PcmEndReason = "stopped" | "limit" | "mic-lost";

/** Raw audio sent through a message port, one stretch at a time. */
export type PcmMessage =
  | { readonly type: "audio"; readonly channels: Float32Array[] }
  | { readonly type: "end"; readonly reason: PcmEndReason };

/** Reads audio from a port in the order it was sent, and closes the port at the end. */
export async function* readPcm(
  port: MessagePort,
): AsyncGenerator<Float32Array[], PcmEndReason, undefined> {
  const waiting: PcmMessage[] = [];
  let wake: () => void = () => undefined;
  port.onmessage = ({ data }: MessageEvent<PcmMessage>) => {
    waiting.push(data);
    wake();
  };

  try {
    for (;;) {
      const message = waiting.shift();
      if (!message) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      } else if (message.type === "end") {
        return message.reason;
      } else {
        yield message.channels;
      }
    }
  } finally {
    port.close();
  }
}
