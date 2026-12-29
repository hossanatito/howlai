/** Shared by both kinds of dialog. */
export const overlayStyles =
  "fixed inset-0 z-50 bg-background/75 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0";

export const contentStyles =
  "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-1/2 gap-6 overflow-y-auto rounded-xl border bg-background p-6 duration-150 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 sm:max-w-lg";

export const titleStyles = "font-display text-2xl font-semibold text-balance";

export const descriptionStyles = "mt-2 text-muted-foreground";
