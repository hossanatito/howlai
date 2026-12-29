import { createBlock, type AudioBlock } from "../core/audio";
import { effects } from "../core/effects";
import { createRenderer, type MixSettings, type RendererOptions } from "../core/renderer";
import { NO_VOICE } from "../core/voice/analysis";

type SongOptions = Partial<Omit<RendererOptions, "mix">> & { readonly mix?: Partial<MixSettings> };

/** Renders everything from start to end with the real effects. What is left out changes nothing. */
export async function renderSong({ mix, ...options }: SongOptions): Promise<AudioBlock> {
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
  const output = createBlock(renderer.channels, renderer.totalFrames);
  renderer.render(output, renderer.totalFrames);
  return output;
}
