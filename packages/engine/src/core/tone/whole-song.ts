import { quantile } from "../level/room";
import type { VoiceAnalysis } from "../voice/analysis";

/** Anything quieter than the loudest parts by more than this is silence. */
const SILENCE_DB = 60;
/** A voice always leaves some room between its notes. */
const ALWAYS_SUNG = 0.97;
/** Between the notes of a voice it is quieter by at least this much. */
const QUIET_REST_DB = 12;
/** Nobody's voice is this deep most of the time. A bass is. */
const LOWEST_VOICE_HZ = 75;

/**
 * Whether a recording seems to hold more than a voice: in a song, something goes on between the notes.
 * A beat under the singing that is much quieter than it can go unnoticed.
 */
export function soundsLikeWholeSong({
  pitch,
  level,
}: Pick<VoiceAnalysis, "pitch" | "level">): boolean {
  if (level.length === 0) return false;
  const silence = quantile(level, 0.95) - SILENCE_DB;
  const notes = level.filter((_, hop) => pitch[hop] > 0);
  const rests = level.filter((db, hop) => pitch[hop] === 0 && db > silence);
  if (notes.length === 0) return false;
  if (
    quantile(
      pitch.filter((hz) => hz > 0),
      0.5,
    ) < LOWEST_VOICE_HZ
  )
    return true;
  if (rests.length <= (1 - ALWAYS_SUNG) * (notes.length + rests.length)) return false;
  return quantile(rests, 0.5) > quantile(notes, 0.5) - QUIET_REST_DB;
}
