import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PanelTrigger } from "@/components/ui/panel";
import { soundOf } from "../projects/chosen-sound";
import { SoundCards } from "./sound-cards";
import { useStudio } from "./studio-context";
import { VoiceStatus } from "./voice-status";

/** What happens to the voice. Only shown when there is one. */
export function SoundControls() {
  const projectId = useStudio((state) => state.project.id);
  const vocalId = useStudio((state) => state.project.vocal?.id);

  if (!vocalId) return null;
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <h2 className="sr-only">Sound</h2>
      <SoundCards key={projectId} />
      <AdjustButton />
      <VoiceStatus key={vocalId} />
    </section>
  );
}

function AdjustButton() {
  const isIdle = useStudio((state) => state.phase === "idle");
  const { name, pack } = soundOf(useStudio((state) => state.project));

  // There is nothing to adjust about the vocal just as it was sung.
  if (pack === null) return null;
  return (
    <PanelTrigger asChild>
      <Button variant="outline" disabled={!isIdle} className="self-start">
        <SlidersHorizontal />
        Adjust {name}
      </Button>
    </PanelTrigger>
  );
}
