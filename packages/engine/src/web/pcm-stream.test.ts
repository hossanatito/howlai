import { expect, it } from "vitest";
import { readPcm, type PcmMessage } from "./pcm-stream";

it("yields audio in order and returns why it ended", async () => {
  const { port1, port2 } = new MessageChannel();
  const send = (message: PcmMessage) => {
    port1.postMessage(message);
  };
  send({ type: "audio", channels: [Float32Array.of(1, 2)] });
  send({ type: "audio", channels: [Float32Array.of(3)] });
  send({ type: "end", reason: "mic-lost" });

  const stream = readPcm(port2);
  expect(await stream.next()).toEqual({ done: false, value: [Float32Array.of(1, 2)] });
  expect(await stream.next()).toEqual({ done: false, value: [Float32Array.of(3)] });
  expect(await stream.next()).toEqual({ done: true, value: "mic-lost" });
});
