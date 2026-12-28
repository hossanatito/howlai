/** Long enough for a page that is just closing to finish saving. */
const PATIENCE_MS = 1_500;

/**
 * Keeps other tabs out of a project until the returned function is called. Resolves to null if
 * another tab has it open.
 */
export type LockProject = (id: string) => Promise<(() => void) | null>;

export const lockProject: LockProject = (id) =>
  new Promise((resolve) => {
    const options = { signal: AbortSignal.timeout(PATIENCE_MS) };
    navigator.locks
      .request(`howlsai-project-${id}`, options, () => new Promise<void>(resolve))
      .catch(() => {
        resolve(null);
      });
  });
