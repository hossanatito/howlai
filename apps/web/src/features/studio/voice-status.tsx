import { Button } from "@/components/ui/button";
import { useStudio } from "./studio-context";

/** Says when the chosen sound cannot be heard yet, or not at all. */
export function VoiceStatus() {
  const voice = useStudio((state) => state.voice);
  const percent = useStudio((state) => Math.round(state.voiceProgress * 100));
  const studyVoice = useStudio((state) => state.studyVoice);

  // The outer element is always there, because screen readers only announce changes inside it.
  return (
    <div role="status" className="text-muted-foreground">
      {voice === "studying" && percent > 0 && (
        // Most studies are over before this appears.
        <p className="animate-in tabular-nums delay-300 fill-mode-backwards fade-in">
          Getting to know your voice
          <span aria-hidden> {percent}%</span>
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
