import type { ReactNode, Ref } from "react";

interface PanelSectionProps {
  readonly ref?: Ref<HTMLElement>;
  readonly title: string;
  readonly children: ReactNode;
}

/** A part of the panel, with its title. */
export function PanelSection({ ref, title, children }: PanelSectionProps) {
  return (
    <section ref={ref} className="not-first:mt-8">
      <h3 className="mb-2 text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
