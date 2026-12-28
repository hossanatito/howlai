import type { Preset } from "@howlsai/engine";

/** In the order the studio shows them. Projects refer to them by `id`, so an id never changes. */
export const presets: readonly Preset[] = [
  { version: 1, id: "clean", name: "Original", modules: [] },
  {
    version: 1,
    id: "soft-tune",
    name: "Soft Tune",
    modules: [tune({ speedMs: 80 })],
  },
  {
    version: 1,
    id: "hard-tune",
    name: "Hard Tune",
    modules: [tune({ speedMs: 0 })],
  },
];

/** The key is left open here: it belongs to the song. */
function tune({ speedMs }: { speedMs: number }) {
  const params = { speedMs, amount: 100, root: "nearest", scale: "major" };
  return { type: "pitch", bypass: false, params };
}
