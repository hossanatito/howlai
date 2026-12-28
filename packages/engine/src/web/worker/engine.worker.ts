import type { EngineApi } from "../protocol";
import { serveRpc } from "../rpc";
import { importFile, importPcm } from "./import-audio";
import { OpfsAudioStore } from "./opfs-audio-store";
import { recoverTake } from "./recover-take";
import { sweepAssets } from "./sweep-assets";

const audio = new OpfsAudioStore("audio");

serveRpc<EngineApi>(self, {
  importFile: (params, context) => importFile(audio, params, context),
  importPcm: (params) => importPcm(audio, params),
  recoverTake: (id) => recoverTake(audio, id),
  deleteAssets: async (ids) => {
    await Promise.all(ids.map((id) => audio.remove(id)));
  },
  sweepAssets: (keep) => sweepAssets(audio, keep),
});
