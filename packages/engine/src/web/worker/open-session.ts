import { effects } from "../../core/effects";
import { createRenderer, type Renderer, type RenderMode } from "../../core/renderer";
import { NO_VOICE } from "../../core/voice/analysis";
import type { RenderSession } from "../protocol";
import type { AssetPool, OpenAsset } from "./asset-pool";

export interface OpenSession {
  readonly renderer: Renderer;
  readonly close: () => void;
}

/** Opens a project's audio and gets it ready to render. */
export async function openSession(
  pool: AssetPool,
  { vocal, beat, mix, modules }: RenderSession,
  mode: RenderMode,
): Promise<OpenSession> {
  const opened: OpenAsset[] = [];
  const close = () => {
    for (const asset of opened) asset.release();
  };
  try {
    const sources = { vocal: null as OpenAsset | null, beat: null as OpenAsset | null };
    if (vocal) opened.push((sources.vocal = await pool.open(vocal)));
    if (beat) opened.push((sources.beat = await pool.open(beat)));
    const renderer = await createRenderer({
      vocal: sources.vocal?.source ?? null,
      voice: NO_VOICE,
      beat: sources.beat?.source ?? null,
      mix,
      modules,
      registry: effects,
      mode,
    });
    return { renderer, close };
  } catch (reason) {
    close();
    throw reason;
  }
}
