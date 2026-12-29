import { cn } from "cn";
import { Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ExportDialog } from "./export-dialog";
import { useStudio } from "./studio-context";
import { TaskProgress } from "./task-progress";

const AUDIO_FILES = "audio/*,.wav,.mp3,.m4a";

/** Everything that brings audio in or takes it out, or how far that is. */
export function TakeControls() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const isBusy = useStudio(({ phase }) => phase === "importing" || phase === "exporting");
  const areaRef = useRef<HTMLDivElement>(null);
  const wasBusy = useRef(isBusy);

  // The button that was pressed makes way for the progress, and would take the focus with it.
  useEffect(() => {
    const isFocusLost = isBusy !== wasBusy.current && document.activeElement === document.body;
    if (isFocusLost) areaRef.current?.focus({ preventScroll: true });
    wasBusy.current = isBusy;
  }, [isBusy]);

  return (
    <div ref={areaRef} tabIndex={-1} className={cn("outline-none", hasVocal && "border-t pt-6")}>
      {isBusy ? <TaskProgress /> : <TakeButtons />}
    </div>
  );
}

function TakeButtons() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const hasBeat = useStudio((state) => state.project.beat !== null);
  const isIdle = useStudio((state) => state.phase === "idle");
  const record = useStudio((state) => state.record);
  const importVocal = useStudio((state) => state.importVocal);
  const importBeat = useStudio((state) => state.importBeat);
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

  return (
    <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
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
      {hasVocal && <ExportDialog />}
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
