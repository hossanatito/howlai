import { useEffect, useEffectEvent } from "react";

/** Calls `draw` after every render, and on every frame while `isLive`. */
export function useLiveDraw(draw: () => void, isLive: boolean): void {
  const onDraw = useEffectEvent(draw);

  useEffect(() => {
    onDraw();
  });

  useEffect(() => {
    if (!isLive) return;
    let frame = requestAnimationFrame(function next() {
      onDraw();
      frame = requestAnimationFrame(next);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [isLive]);
}
