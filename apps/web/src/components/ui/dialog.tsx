"use client";

import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "./button";
import { leaveFocusWhereItIs } from "./dialog-focus";
import { contentStyles, descriptionStyles, overlayStyles, titleStyles } from "./dialog-styles";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ children }: { children: ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayStyles} />
      <DialogPrimitive.Content className={contentStyles} onCloseAutoFocus={leaveFocusWhereItIs}>
        {children}
        <DialogPrimitive.Close asChild>
          <Button variant="ghost" size="icon" aria-label="Close" className="absolute top-3 right-3">
            <X />
          </Button>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogTitle(
  props: Omit<ComponentProps<typeof DialogPrimitive.Title>, "className">,
) {
  return <DialogPrimitive.Title className={`${titleStyles} pr-10`} {...props} />;
}

export function DialogDescription(
  props: Omit<ComponentProps<typeof DialogPrimitive.Description>, "className">,
) {
  return <DialogPrimitive.Description className={descriptionStyles} {...props} />;
}
