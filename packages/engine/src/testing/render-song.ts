import { createBlock, type AudioBlock } from "../core/audio";
import { effects } from "../core/effects";
import { createRenderer, type MixSettings, type RendererOptions } from "../core/renderer";
import { NO_VOICE } from "../core/voice/analysis";

type SongOptions = Partial<Omit<RendererOptions, "mix">> & {
  readonly mix?: Partial<MixSettings>;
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
      ...mix,
    },
    modules: [],
    registry: effects,
    mode: "mix",
    levels: null,
    vocalPeaks: null,
    ...options,
  });
  const output = createBlock(renderer.channels, (to ?? renderer.totalFrames) - from);
  renderer.seek(from);
  renderer.render(output, output[0].length);
  return output;
}
