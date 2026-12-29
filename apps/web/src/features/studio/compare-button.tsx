import { cn } from "cn";
import { Ear } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { Button } from "@/components/ui/button";
import { soundOf } from "../projects/project";
import { useStudio } from "./studio-context";

interface CompareButtonProps {
  readonly label?: string;
  readonly className?: string;
}

/**
 * Plays the vocal without its effects for as long as it is held. From a keyboard or a screen reader,
 * where nothing can be held, it switches them off and on.
 */
export function CompareButton({
  label = "Hold to hear the original",
  className,
}: CompareButtonProps) {
  const canCompare = useStudio(
    ({ project }) => project.vocal !== null && soundOf(project).pack !== null,
  );
  const isIdle = useStudio((state) => state.phase === "idle");
  const isOn = useStudio((state) => state.hearsOriginal);
  const playing = useStudio((state) => state.playing);
  const hearOriginal = useStudio((state) => state.hearOriginal);
  const play = useStudio((state) => state.play);
  const pause = useStudio((state) => state.pause);
  const seek = useStudio((state) => state.seek);
  const live = useStudio((state) => state.live);
  const isHeld = useRef(false);
  /** Where the song stood, if holding the button is what plays it. */
  const pausedAt = useRef<number | null>(null);

  function hold() {
    isHeld.current = true;
    pausedAt.current = playing ? null : live.position();
    hearOriginal(true);
    if (!playing) void play();
  }

  function letGo() {
    if (!isHeld.current) return;
    isHeld.current = false;
    if (pausedAt.current !== null) {
      pause();
      seek(pausedAt.current);
    }
    hearOriginal(false);
  }

  const stop = useEffectEvent(() => {
    letGo();
    hearOriginal(false);
  });

  // Nobody can let go of a button that they no longer see.
  useEffect(() => {
    const stopWhenHidden = () => {
      if (document.visibilityState === "hidden") stop();
    };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", stopWhenHidden);
      stop();
    };
  }, []);

  if (!canCompare) return null;
  return (
    <Button
      variant="outline"
      aria-pressed={isOn}
      disabled={!isIdle}
      // A finger that rests on it must not scroll the page, select text or open a menu.
      className={cn(
        "touch-none select-none [-webkit-touch-callout:none] aria-pressed:border-foreground aria-pressed:bg-surface",
        className,
      )}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
      onPointerDown={({ button, currentTarget, pointerId }) => {
        if (button !== 0) return;
        // Otherwise a finger never leaves the button that it first touched.
        if (currentTarget.hasPointerCapture(pointerId)) {
          currentTarget.releasePointerCapture(pointerId);
        }
        hold();
      }}
      onPointerUp={letGo}
      onPointerLeave={letGo}
      onPointerCancel={letGo}
      onKeyDown={(event) => {
        // Holding Enter would switch it on and off all the time.
        if (event.repeat) event.preventDefault();
      }}
      onClick={({ detail }) => {
        const isFromPointer = detail > 0;
        if (!isFromPointer) hearOriginal(!isOn);
      }}
    >
      <Ear />
      {label}
    </Button>
  );
}
