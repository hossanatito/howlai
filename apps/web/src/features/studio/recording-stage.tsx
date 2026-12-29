import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "@howlsai/engine";
import { Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { drawTube, prepareCanvas, TUBE_STEP_PX } from "@/lib/tube";
import { useLiveDraw } from "@/lib/use-live-draw";
import { formatTime } from "./format";
import { useStudio } from "./studio-context";

/** Above this, the microphone is about to distort. */
const TOO_LOUD = 0.97;
const WARNING_MS = 2_000;

/** What the singer sees from pressing Record until the take ends. */
export function RecordingStage() {
  const phase = useStudio((state) => state.phase);
  const countdown = useStudio((state) => state.countdown);
  const stopRecording = useStudio((state) => state.stopRecording);
  const stageRef = useRef<HTMLElement>(null);

  // It takes the place of the button that was pressed, so the keyboard goes on from here.
  useLayoutEffect(() => {
    stageRef.current?.focus();
  }, []);

  return (
    <section
      ref={stageRef}
      tabIndex={-1}
      aria-label="Recording"
      className="flex flex-1 flex-col outline-none"
    >
      <InputLevel />
      <div className="flex flex-1 flex-col items-center gap-8 px-5 py-8">
        <div className="font-display text-7xl font-bold tabular-nums sm:text-8xl">
          {phase === "recording" ? (
            <ElapsedTime />
          ) : countdown ? (
            <span role="status">{countdown}</span>
          ) : (
            <p role="status" className="text-center text-2xl text-balance sm:text-3xl">
              Allow the microphone to start
            </p>
          )}
        </div>
        {phase === "recording" ? (
          <Button variant="voice" size="lg" onClick={stopRecording}>
            <Square fill="currentColor" />
            Stop
          </Button>
        ) : (
          <Button variant="outline" size="lg" onClick={stopRecording}>
            Cancel
          </Button>
        )}
      </div>
    </section>
  );
}

function ElapsedTime() {
  const live = useStudio((state) => state.live);
  const ref = useRef<HTMLSpanElement>(null);
  useLiveDraw(() => {
    if (ref.current) ref.current.textContent = formatTime(live.recordedSeconds() * SAMPLE_RATE);
  }, true);
  return (
    <>
      <span ref={ref} aria-label="Recorded time" role="timer" />
      <span className="ml-4 text-xl font-medium text-muted-foreground sm:text-2xl">
        / {formatTime(MAX_TAKE_FRAMES)}
      </span>
    </>
  );
}

/** The microphone's level over the last few seconds, newest on the right. */
function InputLevel() {
  const live = useStudio((state) => state.live);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isTooLoud, setIsTooLoud] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const history: number[] = [];
    let warningTimer: ReturnType<typeof setTimeout> | undefined;

    const draw = () => {
      const surface = prepareCanvas(canvas);
      if (!surface) return;
      const { context, width, height, colors } = surface;
      const columns = Math.ceil(width / TUBE_STEP_PX) + 1;
      history.splice(0, history.length - columns);
      const levels = new Float32Array(columns);
      levels.set(history, columns - history.length);
      drawTube(context, levels, { top: 0, height }, { color: colors.voice, glows: true });
    };
    draw();

    const unsubscribe = live.onInputLevel((peak) => {
      history.push(peak);
      draw();
      if (peak < TOO_LOUD) return;
      setIsTooLoud(true);
      clearTimeout(warningTimer);
      warningTimer = setTimeout(() => {
        setIsTooLoud(false);
      }, WARNING_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(warningTimer);
    };
  }, [live]);

  return (
    <div className="relative h-52 bg-surface sm:h-80">
      <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />
      <p
        role="status"
        className="absolute inset-x-5 bottom-3 text-center font-medium text-warning sm:bottom-6"
      >
        {isTooLoud && "Too loud. Move back from the microphone."}
      </p>
    </div>
  );
}
