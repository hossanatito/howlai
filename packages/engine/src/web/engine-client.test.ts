import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isBorrowed } from "./borrowed";
import { createEngineClient } from "./engine-client";
import { EngineError } from "./errors";
import type { EngineApi, HeardVoice } from "./protocol";
import { serveRpc, type RpcHandlers, type RpcPort } from "./rpc";

const heard: HeardVoice = { tone: { db: [1], evidence: [1] }, isWholeSong: false };
const file = new File([], "hero.wav");
let calls: [method: string, params: unknown][];
let handlers: { -readonly [M in keyof EngineApi]?: RpcHandlers<EngineApi>[M] };

/** A worker that answers with `handlers`. */
class FakeWorker extends EventTarget {
  constructor() {
    super();
    const inside = new EventTarget();
    const portTo = (target: EventTarget) => (data: unknown) => {
      queueMicrotask(() => target.dispatchEvent(new MessageEvent("message", { data })));
    };
    this.postMessage = portTo(inside);
    const port = Object.assign(inside, { postMessage: portTo(this) }) as unknown as RpcPort;
    serveRpc<EngineApi>(port, handlers as RpcHandlers<EngineApi>);
  }
  postMessage: (data: unknown) => void;
}

const asset = (id: string) =>
  ({ id, channels: 1, frames: 48_000, peaks: new Float32Array(0), loudness: -16 }) as const;

beforeEach(() => {
  calls = [];
  handlers = {
    importFile: (params, { onProgress }) => {
      calls.push(["importFile", params]);
      onProgress(0.5);
      return Promise.resolve({ status: "imported", asset: asset(params.id) });
    },
    learnVoice: (vocal, { onProgress }) => {
      calls.push(["learnVoice", vocal]);
      onProgress(0.5);
      return Promise.resolve(heard);
    },
    deleteAssets: (ids) => {
      calls.push(["deleteAssets", ids]);
      return Promise.resolve();
    },
  };
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Learns a voice, and expects that nothing of it is left. */
async function learn(options: Parameters<ReturnType<typeof createEngineClient>["learnVoice"]>[1]) {
  const result = await createEngineClient()
    .learnVoice(file, options)
    .catch((reason: unknown) => reason);
  const imported = calls.find(([method]) => method === "importFile")?.[1] as { id: string };
  expect(calls.at(-1)).toEqual(["deleteAssets", [imported.id]]);
  return result;
}

it("learns a voice and deletes the recording", async () => {
  const progress: number[] = [];
  expect(await learn({ onProgress: (value) => progress.push(value) })).toEqual(heard);
  expect(calls.map(([method]) => method)).toEqual(["importFile", "learnVoice", "deleteAssets"]);
  expect(calls[0][1]).toMatchObject({ kind: "vocal", file });
  expect(progress).toEqual([0.3, 0.8]);
});

it("borrows a recording to match, and keeps one for a project", async () => {
  await learn({});
  await createEngineClient().importFile(file, "vocal");
  const ids = calls
    .filter(([method]) => method === "importFile")
    .map(([, params]) => (params as { id: string }).id);
  expect(ids.map(isBorrowed)).toEqual([true, false]);
});

it("deletes the recording when it cannot be read or heard", async () => {
  handlers.learnVoice = () => Promise.reject(new EngineError("cancelled"));
  expect(await learn({})).toMatchObject({ code: "cancelled" });
  calls = [];
  const { importFile } = handlers;
  handlers.importFile = async (params, context) => {
    await importFile?.(params, context);
    throw new EngineError("unsupported-file");
  };
  expect(await learn({})).toMatchObject({ code: "unsupported-file" });
});

it("deletes the recording when it is called off", async () => {
  const control = new AbortController();
  handlers.learnVoice = (_, { signal }) => {
    control.abort();
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        reject(new EngineError("cancelled"));
      });
    });
  };
  expect(await learn({ signal: control.signal })).toMatchObject({ code: "cancelled" });
});

it("does not mind when the recording cannot be deleted", async () => {
  const { deleteAssets } = handlers;
  handlers.deleteAssets = async (ids, context) => {
    await deleteAssets?.(ids, context);
    throw new EngineError("asset-busy");
  };
  expect(await learn({})).toEqual(heard);
});
