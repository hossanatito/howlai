import { Pause, Play, SkipBack } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { useLiveDraw } from "@/lib/use-live-draw";
import { lengthInFrames } from "../projects/project";
import { CompareButton } from "./compare-button";
import { formatTime } from "./format";
import { OutputMeter } from "./output-meter";
import { useStudio } from "./studio-context";

export function Transport() {
  const length = useStudio((state) => lengthInFrames(state.project));
  const isIdle = useStudio((state) => state.phase === "idle");
  const playing = useStudio((state) => state.playing);
  const play = useStudio((state) => state.play);
  const pause = useStudio((state) => state.pause);
  const seek = useStudio((state) => state.seek);
  const live = useStudio((state) => state.live);
  const timeRef = useRef<HTMLSpanElement>(null);

  useLiveDraw(() => {
    if (timeRef.current) timeRef.current.textContent = formatTime(live.position());
  }, playing);

  if (length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-5">
      <div className="-ml-3 flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Back to start"
          disabled={!isIdle}
          onClick={() => {
            seek(0);
          }}
        >
          <SkipBack />
        </Button>
        <Button
          variant="outline"
          size="icon-lg"
          aria-label={playing ? "Pause" : "Play"}
          disabled={!isIdle}
          onClick={() => {
            if (playing) pause();
            else void play();
          }}
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <p className="ml-3 font-display text-3xl font-semibold tabular-nums">
          <span ref={timeRef} />
          <span className="text-xl text-muted-foreground"> / {formatTime(length)}</span>
        </p>
      </div>
      <OutputMeter />
      <CompareButton className="max-sm:w-full" />
    </div>
  );
}
