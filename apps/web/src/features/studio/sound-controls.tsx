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
      <VoiceStatus key={vocalId} />
    </section>
  );
}
