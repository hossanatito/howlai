import { SAMPLE_RATE } from "@howlsai/engine";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { drawTube, prepareCanvas, TUBE_STEP_PX } from "@/lib/tube";
import { useLiveDraw } from "@/lib/use-live-draw";
import { lengthInFrames, vocalStart, type Project } from "../projects/project";
import { formatTime } from "./format";
import { useStudio } from "./studio-context";
import { columnLevels } from "./waveform-levels";

const STEP_FRAMES = 5 * SAMPLE_RATE;

/** The project as a picture. Click, drag or use the arrow keys to move through it. */
export function WaveformStage() {
  const project = useStudio((state) => state.project);
  const phase = useStudio((state) => state.phase);
  const length = lengthInFrames(project);

  return (
    <section aria-label="Waveform" className="relative h-52 bg-surface sm:h-80">
      {length > 0 ? (
        <Tracks project={project} length={length} />
      ) : (
        <div className="flex h-full flex-col justify-center px-5 sm:px-10">
          <p className="font-display text-2xl font-semibold text-balance sm:text-3xl">
            {phase === "loading" ? "Opening your project" : "Your voice goes here"}
          </p>
          {phase !== "loading" && (
            <p className="mt-2 max-w-md text-lg text-muted-foreground">
              Record a take or upload a vocal. Got a beat? Add it first and sing over it.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Tracks({ project, length }: { project: Project; length: number }) {
  const playing = useStudio((state) => state.playing);
  const position = useStudio((state) => state.position);
  const seek = useStudio((state) => state.seek);
  const live = useStudio((state) => state.live);
  const sliderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [draggedTo, setDraggedTo] = useState<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      drawTracks(canvas, project, length);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
    };
  }, [project, length]);

  useLiveDraw(() => {
    const slider = sliderRef.current;
    if (!slider) return;
    const frame = draggedTo ?? live.position();
    slider.style.setProperty("--played", `${(frame / length) * 100}%`);
    const seconds = String(Math.floor(frame / SAMPLE_RATE));
    if (slider.ariaValueNow === seconds) return;
    slider.ariaValueNow = seconds;
    slider.ariaValueText = `${formatTime(frame)} of ${formatTime(length)}`;
  }, playing);

  function frameAt({ clientX, currentTarget }: PointerEvent): number {
    const { left, width } = currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - left) / width)) * length;
  }

  function moveByKey(event: KeyboardEvent) {
    const from = playing ? live.position() : position;
    const target = {
      ArrowLeft: from - STEP_FRAMES,
      ArrowDown: from - STEP_FRAMES,
      ArrowRight: from + STEP_FRAMES,
      ArrowUp: from + STEP_FRAMES,
      Home: 0,
      End: length,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    seek(target);
  }

  return (
    <div
      ref={sliderRef}
      role="slider"
      tabIndex={0}
      aria-label="Playback position"
      aria-valuemin={0}
      aria-valuemax={Math.floor(length / SAMPLE_RATE)}
      className="absolute inset-0 cursor-pointer touch-pan-y -outline-offset-2"
      onKeyDown={moveByKey}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDraggedTo(frameAt(event));
      }}
      onPointerMove={(event) => {
        if (draggedTo !== null) setDraggedTo(frameAt(event));
      }}
      onPointerUp={(event) => {
        if (draggedTo !== null) seek(frameAt(event));
        setDraggedTo(null);
      }}
      onPointerCancel={() => {
        setDraggedTo(null);
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      {/* Dims what is still to come. Its left edge is the playhead. */}
      <div className="absolute inset-y-0 right-0 left-(--played) border-l-2 border-foreground bg-surface/35" />
    </div>
  );
}

function drawTracks(canvas: HTMLCanvasElement, project: Project, length: number): void {
  const surface = prepareCanvas(canvas);
  if (!surface) return;
  const { context, width, height, colors } = surface;
  const { vocal, beat } = project;
  const columns = Math.ceil(width / TUBE_STEP_PX) + 1;
  const vocalHeight = beat ? (vocal ? height * 0.6 : 0) : height;

  if (beat) {
    const lane = { top: vocalHeight, height: height - vocalHeight };
    const levels = columnLevels({ peaks: beat.peaks, start: 0 }, length, columns);
    drawTube(context, levels, lane, { color: colors.beat, glows: false });
  }
  if (vocal) {
    const track = { peaks: vocal.peaks, start: vocalStart(project) };
    const lane = { top: 0, height: vocalHeight };
    drawTube(context, columnLevels(track, length, columns), lane, {
      color: colors.voice,
      glows: true,
    });
  }
}
