import { X } from "lucide-react";
import { cn } from "cn";
import { Button } from "./ui/button";

interface MessageBarProps {
  readonly tone: "error" | "info";
  readonly text: string;
  readonly onDismiss: () => void;
}

export function MessageBar({ tone, text, onDismiss }: MessageBarProps) {
  const isError = tone === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      className={cn(
        "flex items-center gap-3 rounded-md bg-surface py-1.5 pr-1.5 pl-4",
        isError && "text-warning",
      )}
    >
      <p className="flex-1 py-1.5">{text}</p>
      <Button variant="ghost" size="icon" aria-label="Dismiss" onClick={onDismiss}>
        <X />
      </Button>
    </div>
  );
}
