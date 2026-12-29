import { useId } from "react";
import { keyUse } from "../projects/project";
import { isUnsureOfKey, songKey } from "../projects/song-facts";
import { KeyPicker } from "./key-picker";
import { useStudio } from "./studio-context";

/** Who said which key it is. Whoever picked one knows that. */
const SOURCES = { beat: "from your beat", singing: "from your singing", picked: null };

/** The key of the song. Only shown when the sound uses it. */
export function KeyMenu() {
  const use = useStudio((state) => keyUse(state.project));
  const key = useStudio((state) => songKey(state.project).key);
  const from = useStudio((state) => songKey(state.project).from);
  const isUnsure = useStudio((state) => isUnsureOfKey(state.project));
  const hintId = useId();
  const needsKey = use === "harmony" && key === null;
  const source = from && SOURCES[from];

  if (use === "none") return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <KeyPicker value={key} describedBy={hintId} />
      <div id={hintId} className="max-w-md text-muted-foreground empty:hidden">
        {source && <p>{source}</p>}
        {isUnsure && <p>Not sure about the key. Pick it if you know it.</p>}
        {needsKey && (
          <p>
            Pick a key and the harmonies sing thirds and sixths. Until then they sing a fifth above
            and an octave below.
          </p>
        )}
      </div>
    </div>
  );
}
