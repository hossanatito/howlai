import { MAX_NUDGE_MS } from "@howlsai/engine";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { LabeledSlider } from "@/components/labeled-slider";
import { Switch } from "@/components/ui/switch";
import { MAX_BEAT_GAIN_DB, MAX_DUCK_DB, MIN_BEAT_GAIN_DB } from "../projects/project";
import { BeatNews } from "./beat-news";
import { useStudio } from "./studio-context";

/** How the vocal and the beat sit together. Only shown when there is a beat. */
export function MixControls() {
  const { vocal, beat, beatGainDb, beatMuted, duckDb, nudgeMs } = useStudio(
    (state) => state.project,
  );
  const isIdle = useStudio((state) => state.phase === "idle");
  const setBeatGain = useStudio((state) => state.setBeatGain);
  const setBeatMuted = useStudio((state) => state.setBeatMuted);
  const setDuck = useStudio((state) => state.setDuck);
  const setNudge = useStudio((state) => state.setNudge);
  const removeBeat = useStudio((state) => state.removeBeat);

  const nameRef = useRef<HTMLHeadingElement>(null);

  if (!beat) return null;
  return (
    <div className="grid gap-8 border-t pt-6 sm:grid-cols-2 sm:gap-12">
      <section aria-label="Beat" className="min-w-0">
        <div className="flex items-center justify-between gap-4">
          <h2 ref={nameRef} tabIndex={-1} className="truncate font-medium outline-none">
            {beat.name}
          </h2>
          <Button variant="ghost" size="sm" disabled={!isIdle} onClick={() => void removeBeat()}>
            Remove beat
          </Button>
        </div>
        <BeatNews onAnswer={() => nameRef.current?.focus()} />
        <LabeledSlider
          label="Beat level"
          value={beatGainDb}
          valueText={`${signed(beatGainDb)} dB`}
          min={MIN_BEAT_GAIN_DB}
          max={MAX_BEAT_GAIN_DB}
          step={0.5}
          isFilled
          onValueChange={setBeatGain}
        />
        {vocal && (
          <LabeledSlider
            label="Duck beat"
            value={duckDb}
            valueText={duckDb === 0 ? "Off" : `${duckDb} dB`}
            min={0}
            max={MAX_DUCK_DB}
            step={0.5}
            isFilled
            onValueChange={setDuck}
          />
        )}
        <label className="mt-4 flex items-center gap-3">
          <Switch checked={beatMuted} onCheckedChange={setBeatMuted} />
          Mute beat
        </label>
      </section>
      {vocal && (
        <section aria-label="Timing" className="min-w-0">
          <h2 className="flex h-8 items-center font-medium">Timing</h2>
          <LabeledSlider
            label="Nudge vocal"
            value={nudgeMs}
            valueText={`${signed(nudgeMs)} ms`}
            min={-MAX_NUDGE_MS}
            max={MAX_NUDGE_MS}
            step={1}
            onValueChange={setNudge}
          />
          <p className="mt-4 text-muted-foreground">{nudgeHint(nudgeMs)}</p>
        </section>
      )}
    </div>
  );
}

function nudgeHint(nudgeMs: number): string {
  if (nudgeMs === 0) return "Move left if you sound late, right if you sound early.";
  return nudgeMs < 0 ? "The vocal comes in earlier." : "The vocal comes in later.";
}

/** Writes a number with its sign, using a real minus. */
function signed(value: number): string {
  if (value === 0) return "0";
  return `${value < 0 ? "−" : "+"}${Math.abs(value)}`;
}
