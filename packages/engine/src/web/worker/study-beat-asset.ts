import { studyBeat, type BeatStudy } from "../../core/beat/study-beat";
import type { AssetRef } from "../protocol";
import type { CallContext } from "../rpc";
import type { AssetPool } from "./asset-pool";
import { runSteps } from "./run-steps";

/** Listens to a stored beat. */
export async function studyBeatAsset(
  pool: AssetPool,
  beat: AssetRef,
  context: CallContext,
): Promise<BeatStudy> {
  const audio = await pool.open(beat);
  try {
    return await runSteps(studyBeat(audio.source), context);
  } finally {
    audio.release();
  }
}
