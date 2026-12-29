import { KEY_LABELS, type SongKey } from "@howlsai/engine";
import { Button } from "@/components/ui/button";
import { keyUse } from "../projects/project";
import { isUnsureOfKey, songTuning } from "../projects/song-facts";
import { useStudio } from "./studio-context";

interface BeatNewsProps {
  /** The buttons are gone once one is pressed, so the focus has to go somewhere. */
  readonly onAnswer: () => void;
}

/** What the studio found out about the beat, and what it would like to know. */
export function BeatNews({ onAnswer }: BeatNewsProps) {
  const isListening = useStudio((state) => state.isListening);
  const usesKey = useStudio(({ project }) => project.vocal !== null && keyUse(project) !== "none");
  const isUnsure = useStudio((state) => isUnsureOfKey(state.project));
  const tuningCents = useStudio((state) => songTuning(state.project).tuningCents);
  const offeredKey = useStudio((state) => state.project.offeredKey);
  const pickedKey = useStudio((state) => state.project.pickedKey);
  const isIdle = useStudio((state) => state.phase === "idle");
  const setKey = useStudio((state) => state.setKey);

  const answer = (label: string, key: SongKey | "nearest") => (
    <Button
      variant="outline"
      size="sm"
      disabled={!isIdle}
      onClick={() => {
        setKey(key);
        onAnswer();
      }}
    >
      {label}
    </Button>
  );

  return (
    <div className="mt-1 text-muted-foreground">
      {/* Always there, because screen readers only announce changes inside it. */}
      <div role="status">
        {isListening && <p>Listening to your beat</p>}
        {isUnsure && !usesKey && (
          <p>Not sure about the key. With a sound that tunes you can pick it.</p>
        )}
        {usesKey && tuningCents !== 0 && (
          <p>
            Your beat is a little {tuningCents > 0 ? "higher" : "lower"} than concert pitch, so
            tuning follows it.
          </p>
        )}
        {offeredKey && <p>Your new beat sounds like {keyName(offeredKey)}.</p>}
      </div>
      {offeredKey && pickedKey && (
        <div className="mt-3 mb-6 flex flex-wrap gap-3">
          {answer("Use it", offeredKey)}
          {answer(`Keep ${keyName(pickedKey)}`, pickedKey)}
        </div>
      )}
    </div>
  );
}

function keyName(key: SongKey | "nearest"): string {
  return key === "nearest" ? "nearest note" : `${KEY_LABELS[key.root]} ${key.scale}`;
}
