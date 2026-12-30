import { isMatched, missingTone, vocalTone } from "../projects/song-tone";
import type { StudioState } from "./studio-store";

/** What there is to say about a match. */
export interface MatchNews {
  readonly text: string;
  readonly isProblem: boolean;
}

type Matching = Pick<StudioState, "project" | "voice" | "isToneComing" | "matchProblem">;

export function matchNews({
  project,
  voice,
  isToneComing,
  matchProblem,
}: Matching): MatchNews | null {
  if (matchProblem) return { text: matchProblem, isProblem: true };
  if (isToneComing) return { text: "Matching your voice…", isProblem: false };
  // The page says elsewhere that a voice could not be studied.
  if (voice !== "ready" || !isMatched(project) || vocalTone(project)) return null;
  const text = missingTone(project)
    ? "We couldn't match your voice this time. Reload the page to try again."
    : "There isn't enough singing in your take to match.";
  return { text, isProblem: true };
}
