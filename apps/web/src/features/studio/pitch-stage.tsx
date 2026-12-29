import type { Singing } from "@howlsai/engine";
import { useRef } from "react";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { lengthInFrames, vocalStart } from "../projects/project";
import { pitchReference } from "../projects/song-facts";
import { drawPitch, viewAround } from "./pitch-picture";
import { PositionSlider } from "./position-slider";
import { useStudio } from "./studio-context";

const NOTHING_YET: Singing = { line: new Float32Array(), notes: [], hasHeldNotes: false };

/** Ten seconds of the vocal: the notes that were meant, and the voice as it was. */
export function PitchStage() {
  const project = useStudio((state) => state.project);
  const singing = useStudio((state) => state.singing) ?? NOTHING_YET;
  const isPaged = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const length = lengthInFrames(project);
  const { key } = pitchReference(project);

  return (
    <section aria-label="Your pitch over time" className="relative h-52 bg-surface sm:h-80">
      <PositionSlider
        length={length}
        stretchAt={(frame) => viewAround(frame, length, isPaged)}
        onDraw={(stretch) => {
          const canvas = canvasRef.current;
          if (canvas) drawPitch(canvas, { singing, key, vocalStart: vocalStart(project), stretch });
        }}
      >
        <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      </PositionSlider>
    </section>
  );
}
