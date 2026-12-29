import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { fromTempoText, MAX_TEMPO, MIN_TEMPO, toTempoText } from "@/lib/tempo-text";
import { songTempo, usesTempo } from "../projects/song-facts";
import { useStudio } from "./studio-context";

/** The tempo of the beat. Only shown when the sound follows it. */
export function TempoField() {
  const isUsed = useStudio((state) => usesTempo(state.project));
  const tempo = useStudio((state) => songTempo(state.project));
  const isHeard = useStudio((state) => state.project.beat?.study !== undefined);
  const isListening = useStudio((state) => state.isListening);
  const isIdle = useStudio((state) => state.phase === "idle");
  const setTempo = useStudio((state) => state.setTempo);
  /** What is being typed, until it is taken over. */
  const [draft, setDraft] = useState<string | null>(null);
  const hintId = useId();
  const isUnsure = tempo === null && !isListening && (isHeard || isIdle);

  const takeOver = () => {
    const typed = draft === null ? null : fromTempoText(draft);
    // Typing what is there already must not cut off the decimals that are not shown.
    if (typed !== null && draft !== toTempoText(tempo)) setTempo(typed);
    setDraft(null);
  };
  const isInRange = (changed: number) => changed >= MIN_TEMPO && changed <= MAX_TEMPO;
  const changeBy = (label: string, text: string, factor: number) => (
    <Button
      variant="outline"
      size="icon"
      aria-label={label}
      disabled={!isIdle || tempo === null || !isInRange(tempo * factor)}
      onClick={() => {
        if (tempo !== null) setTempo(tempo * factor);
      }}
    >
      {text}
    </Button>
  );

  if (!isUsed) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
      <label className="flex items-center gap-3">
        Tempo
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-describedby={hintId}
          disabled={!isIdle}
          value={draft ?? toTempoText(tempo)}
          className="h-11 w-20 rounded-full border bg-background text-center font-medium tabular-nums transition-colors hover:bg-surface disabled:opacity-45"
          onChange={({ target }) => {
            setDraft(target.value);
          }}
          onBlur={takeOver}
          onKeyDown={({ key }) => {
            if (key === "Enter") takeOver();
            if (key === "Escape") setDraft(null);
          }}
        />
      </label>
      {changeBy("Half tempo", "½", 1 / 2)}
      {changeBy("Double tempo", "×2", 2)}
      <p id={hintId} className="max-w-md text-muted-foreground empty:hidden">
        {isUnsure && "Not sure about the tempo. Type it if you know it."}
      </p>
    </div>
  );
}
