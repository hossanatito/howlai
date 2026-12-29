"use client";

import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "./button";
import { leaveFocusWhereItIs } from "./dialog-focus";
import { titleStyles } from "./dialog-styles";

/**
 * Controls next to the page, or over its lower part where that is too narrow. The page can still be
 * used meanwhile, so it has to make room, with `panelRoomStyles`.
 */
export function Panel(props: Omit<ComponentProps<typeof DialogPrimitive.Root>, "modal">) {
  return <DialogPrimitive.Root modal={false} {...props} />;
}

export const PanelTrigger = DialogPrimitive.Trigger;

/** Must match the size of the panel. So must the padding in globals.css. */
export const panelRoomStyles = "max-lg:pb-[max(66dvh,20rem)] lg:pr-100";

interface PanelContentProps {
  readonly title: string;
  /** Buttons next to the title. */
  readonly actions?: ReactNode;
  /** Stays in view above what scrolls. */
  readonly toolbar?: ReactNode;
  readonly children: ReactNode;
}

export function PanelContent({ title, actions, toolbar, children }: PanelContentProps) {
  return (
    <DialogPrimitive.Content
      data-panel
      aria-describedby={undefined}
      tabIndex={-1}
      className="fixed inset-x-0 bottom-0 z-40 flex h-[max(66dvh,20rem)] max-h-dvh flex-col border-t bg-background outline-none data-[state=open]:animate-in max-lg:rounded-t-2xl max-lg:data-[state=open]:slide-in-from-bottom-1/4 lg:inset-y-0 lg:left-auto lg:h-auto lg:w-100 lg:border-t-0 lg:border-l lg:data-[state=open]:slide-in-from-right-1/4"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement).focus({ preventScroll: true });
        // Where the panel covers the lower part of the page, the top is what is worth seeing.
        if (matchMedia("(width < 64rem)").matches) window.scrollTo({ top: 0 });
      }}
      onCloseAutoFocus={leaveFocusWhereItIs}
      onEscapeKeyDown={(event) => {
        // A text field on the page uses it to put back what was there.
        if (event.target instanceof HTMLInputElement) event.preventDefault();
      }}
      onInteractOutside={(event) => {
        event.preventDefault();
      }}
    >
      <div className="flex items-center gap-2 border-b py-2 pr-2 pl-5">
        <DialogPrimitive.Title className={`${titleStyles} mr-auto`}>{title}</DialogPrimitive.Title>
        {actions}
        <DialogPrimitive.Close asChild>
          <Button variant="ghost" size="icon" aria-label="Close">
            <X />
          </Button>
        </DialogPrimitive.Close>
      </div>
      {toolbar}
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 pt-3 pb-8">{children}</div>
    </DialogPrimitive.Content>
  );
}
