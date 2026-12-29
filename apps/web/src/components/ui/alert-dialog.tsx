"use client";

import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { Button, type ButtonProps } from "./button";
import { isFocusBack } from "./dialog-focus";
import { contentStyles, descriptionStyles, overlayStyles, titleStyles } from "./dialog-styles";

export const AlertDialog = AlertDialogPrimitive.Root;

/** A dialog that has to be answered: clicking next to it does not close it. */
export function AlertDialogContent({ children }: { children: ReactNode }) {
  /** The button that opened it, and the panel that this button is in, as it can be gone by then. */
  const openers = useRef<(Element | null | undefined)[]>([]);
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Overlay className={overlayStyles} />
      <AlertDialogPrimitive.Content
        className={contentStyles}
        onOpenAutoFocus={() => {
          const button = document.activeElement;
          openers.current = [button, button?.closest("[role=dialog]")];
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const [button] = openers.current;
          if (button?.isConnected && isFocusBack()) return;
          const opener = openers.current.find((element) => element?.isConnected);
          if (opener instanceof HTMLElement) opener.focus();
        }}
      >
        {children}
      </AlertDialogPrimitive.Content>
    </AlertDialogPrimitive.Portal>
  );
}

export function AlertDialogFooter({ children }: { children: ReactNode }) {
  return <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">{children}</div>;
}

export function AlertDialogTitle(
  props: Omit<ComponentProps<typeof AlertDialogPrimitive.Title>, "className">,
) {
  return <AlertDialogPrimitive.Title className={titleStyles} {...props} />;
}

export function AlertDialogDescription(
  props: Omit<ComponentProps<typeof AlertDialogPrimitive.Description>, "className">,
) {
  return <AlertDialogPrimitive.Description className={descriptionStyles} {...props} />;
}

export function AlertDialogAction({ variant, ...props }: ButtonProps) {
  return (
    <Button variant={variant} asChild>
      <AlertDialogPrimitive.Action {...props} />
    </Button>
  );
}

export function AlertDialogCancel(props: ButtonProps) {
  return (
    <Button variant="outline" asChild>
      <AlertDialogPrimitive.Cancel {...props} />
    </Button>
  );
}
