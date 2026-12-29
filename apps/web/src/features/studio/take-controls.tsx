import { cn } from "cn";
import { Mic } from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ExportButton } from "./export-button";
import { useStudio } from "./studio-context";
import { TaskProgress } from "./task-progress";

const AUDIO_FILES = "audio/*,.wav,.mp3,.m4a";

/** Everything that brings audio in or takes it out. */
export function TakeControls() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const hasBeat = useStudio((state) => state.project.beat !== null);
  const phase = useStudio((state) => state.phase);
  const record = useStudio((state) => state.record);
  const importVocal = useStudio((state) => state.importVocal);
  const importBeat = useStudio((state) => state.importBeat);
  const [question, setQuestion] = useState<Question | null>(null);
  const isIdle = phase === "idle";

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

  function askThenImportVocal(file: File) {
    if (!hasVocal) {
      void importVocal(file);
      return;
    }
    setQuestion({
      title: "Replace your vocal?",
      body: `"${file.name}" takes its place, and your current vocal is deleted.`,
      confirm: "Replace vocal",
      onConfirm: () => void importVocal(file),
    });
  }

  if (phase === "importing" || phase === "exporting") return <TaskProgress />;
  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:flex sm:flex-wrap", hasVocal && "border-t pt-6")}>
      <Button variant="voice" size="lg" disabled={!isIdle} onClick={askThenRecord}>
        <Mic />
        Record
      </Button>
      <FileButton label="Upload vocal" disabled={!isIdle} onPick={askThenImportVocal} />
      <FileButton
        label={hasBeat ? "Change beat" : "Add beat"}
        disabled={!isIdle}
        onPick={(file) => void importBeat(file)}
      />
      {hasVocal && <ExportButton />}
      <ConfirmDialog
        question={question}
        onClose={() => {
          setQuestion(null);
        }}
      />
    </div>
  );
}

interface FileButtonProps {
  readonly label: string;
  readonly disabled: boolean;
  readonly onPick: (file: File) => void;
}

function FileButton({ label, disabled, onPick }: FileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        variant="outline"
        size="lg"
        disabled={disabled}
        onClick={() => {
          inputRef.current?.click();
        }}
      >
        {label}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={AUDIO_FILES}
        aria-label={`${label} file`}
        className="hidden"
        onChange={({ target }) => {
          const file = target.files?.[0];
          // Cleared so that picking the same file again is noticed.
          target.value = "";
          if (file) onPick(file);
        }}
      />
    </>
  );
}
