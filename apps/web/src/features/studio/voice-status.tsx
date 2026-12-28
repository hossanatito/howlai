import { Button } from "@/components/ui/button";
import { useStudio } from "./studio-context";

/** Says when the chosen sound cannot be heard yet, or not at all. */
export function VoiceStatus() {
  const voice = useStudio((state) => state.voice);
  const progress = useStudio((state) => state.voiceProgress);
  const studyVoice = useStudio((state) => state.studyVoice);

  // The outer element is always there, because screen readers only announce changes inside it.
  return (
    <div role="status" className="text-muted-foreground">
      {voice === "studying" && progress > 0 && (
        // Most studies are over before this appears.
        <p className="animate-in tabular-nums delay-300 fill-mode-backwards fade-in">
          Getting to know your voice
          <span aria-hidden> {Math.round(progress * 100)}%</span>
        </p>
      )}
      {voice === "failed" && (
        <p className="text-warning">
          We couldn&rsquo;t study this vocal, so only Original works.
          <Button variant="ghost" size="sm" className="ml-1" onClick={() => void studyVoice()}>
            Try again
          </Button>
        </p>
      )}
    </div>
  );
}
