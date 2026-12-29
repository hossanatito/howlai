import { useEffect, useRef } from "react";
import { drawTube, prepareCanvas, TUBE_STEP_PX } from "@/lib/tube";
import { lengthInFrames, vocalStart, type Project } from "../projects/project";
import { PositionSlider } from "./position-slider";
import { useStudio } from "./studio-context";
import { columnLevels } from "./waveform-levels";

/** The sound of the whole song. */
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
  const canvasRef = useRef<HTMLCanvasElement>(null);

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

  return (
    <PositionSlider length={length} stretchAt={() => ({ from: 0, to: length })}>
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      {/* Dims what is still to come. */}
      <div className="absolute inset-y-0 right-0 left-(--played) bg-surface/35" />
    </PositionSlider>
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
