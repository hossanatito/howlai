import type { ReactNode } from "react";

/** Takes the place of a page that cannot be shown. */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-lg px-5 py-24">
      <h1 className="font-display text-2xl font-semibold text-balance">{title}</h1>
      <div className="mt-3 text-lg text-muted-foreground">{children}</div>
    </main>
  );
}
