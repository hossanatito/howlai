import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useStudio } from "./studio-context";

/** Says when the chosen sound cannot be heard yet, or not at all. */
export function VoiceStatus() {
  const voice = useStudio((state) => state.voice);
  const percent = useStudio((state) => Math.round(state.voiceProgress * 100));
  const studyVoice = useStudio((state) => state.studyVoice);
  const [isRetry, setIsRetry] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);

  // Before the page is drawn, as whatever is around the button would take the focus otherwise.
  useLayoutEffect(() => {
    // The button is gone once it has worked. Whoever pressed it goes on from here.
    const hasLostFocus = document.activeElement === document.body;
    if (isRetry && voice === "ready" && hasLostFocus) statusRef.current?.focus();
  }, [isRetry, voice]);

  return (
    <div className="flex flex-wrap items-center gap-x-1 text-muted-foreground">
      {/* Always there, because screen readers only announce changes inside it. */}
      <div role="status" ref={statusRef} tabIndex={-1}>
        {voice === "studying" && (percent > 0 || isRetry) && (
          // Most studies are over before this appears.
          <p className="animate-in tabular-nums delay-300 fill-mode-backwards fade-in">
            Getting to know your voice
            <span aria-hidden> {percent}%</span>
          </p>
        )}
        {voice === "failed" && (
          <p className="text-warning">
            We couldn&rsquo;t study this vocal, so tuning, cleanup and voices are off.
          </p>
        )}
        {voice === "ready" && isRetry && <p>Your voice is ready.</p>}
      </div>
      {(voice === "failed" || (voice === "studying" && isRetry)) && (
        <Button
          variant="ghost"
          size="sm"
          // Not disabled while it works, as it would lose the focus.
          aria-disabled={voice === "studying"}
          className="aria-disabled:opacity-45"
          onClick={() => {
            if (voice === "studying") return;
            setIsRetry(true);
            void studyVoice();
          }}
        >
          Try again
        </Button>
      )}
    </div>
  );
}
