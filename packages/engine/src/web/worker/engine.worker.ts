import type { EngineApi } from "../protocol";
import { serveRpc } from "../rpc";
import { AssetPool } from "./asset-pool";
import { captureTake } from "./capture-take";
import { exportWav } from "./export-wav";
import { importFile, importPcm } from "./import-audio";
import { OpfsAudioStore } from "./opfs-audio-store";
import { PreviewHost } from "./preview-stream";
import { recoverTake } from "./recover-take";
import { sweepAssets } from "./sweep-assets";

const audio = new OpfsAudioStore("audio");
const exports = new OpfsAudioStore("exports");
const pool = new AssetPool(audio);
const preview = new PreviewHost(pool);

serveRpc<EngineApi>(self, {
  importFile: (params, context) => importFile(audio, params, context),
  importPcm: (params) => importPcm(audio, params),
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
  sweepAssets: (keep) => sweepAssets(audio, keep),
});
