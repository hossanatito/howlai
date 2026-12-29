import { Mic } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useStudio } from "./studio-context";

/** Records a take, after a question if a vocal is there to lose or a beat to be heard. */
export function RecordButton({ label }: { readonly label: string }) {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const hasBeat = useStudio((state) => state.project.beat !== null);
  const isIdle = useStudio((state) => state.phase === "idle");
  const record = useStudio((state) => state.record);
  const [question, setQuestion] = useState<Question | null>(null);

  function askThenRecord() {
    const headphones = "Put your headphones on, or the microphone picks up the beat.";
    const replacing = "Your current vocal is deleted once the new take is saved.";
    if (!hasVocal && !hasBeat) {
      void record();
      return;
    }
    setQuestion({
      title: hasVocal ? "Record over your vocal?" : "Headphones on?",
      body: [hasVocal && replacing, hasBeat && headphones].filter(Boolean).join(" "),
      confirm: "Start recording",
      onConfirm: () => void record(),
    });
  }

  return (
    <>
      <Button variant="voice" size="lg" disabled={!isIdle} onClick={askThenRecord}>
        <Mic />
        {label}
      </Button>
      <ConfirmDialog
        question={question}
        onClose={() => {
          setQuestion(null);
        }}
      />
    </>
  );
}
