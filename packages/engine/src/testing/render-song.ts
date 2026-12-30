import { createBlock, type AudioBlock } from "../core/audio";
import { effects } from "../core/effects";
import { createRenderer, type MixSettings, type RendererOptions } from "../core/renderer";
import { NO_VOICE } from "../core/voice/analysis";

type SongOptions = Partial<Omit<RendererOptions, "mix">> & {
  readonly mix?: Partial<MixSettings>;
  /** Whether to play the vocal without its effects, as in a comparison. */
  readonly hearsOriginal?: boolean;
  /** The frame to start from, as when somebody presses Play in the middle. */
  readonly from?: number;
  /** The frame to stop at, if not at the end. */
  readonly to?: number;
};

/** Renders a song with the real effects. What is left out changes nothing. */
export async function renderSong({
  mix,
  from = 0,
  to,
  hearsOriginal = false,
  ...options
}: SongOptions): Promise<AudioBlock> {
  const renderer = await createRenderer({
    vocal: null,
    voice: NO_VOICE,
    beat: null,
    mix: {
      vocalOffsetFrames: 0,
      beatGainDb: 0,
      beatMuted: false,
      duckDb: 0,
      vocalTrimDb: 0,
      vocalTone: null,
      ...mix,
    },
    modules: [],
    registry: effects,
    mode: "mix",
    levels: null,
    vocalPeaks: null,
    canCompare: hearsOriginal,
    ...options,
  });
  const output = createBlock(renderer.channels, (to ?? renderer.totalFrames) - from);
  renderer.hearOriginal(hearsOriginal);
  renderer.seek(from);
  renderer.render(output, output[0].length);
  return output;
}
