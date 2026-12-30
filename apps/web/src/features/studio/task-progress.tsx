import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { FORMAT_NAMES } from "./export-formats";
import { useStudio } from "./studio-context";
import type { StudioState } from "./studio-store";

/** Shows how far an import, a match or an export is, with a way out. */
export function TaskProgress() {
  const label = useStudio(taskLabel);
  const progress = useStudio((state) => state.progress);
  const cancelTask = useStudio((state) => state.cancelTask);

  return (
    <div className="flex max-w-xl items-center gap-5">
      <div className="flex-1">
        <p className="mb-2 flex justify-between tabular-nums">
          <span>{label}</span>
          {progress !== null && <span>{Math.round(progress * 100)}%</span>}
        </p>
        <Progress aria-label={label} value={progress === null ? null : progress * 100} />
      </div>
      <Button variant="outline" onClick={cancelTask}>
        Cancel
      </Button>
    </div>
  );
}

function taskLabel({ phase, exportingAs }: StudioState): string {
  if (phase === "matching") return "Listening to that voice";
  if (phase === "exporting" && exportingAs) return `Making your ${FORMAT_NAMES[exportingAs]}`;
  return "Loading your file";
}
