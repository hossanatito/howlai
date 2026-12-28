export type EnvironmentCheck =
  | { readonly supported: true }
  | { readonly supported: false; readonly reason: "old-browser" | "no-storage" };

/** Finds out whether this browser can run the studio, before the user puts any work in. */
export async function checkEnvironment(): Promise<EnvironmentCheck> {
  const hasFeatures =
    "AudioWorkletNode" in globalThis &&
    "indexedDB" in globalThis &&
    "storage" in navigator &&
    "getDirectory" in navigator.storage;
  if (!hasFeatures) return { supported: false, reason: "old-browser" };

  try {
    // Private windows often have the feature but refuse to use it.
    await navigator.storage.getDirectory();
    return { supported: true };
  } catch {
    return { supported: false, reason: "no-storage" };
  }
}
