import { useRef, type Ref } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

const AUDIO_FILES = "audio/*,.wav,.mp3,.m4a";

interface FileButtonProps extends Pick<ButtonProps, "size" | "disabled"> {
  readonly ref?: Ref<HTMLButtonElement>;
  readonly label: string;
  readonly onPick: (file: File) => void;
}

/** Asks for a file with audio in it. */
export function FileButton({ label, onPick, ...button }: FileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        {...button}
        variant="outline"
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
