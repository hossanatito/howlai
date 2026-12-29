import type { ExportFormat, ExportMode } from "@howlsai/engine/web";
import { Download } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FORMAT_NAMES, usualFormat } from "./export-formats";
import { useStudio } from "./studio-context";

const FORMAT_HINTS: Readonly<Record<ExportFormat, string>> = {
  mp3: "Plays anywhere",
  m4a: "Smaller file",
  wav: "Full quality",
};

const MODES: readonly Choice<ExportMode>[] = [
  { value: "mix", name: "Vocal + beat", hint: "The finished song" },
  { value: "vocal", name: "Vocal only", hint: "For other music software" },
];

/** Asks what to export, and starts on it. */
export function ExportDialog() {
  const isIdle = useStudio((state) => state.phase === "idle");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="lg" disabled={!isIdle}>
          <Download />
          Export
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Export</DialogTitle>
        <ExportChoices />
      </DialogContent>
    </Dialog>
  );
}

function ExportChoices() {
  const hasBeat = useStudio((state) => state.project.beat !== null);
  const available = useStudio((state) => state.exportFormats);
  const lastFormats = useStudio((state) => state.lastFormats);
  const exportSong = useStudio((state) => state.exportSong);
  const [mode, setMode] = useState<ExportMode>("mix");
  const [picked, setPicked] = useState<ExportFormat | null>(null);
  const format = picked ?? usualFormat(mode, lastFormats, available);

  return (
    <>
      {hasBeat && (
        <Choices
          label="What goes in the file"
          choices={MODES}
          value={mode}
          onChange={(next) => {
            setMode(next);
            setPicked(null);
          }}
        />
      )}
      <Choices
        label="Format"
        choices={available.map((value) => ({
          value,
          name: FORMAT_NAMES[value],
          hint: FORMAT_HINTS[value],
        }))}
        value={format}
        onChange={setPicked}
      />
      <DialogClose asChild>
        <Button size="lg" onClick={() => void exportSong(mode, format)}>
          <Download />
          Export {FORMAT_NAMES[format]}
        </Button>
      </DialogClose>
    </>
  );
}

interface Choice<Value extends string> {
  readonly value: Value;
  readonly name: string;
  readonly hint: string;
}

interface ChoicesProps<Value extends string> {
  readonly label: string;
  readonly choices: readonly Choice<Value>[];
  readonly value: Value;
  readonly onChange: (value: Value) => void;
}

function Choices<Value extends string>({ label, choices, value, onChange }: ChoicesProps<Value>) {
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2">
        {label}
      </p>
      <RadioGroup.Root
        aria-labelledby={id}
        value={value}
        onValueChange={(next) => {
          onChange(next as Value);
        }}
        className="flex gap-3"
      >
        {choices.map((choice) => (
          <RadioGroup.Item
            key={choice.value}
            value={choice.value}
            aria-labelledby={`${id}-${choice.value}`}
            aria-describedby={`${id}-${choice.value}-hint`}
            className="flex flex-1 flex-col rounded-md border p-3 text-left transition-colors hover:bg-surface data-[state=checked]:border-foreground data-[state=checked]:bg-surface sm:p-4"
          >
            <span id={`${id}-${choice.value}`} className="font-medium">
              {choice.name}
            </span>
            <span id={`${id}-${choice.value}-hint`} className="text-sm text-muted-foreground">
              {choice.hint}
            </span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  );
}
