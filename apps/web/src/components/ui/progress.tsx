"use client";

import { Progress as ProgressPrimitive } from "radix-ui";

interface ProgressProps {
  readonly "aria-label": string;
  /** From 0 to 100, or null while it is unknown. */
  readonly value: number | null;
}

export function Progress({ value, ...props }: ProgressProps) {
  return (
    <ProgressPrimitive.Root
      value={value}
      className="relative h-1.5 w-full overflow-hidden rounded-full bg-border"
      {...props}
    >
      <ProgressPrimitive.Indicator
        className="size-full origin-left bg-foreground transition-transform data-[state=indeterminate]:animate-pulse"
        style={{ transform: `scaleX(${value === null ? 0.3 : value / 100})` }}
      />
    </ProgressPrimitive.Root>
  );
}
