/** The browser's estimate of how much more fits. */
export async function freeBytes(storage: StorageManager): Promise<number> {
  // Safari 16 cannot tell. Running out of space is noticed when writing as well.
  if (!("estimate" in storage)) return Infinity;
  const { quota = Infinity, usage = 0 } = await storage.estimate();
  return quota - usage;
}
