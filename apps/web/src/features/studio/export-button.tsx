import type { ExportMode } from "@howlsai/engine/web";
import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useStudio } from "./studio-context";

/** Exports right away, or asks what to include if there is a beat. */
export function ExportButton() {
  const hasBeat = useStudio((state) => state.project.beat !== null);
  const isIdle = useStudio((state) => state.phase === "idle");
  const exportWav = useStudio((state) => state.exportWav);
  const [isAsking, setIsAsking] = useState(false);

  const button = (
    <Button
      variant="outline"
      size="lg"
      disabled={!isIdle}
      onClick={hasBeat ? undefined : () => void exportWav("mix")}
    >
      <Download />
      Export WAV
    </Button>
  );
  if (!hasBeat) return button;

  function choose(mode: ExportMode) {
    setIsAsking(false);
    void exportWav(mode);
  }

  return (
    <Dialog open={isAsking} onOpenChange={setIsAsking}>
      <DialogTrigger asChild>{button}</DialogTrigger>
      <DialogContent>
        <div>
          <DialogTitle>What goes in the file?</DialogTitle>
          <DialogDescription>
            The vocal on its own still starts where the beat does, so it drops into other music
            software in time.
          </DialogDescription>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button
            size="lg"
            onClick={() => {
              choose("mix");
            }}
          >
            Vocal + beat
          </Button>
          <Button
            size="lg"
            variant="outline"
            onClick={() => {
              choose("vocal");
            }}
          >
            Vocal only
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
