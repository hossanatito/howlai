import type { Page } from "@playwright/test";

/** What V8 says about one thread. The browser knows more fields than Playwright's types. */
interface HeapUsage {
  readonly usedSize: number;
  /** Memory of typed arrays, which is where audio is. */
  readonly backingStorageSize: number;
}

/**
 * Returns a function that clears garbage and tells how many MB the page and its workers still use.
 * The size of the process says less, as a browser keeps much of what was freed for later.
 */
export async function watchLiveMemory(page: Page): Promise<() => Promise<number>> {
  const session = await page.context().newCDPSession(page);
  // Playwright's types only know the newer way to talk to workers, which its sessions cannot use.
  const send = session.send.bind(session) as (method: string, params?: object) => Promise<unknown>;
  const workers = new Set<string>();
  const waiting = new Map<number, (result: unknown) => void>();
  let lastId = 0;

  session.on("Target.attachedToTarget", ({ sessionId }) => workers.add(sessionId));
  session.on("Target.detachedFromTarget", ({ sessionId }) => workers.delete(sessionId));
  session.on("Target.receivedMessageFromTarget", ({ message }) => {
    const { id, result } = JSON.parse(message) as { id?: number; result?: unknown };
    if (id !== undefined) waiting.get(id)?.(result);
  });
  await send("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: false,
  });

  const sendTo = (sessionId: string) => (method: string) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++lastId;
      waiting.set(id, resolve);
      const message = JSON.stringify({ id, method });
      send("Target.sendMessageToTarget", { sessionId, message }).catch(reject);
    });

  return async () => {
    const threads = [send, ...[...workers].map(sendTo)];
    const sizes = await Promise.all(
      threads.map(async (ask) => {
        await ask("HeapProfiler.collectGarbage");
        const usage = (await ask("Runtime.getHeapUsage")) as HeapUsage;
        return usage.usedSize + usage.backingStorageSize;
      }),
    );
    return sizes.reduce((sum, size) => sum + size, 0) / 1_024 ** 2;
  };
}
