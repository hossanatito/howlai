import type { EngineApi } from "../protocol";
import { serveRpc } from "../rpc";
import { AssetPool } from "./asset-pool";
import { captureTake } from "./capture-take";
import { DOWNLOAD_MS, exportWav } from "./export-wav";
import { importFile, importPcm } from "./import-audio";
import { OpfsAudioStore } from "./opfs-audio-store";
import { PreviewHost } from "./preview-stream";
import { recoverTake } from "./recover-take";
import { sweep } from "./sweep";

/** Long enough for an import to finish and be saved to its project. */
const UNUSED_ASSET_MS = 60 * 60 * 1_000;

const audio = new OpfsAudioStore("audio");
const exports = new OpfsAudioStore("exports");
const pool = new AssetPool(audio);
const preview = new PreviewHost(pool);

serveRpc<EngineApi>(self, {
  importFile: (params, context) => importFile(audio, params, context),
  importPcm: (params, context) => importPcm(audio, params, context),
  captureTake: (params) => captureTake(audio, params),
  startPreview: (params) => preview.start(params),
  updatePreview: (settings) => Promise.resolve(preview.update(settings)),
  exportWav: async (params, context) => {
    const { id, clipped } = await exportWav({ pool, exports }, params, context);
    return { file: await exports.toFile(id), clipped };
  },
  recoverTake: (id) => recoverTake(audio, id),
  deleteAssets: async (ids) => {
    await Promise.all(ids.map((id) => audio.remove(id)));
  },
  sweepAssets: (keep) => sweep(audio, { keep, olderThanMs: UNUSED_ASSET_MS }),
  deleteExports: () => sweep(exports, { olderThanMs: 0 }),
  freeBytes: () => audio.freeBytes(),
});

// Exports are copies, so none should outlive its download. Without storage there are none.
sweep(exports, { olderThanMs: DOWNLOAD_MS }).catch(() => undefined);
