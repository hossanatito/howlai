import { KEY_LABELS } from "@howlsai/engine";
import { useId } from "react";
import { Select } from "@/components/ui/select";
import { keyUse } from "../projects/project";
import { songKey } from "../projects/song-facts";
import { useStudio } from "./studio-context";

const NEAREST_NOTE = "nearest";

/** The key of the song. Only shown when the sound uses it. */
export function KeyMenu() {
  const use = useStudio((state) => keyUse(state.project));
  const key = useStudio((state) => songKey(state.project).key);
  const isIdle = useStudio((state) => state.phase === "idle");
  const setKey = useStudio((state) => state.setKey);
  const hintId = useId();
  const needsKey = use === "harmony" && key === null;

  if (use === "none") return null;
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      <label className="flex items-center gap-3">
        Key
        <Select
          value={key?.root ?? NEAREST_NOTE}
          aria-describedby={needsKey ? hintId : undefined}
          disabled={!isIdle}
          onChange={({ target: { value } }) => {
            const scale = key?.scale ?? "major";
            setKey(value === NEAREST_NOTE ? NEAREST_NOTE : { root: Number(value), scale });
          }}
        >
          <option value={NEAREST_NOTE}>Nearest note</option>
          {KEY_LABELS.map((name, root) => (
            <option key={name} value={root}>
              {name}
            </option>
          ))}
        </Select>
      </label>
      {key && (
        <label className="flex items-center gap-3">
          Scale
          <Select
            value={key.scale}
            disabled={!isIdle}
            onChange={({ target: { value } }) => {
              setKey({ ...key, scale: value === "minor" ? "minor" : "major" });
            }}
          >
            <option value="major">Major</option>
            <option value="minor">Minor</option>
          </Select>
        </label>
      )}
      {needsKey && (
        <p id={hintId} className="max-w-md basis-full text-muted-foreground">
          Pick a key and the harmonies sing thirds and sixths. Until then they sing a fifth above
          and an octave below.
        </p>
      )}
    </div>
  );
}
