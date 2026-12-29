import { useEffect, useRef } from "react";
import { MeterFall } from "@/lib/meter";
import { useStudio } from "./studio-context";

/** How loud the song is right now. Only there to be looked at. */
export function OutputMeter() {
  const live = useStudio((state) => state.live);
  const barRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fall = new MeterFall();
    let frame = 0;

    const draw = () => {
      const { level, top } = fall.at(performance.now());
      if (barRef.current) barRef.current.style.width = `${level * 100}%`;
      if (topRef.current) {
        topRef.current.style.left = `${top * 100}%`;
        topRef.current.style.opacity = top > 0 ? "1" : "0";
      }
      // It rests once everything has fallen.
      frame = top > 0 ? requestAnimationFrame(draw) : 0;
    };
    const stopListening = live.onOutputLevel((peak) => {
      fall.hit(peak, performance.now());
      if (frame === 0) frame = requestAnimationFrame(draw);
    });
    return () => {
      stopListening();
      cancelAnimationFrame(frame);
    };
  }, [live]);

  return (
    <div
      aria-hidden
      data-testid="output-meter"
      className="relative order-last h-2 w-full rounded-full bg-border sm:order-none sm:w-52"
    >
      <div
        ref={barRef}
        className="h-full w-0 rounded-full bg-foreground shadow-[0_0_12px_2px_color-mix(in_srgb,var(--foreground)_45%,transparent)] motion-reduce:shadow-none"
      />
      <div
        ref={topRef}
        className="absolute -inset-y-1 -ml-0.5 w-0.5 bg-foreground opacity-0 motion-reduce:hidden"
      />
    </div>
  );
}
