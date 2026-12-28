import { useId } from "react";
import { KeyMenu } from "./key-menu";
import { PresetPicker } from "./preset-picker";
import { useStudio } from "./studio-context";
import { VoiceStatus } from "./voice-status";

/** What happens to the voice. Only shown when there is one. */
export function SoundControls() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const labelId = useId();

  if (!hasVocal) return null;
  return (
    <div className="flex flex-col gap-4 border-t pt-6">
      <div className="flex flex-wrap items-center gap-x-4">
        <h2 id={labelId} className="flex h-8 items-center font-medium">
          Sound
        </h2>
        <VoiceStatus />
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-4">
        <PresetPicker labelId={labelId} />
        <KeyMenu />
      </div>
    </div>
  );
}
