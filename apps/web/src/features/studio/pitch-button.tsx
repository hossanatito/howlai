import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useStudio } from "./studio-context";

/** Shows the notes that were sung. It makes way for them, and comes back after them. */
export function PitchButton() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const isOpen = useStudio((state) => state.isPitchOpen);
  const isIdle = useStudio((state) => state.phase === "idle");
  const openPitch = useStudio((state) => state.openPitch);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Before the page is drawn, as whatever is around the button would take the focus otherwise.
  useLayoutEffect(() => {
    // Whoever closed the view goes on from here.
    const hasLostFocus = document.activeElement === document.body;
    if (wasOpen.current && !isOpen && hasLostFocus) buttonRef.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen]);

  if (!hasVocal || isOpen) return null;
  return (
    <Button
      ref={buttonRef}
      variant="outline"
      className="max-sm:w-full"
      disabled={!isIdle}
      onClick={openPitch}
    >
      See your pitch
    </Button>
  );
}
