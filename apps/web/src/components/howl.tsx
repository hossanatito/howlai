import type { Modules } from "@howlsai/engine";
import { cn } from "cn";
import { soundShape } from "@/lib/sound-shape";

const BOX = { width: 160, height: 56 };

interface HowlProps {
  readonly modules: Modules;
  /** Whether this is what the voice sounds like now. */
  readonly isOn: boolean;
  readonly className?: string;
}

/** A picture of what these effects do to a voice. */
export function Howl({ modules, isOn, className }: HowlProps) {
  return (
    <svg
      viewBox={`0 0 ${BOX.width} ${BOX.height}`}
      preserveAspectRatio="none"
      aria-hidden
      className={cn("overflow-visible", isOn && "neon", className)}
    >
      {soundShape(modules, BOX).map((path, voice) => (
        <path
          key={voice}
          d={path}
          vectorEffect="non-scaling-stroke"
          className={
            isOn
              ? "fill-voice/20 stroke-voice stroke-2"
              : "fill-muted-foreground/10 stroke-muted-foreground stroke-[1.5]"
          }
        />
      ))}
    </svg>
  );
}
