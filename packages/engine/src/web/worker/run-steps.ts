import type { CallContext } from "../rpc";
import { yieldToEvents } from "./yield-to-events";

/** Does a long job step by step, and lets other work come in between. It can be called off. */
export async function runSteps<Result>(
  steps: Generator<number, Result, void>,
  { signal, onProgress }: CallContext,
): Promise<Result> {
  for (;;) {
    await yieldToEvents();
    signal.throwIfAborted();
    const step = steps.next();
    if (step.done) return step.value;
    onProgress(step.value);
  }
}
