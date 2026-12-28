import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";

/** The browser's own menu, which suits every screen and keyboard, in the look of the studio. */
export function Select({ children, ...props }: Omit<ComponentProps<"select">, "className">) {
  return (
    <span className="relative inline-flex">
      <select
        className="h-11 appearance-none rounded-full border bg-background pr-10 pl-5 font-medium text-foreground transition-colors hover:bg-surface disabled:pointer-events-none disabled:opacity-45"
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}
