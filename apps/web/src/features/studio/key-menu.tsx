import { KEY_NAMES } from "@howlsai/engine";
import { Select } from "@/components/ui/select";
import { usesKey } from "../projects/project";
import { useStudio } from "./studio-context";

const NEAREST_NOTE = "nearest";

/** The key to tune to. Only shown when the sound tunes. */
export function KeyMenu() {
  const isUsed = useStudio((state) => usesKey(state.project));
  const key = useStudio((state) => state.project.key);
  const isIdle = useStudio((state) => state.phase === "idle");
  const setKey = useStudio((state) => state.setKey);

  if (!isUsed) return null;
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      <label className="flex items-center gap-3">
        Key
        <Select
          value={key?.root ?? NEAREST_NOTE}
          disabled={!isIdle}
          onChange={({ target: { value } }) => {
            const scale = key?.scale ?? "major";
            setKey(value === NEAREST_NOTE ? null : { root: Number(value), scale });
          }}
        >
          <option value={NEAREST_NOTE}>Nearest note</option>
          {KEY_NAMES.map((name, root) => (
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
    </div>
  );
}
