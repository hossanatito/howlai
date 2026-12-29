import { KEY_LABELS, type SongKey } from "@howlsai/engine";
import { Select } from "@/components/ui/select";
import { heardKey } from "../projects/song-facts";
import { useStudio } from "./studio-context";

const NEAREST_NOTE = "nearest";

interface KeyPickerProps {
  /** The key in use, or null for the nearest note. */
  readonly value: SongKey | null;
  /** The id of what explains it. */
  readonly describedBy?: string;
}

/** Picks the key of the song. */
export function KeyPicker({ value, describedBy }: KeyPickerProps) {
  // Where the key is not used, the scale that goes with it can still be known.
  const heardScale = useStudio((state) => heardKey(state.project).key?.scale);
  const isIdle = useStudio((state) => state.phase === "idle");
  const setKey = useStudio((state) => state.setKey);
  const scale = value?.scale ?? heardScale ?? "major";

  return (
    <>
      <label className="flex items-center gap-3">
        Key
        <Select
          value={value?.root ?? NEAREST_NOTE}
          aria-describedby={describedBy}
          disabled={!isIdle}
          onChange={({ target }) => {
            const isNearest = target.value === NEAREST_NOTE;
            setKey(isNearest ? NEAREST_NOTE : { root: Number(target.value), scale });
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
      {value && (
        <label className="flex items-center gap-3">
          Scale
          <Select
            value={value.scale}
            disabled={!isIdle}
            onChange={({ target }) => {
              setKey({ ...value, scale: target.value === "minor" ? "minor" : "major" });
            }}
          >
            <option value="major">Major</option>
            <option value="minor">Minor</option>
          </Select>
        </label>
      )}
    </>
  );
}
