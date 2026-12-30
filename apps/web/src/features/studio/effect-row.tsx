import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { useScrollIntoView } from "@/lib/use-scroll-into-view";
import { cn } from "cn";

interface EffectRowProps {
  /** Goes to the button that unfolds the controls. */
  readonly id: string;
  readonly name: string;
  readonly isOn: boolean;
  readonly isOpen: boolean;
  readonly disabled: boolean;
  readonly onSwitch: (isOn: boolean) => void;
  readonly onOpenChange: (isOpen: boolean) => void;
  /** The controls. */
  readonly children: ReactNode;
}

/** Something that shapes the sound: it can be switched on and off, and unfolds to be adjusted. */
export function EffectRow(props: EffectRowProps) {
  const { id, name, isOn, isOpen, disabled, onSwitch, onOpenChange, children } = props;
  const rowRef = useScrollIntoView<HTMLDivElement>(isOpen);

  return (
    <div ref={rowRef}>
      <div className="flex items-center gap-3">
        <Switch aria-label={name} checked={isOn} disabled={disabled} onCheckedChange={onSwitch} />
        <h4 className="flex-1">
          <button
            id={id}
            type="button"
            aria-expanded={isOpen}
            className={cn(
              "flex h-14 w-full items-center justify-between font-medium -outline-offset-2 transition-colors hover:text-foreground",
              !isOn && "text-muted-foreground",
            )}
            onClick={() => {
              onOpenChange(!isOpen);
            }}
          >
            {name}
            <ChevronDown
              aria-hidden
              className={cn("size-5 text-muted-foreground transition-transform", {
                "rotate-180": isOpen,
              })}
            />
          </button>
        </h4>
      </div>
      {isOpen && (
        <div role="group" aria-labelledby={id} className="pb-5 pl-15">
          {children}
        </div>
      )}
    </div>
  );
}
