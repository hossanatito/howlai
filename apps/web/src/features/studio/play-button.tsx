import { Pause, Play } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useStudio } from "./studio-context";

export function PlayButton({ size }: Pick<ButtonProps, "size">) {
  const isIdle = useStudio((state) => state.phase === "idle");
  const playing = useStudio((state) => state.playing);
  const play = useStudio((state) => state.play);
  const pause = useStudio((state) => state.pause);

  return (
    <Button
      variant="outline"
      size={size}
      aria-label={playing ? "Pause" : "Play"}
      disabled={!isIdle}
      onClick={() => {
        if (playing) pause();
        else void play();
      }}
    >
      {playing ? <Pause /> : <Play />}
    </Button>
  );
}
