import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineError } from "./errors";
import { createRpcClient, serveRpc, type RpcHandlers } from "./rpc";

interface TestApi {
  double(value: number): number;
  fail(code: "too-long" | "crash"): never;
  slow(steps: number): string;
}

const handlers: RpcHandlers<TestApi> = {
  double: (value) => Promise.resolve(value * 2),
  fail: (code) =>
    Promise.reject(code === "crash" ? new TypeError("oops") : new EngineError(code, "Too long")),
  slow: async (steps, { signal, onProgress }) => {
    for (let step = 1; step <= steps; step++) {
      onProgress(step / steps);
      await new Promise((resolve) => setTimeout(resolve, 1));
      signal.throwIfAborted();
    }
    return "done";
  },
};

const channels: MessageChannel[] = [];

function connect() {
  const channel = new MessageChannel();
  channels.push(channel);
  serveRpc(channel.port1, handlers);
  channel.port1.start();
  channel.port2.start();
  return createRpcClient<TestApi>(channel.port2);
}

afterEach(() => {
  for (const { port1, port2 } of channels.splice(0)) {
    port1.close();
    port2.close();
  }
});

describe("rpc", () => {
  it("matches answers to calls", async () => {
    const client = connect();
    const answers = await Promise.all([client.call("double", 2), client.call("double", 5)]);
    expect(answers).toEqual([4, 10]);
  });

  it("carries an engine error across with its code", async () => {
    const error = await connect()
      .call("fail", "too-long")
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(EngineError);
    expect(error).toMatchObject({ code: "too-long", message: "Too long" });
  });

  it("reports anything unexpected as an internal error", async () => {
    await expect(connect().call("fail", "crash")).rejects.toMatchObject({
      code: "internal",
      message: "oops",
    });
  });

  it("reports progress", async () => {
    const onProgress = vi.fn();
    await connect().call("slow", 4, { onProgress });
    expect(onProgress.mock.calls).toEqual([[0.25], [0.5], [0.75], [1]]);
  });

  it("cancels a call that is under way", async () => {
    const controller = new AbortController();
    const onProgress = vi.fn(() => {
      controller.abort();
    });
    const call = connect().call("slow", 1_000, { signal: controller.signal, onProgress });
    await expect(call).rejects.toMatchObject({ code: "cancelled" });
    expect(onProgress.mock.calls.length).toBeLessThan(10);
  });

  it("does not start a call that is already cancelled", async () => {
    const call = connect().call("double", 1, { signal: AbortSignal.abort() });
    await expect(call).rejects.toMatchObject({ code: "cancelled" });
  });

  it("rejects everything outstanding when the other side dies", async () => {
    const client = connect();
    const call = client.call("slow", 1_000);
    client.fail(new EngineError("internal", "The worker stopped"));
    await expect(call).rejects.toThrow("The worker stopped");
    await expect(client.call("double", 1)).rejects.toThrow("The worker stopped");
  });
});
