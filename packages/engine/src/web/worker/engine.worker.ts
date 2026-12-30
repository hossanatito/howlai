import { studySinging } from "../../core/pitch/singing";
import { findSungKey } from "../../core/pitch/sung-key";
import type { EngineApi, TrackKind } from "../protocol";
import { serveRpc } from "../rpc";
import { AssetPool } from "./asset-pool";
import { captureTake } from "./capture-take";
import { DOWNLOAD_MS, exportSong } from "./export-song";
import { importFile, importPcm } from "./import-audio";
import { measureLoudness } from "./measure-loudness";
import { hearVoice, measureSound } from "./measure-tone";
import { OpfsAudioStore } from "./opfs-audio-store";
import { PreviewHost } from "./preview-stream";
import { recoverTake } from "./recover-take";
import { runSteps } from "./run-steps";
import { exportFormats } from "./song-writers";
import { studyBeatAsset } from "./study-beat-asset";
import { sweep, sweepLeftovers } from "./sweep";
import { VoiceLibrary } from "./voice-library";

/** Long enough for an import to finish and be saved to its project. */
const UNUSED_ASSET_MS = 60 * 60 * 1_000;

const audio = new OpfsAudioStore("audio");
const exports = new OpfsAudioStore("exports");
const voiceFiles = new OpfsAudioStore("voices");
const pool = new AssetPool(audio);
const voices = new VoiceLibrary(pool, voiceFiles);
const preview = new PreviewHost({ pool, voices });

const listenTo = ({ id, kind }: { id: string; kind: TrackKind }) =>
  kind === "vocal" ? voices.listen(id) : undefined;

serveRpc<EngineApi>(self, {
  importFile: (params, context) => importFile(audio, params, context, listenTo(params)),
  importPcm: (params, context) => importPcm(audio, params, context, listenTo(params)),
  captureTake: (params) => captureTake(audio, params, voices.listen(params.id)),
  prepareVoice: async (vocal, { onProgress }) => {
    await voices.prepare(vocal, onProgress);
  },
  hearKey: async (vocal, context) => {
    const { pitch } = await voices.prepare(vocal);
    return runSteps(findSungKey(pitch), context);
  },
  studySinging: async ({ vocal, reference }, context) => {
    const { pitch } = await voices.prepare(vocal);
    return runSteps(studySinging(pitch, reference), context);
  },
  learnVoice: (vocal, context) => hearVoice({ pool, voices }, vocal, context),
  measureSound: (session, context) => measureSound({ pool, voices }, session, context),
  studyBeat: (beat, context) => studyBeatAsset(pool, beat, context),
  startPreview: (params) => preview.start(params),
  updatePreview: (settings) => Promise.resolve(preview.update(settings)),
  exportSong: async (params, context) =>
    exports.toFile(await exportSong({ pool, voices, exports }, params, context)),
  exportFormats,
  measureLoudness: (asset, { signal }) => measureLoudness(pool, asset, signal),
  recoverTake: (id) => recoverTake(audio, id),
  deleteAssets: async (ids) => {
    // First, because a vocal that is being studied is open.
    await voices.remove(ids);
    await Promise.all(ids.map((id) => audio.remove(id)));
  },
  sweepAssets: async (keep) => {
    const options = { keep, olderThanMs: UNUSED_ASSET_MS };
    await Promise.all([sweep(audio, options), sweep(voiceFiles, options)]);
  },
  deleteExports: () => sweep(exports, { olderThanMs: 0 }),
  freeBytes: () => audio.freeBytes(),
});

// Exports are copies, so none should outlive its download. Without storage there are none.
sweep(exports, { olderThanMs: DOWNLOAD_MS }).catch(() => undefined);
void sweepLeftovers([audio, voiceFiles]);
