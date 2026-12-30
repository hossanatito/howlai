import { cn } from "cn";
import { useState } from "react";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { ExportDialog } from "./export-dialog";
import { FileButton } from "./file-button";
import { RecordButton } from "./record-button";
import { useStudio } from "./studio-context";
import { TaskProgress } from "./task-progress";

/** Everything that brings audio in or takes it out, or how far that is. */
export function TakeControls() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const isBusy = useStudio(({ phase }) => phase === "importing" || phase === "exporting");

  return (
    <div className={cn(hasVocal && "border-t pt-6")}>
      {isBusy ? <TaskProgress /> : <TakeButtons />}
    </div>
  );
}

function TakeButtons() {
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const hasBeat = useStudio((state) => state.project.beat !== null);
  const isIdle = useStudio((state) => state.phase === "idle");
  const importVocal = useStudio((state) => state.importVocal);
  const importBeat = useStudio((state) => state.importBeat);
  const [question, setQuestion] = useState<Question | null>(null);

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
      <RecordButton label="Record" />
      <FileButton label="Upload vocal" size="lg" disabled={!isIdle} onPick={askThenImportVocal} />
      <FileButton
        label={hasBeat ? "Change beat" : "Add beat"}
        size="lg"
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
