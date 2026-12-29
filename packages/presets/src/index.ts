import { cleanVocal } from "./clean-vocal";
import { funVoices } from "./fun-voices";
import type { Pack, SoundCard } from "./sound-card";
import { tuned } from "./tuned";

export type { Pack, SoundCard };

/** In the order the studio shows them. */
export const packs: readonly Pack[] = ["Clean vocal", "Tuned", "Fun voices"];

/** The untouched vocal. */
const original: SoundCard = {
  version: 1,
  id: "clean",
  name: "Original",
  pack: null,
  hint: "Just as you sang it",
  trimDb: 0,
  modules: [],
};

/**
 * In the order the studio shows them within a pack. The first one is the untouched vocal. Projects
 * refer to them by `id`, so an id never changes. The trims are the median of what 35 sung songs
 * needed to stay as loud as they were.
 */
export const presets: readonly SoundCard[] = [original, ...cleanVocal, ...tuned, ...funVoices];
