"use client";

import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

export function Switch(props: Omit<ComponentProps<typeof SwitchPrimitive.Root>, "className">) {
  return (
    <SwitchPrimitive.Root
      className="inline-flex h-7 w-12 shrink-0 items-center rounded-full bg-border p-0.5 transition-colors data-[state=checked]:bg-beat"
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-6 rounded-full bg-foreground transition-transform data-[state=checked]:translate-x-5" />
    </SwitchPrimitive.Root>
  );
}
