import { SAMPLE_RATE } from "@howlsai/engine";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useLiveDraw } from "@/lib/use-live-draw";
import { formatTime } from "./format";
import { useStudio } from "./studio-context";

const STEP_FRAMES = 5 * SAMPLE_RATE;

/** The frames of the song between the left and the right edge. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
}

interface PositionSliderProps {
  /** The length of the song in frames. */
  readonly length: number;
  /** What is in view while a frame is heard. It stands still while somebody drags. */
  readonly stretchAt: (frame: number) => Stretch;
  /** Called whenever the position or the size changes. */
  readonly onDraw?: (stretch: Stretch) => void;
  /** The picture. Its style can use `--played`, where the playhead is. */
  readonly children: ReactNode;
}

/** A picture of the song. Click, drag or use the arrow keys to move through it. */
export function PositionSlider({ length, stretchAt, onDraw, children }: PositionSliderProps) {
  const playing = useStudio((state) => state.playing);
  const position = useStudio((state) => state.position);
  const seek = useStudio((state) => state.seek);
  const live = useStudio((state) => state.live);
  const sliderRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ readonly frame: number; readonly over: Stretch } | null>(null);

  const [, setSize] = useState("");

  // Another size needs another drawing.
  useEffect(() => {
    const slider = sliderRef.current;
    if (!slider) return;
    const observer = new ResizeObserver(() => {
      setSize(`${slider.clientWidth} ${slider.clientHeight}`);
    });
    observer.observe(slider);
    return () => {
      observer.disconnect();
    };
  }, []);

  useLiveDraw(() => {
    const slider = sliderRef.current;
    if (!slider) return;
    const frame = drag?.frame ?? live.position();
    const stretch = drag?.over ?? stretchAt(frame);
    const played = (frame - stretch.from) / (stretch.to - stretch.from);
    slider.style.setProperty("--played", `${played * 100}%`);
    onDraw?.(stretch);
    const seconds = String(Math.floor(frame / SAMPLE_RATE));
    if (slider.ariaValueNow === seconds) return;
    slider.ariaValueNow = seconds;
    slider.ariaValueText = `${formatTime(frame)} of ${formatTime(length)}`;
  }, playing);

  function frameAt({ clientX, currentTarget }: PointerEvent, { from, to }: Stretch): number {
    const { left, width } = currentTarget.getBoundingClientRect();
    const place = Math.min(1, Math.max(0, (clientX - left) / width));
    return Math.min(length, from + place * (to - from));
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
      className="absolute inset-0 cursor-pointer touch-pan-y overflow-hidden -outline-offset-2"
      onKeyDown={moveByKey}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const over = stretchAt(live.position());
        setDrag({ frame: frameAt(event, over), over });
      }}
      onPointerMove={(event) => {
        if (drag) setDrag({ ...drag, frame: frameAt(event, drag.over) });
      }}
      onPointerUp={(event) => {
        if (drag) seek(frameAt(event, drag.over));
        setDrag(null);
      }}
      onPointerCancel={() => {
        setDrag(null);
      }}
    >
      {children}
      {/* The playhead. */}
      <div className="absolute inset-y-0 left-[min(var(--played),100%-2px)] w-0.5 bg-foreground" />
    </div>
  );
}
