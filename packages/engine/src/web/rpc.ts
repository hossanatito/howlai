import { EngineError, toEngineError, type EngineErrorCode } from "./errors";

/** The methods one side offers the other. Each takes one parameter. */
type Api<A> = { [M in keyof A]: (params: never) => unknown };

export interface CallContext {
  readonly signal: AbortSignal;
  readonly onProgress: (fraction: number) => void;
}

export type RpcHandlers<A extends Api<A>> = {
  readonly [M in keyof A]: (
    params: Parameters<A[M]>[0],
    context: CallContext,
  ) => Promise<ReturnType<A[M]>>;
};

export interface CallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((fraction: number) => void) | undefined;
  readonly transfer?: Transferable[];
}

export interface RpcClient<A extends Api<A>> {
  call<M extends keyof A>(
    method: M,
    params: Parameters<A[M]>[0],
    options?: CallOptions,
  ): Promise<ReturnType<A[M]>>;
  /** Rejects every call, now and later. For when the other side is gone. */
  fail(error: EngineError): void;
}

/** A worker, a worker's own scope, or a message port. */
export interface RpcPort {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

type Request =
  | { type: "call"; id: number; method: PropertyKey; params: unknown }
  | { type: "cancel"; id: number };

type Response =
  | { type: "result"; id: number; value: unknown }
  | { type: "error"; id: number; code: EngineErrorCode; message: string }
  | { type: "progress"; id: number; fraction: number };

export function serveRpc<A extends Api<A>>(port: RpcPort, handlers: RpcHandlers<A>): void {
  const running = new Map<number, AbortController>();
  const respond = (response: Response) => {
    port.postMessage(response, []);
  };

  port.addEventListener("message", ({ data }: MessageEvent<Request>) => {
    const { id } = data;
    if (data.type === "cancel") {
      running.get(id)?.abort();
      return;
    }
    const controller = new AbortController();
    running.set(id, controller);
    const onProgress = (fraction: number) => {
      respond({ type: "progress", id, fraction });
    };
    handlers[data.method as keyof A](data.params as never, {
      signal: controller.signal,
      onProgress,
    })
      .then((value) => {
        respond({ type: "result", id, value });
      })
      .catch((reason: unknown) => {
        const { code, message } = toEngineError(reason);
        respond({ type: "error", id, code, message });
      })
      .finally(() => running.delete(id));
  });
}

interface PendingCall {
  resolve(value: unknown): void;
  reject(error: EngineError): void;
  onProgress?: ((fraction: number) => void) | undefined;
}

export function createRpcClient<A extends Api<A>>(port: RpcPort): RpcClient<A> {
  const pending = new Map<number, PendingCall>();
  let nextId = 0;
  let failure: EngineError | null = null;
  const send = (request: Request, transfer: Transferable[] = []) => {
    port.postMessage(request, transfer);
  };

  port.addEventListener("message", ({ data }: MessageEvent<Response>) => {
    const call = pending.get(data.id);
    if (!call) return;
    if (data.type === "progress") {
      call.onProgress?.(data.fraction);
      return;
    }
    pending.delete(data.id);
    if (data.type === "result") call.resolve(data.value);
    else call.reject(new EngineError(data.code, data.message));
  });

  return {
    call: (method, params, { signal, onProgress, transfer } = {}) => {
      if (failure) return Promise.reject(failure);
      if (signal?.aborted) return Promise.reject(new EngineError("cancelled"));

      const id = nextId++;
      const cancel = () => {
        send({ type: "cancel", id });
      };
      signal?.addEventListener("abort", cancel);
      return new Promise<never>((resolve, reject) => {
        pending.set(id, { resolve: resolve, reject, onProgress });
        send({ type: "call", id, method, params }, transfer);
      }).finally(() => signal?.removeEventListener("abort", cancel));
    },
    fail: (error) => {
      failure = error;
      for (const call of pending.values()) call.reject(error);
      pending.clear();
    },
  };
}
