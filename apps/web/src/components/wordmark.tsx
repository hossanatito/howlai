import { cn } from "cn";

/** The name, howled: the "o" is held longer than the rest. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display font-[750] [font-stretch:80%]", className)}>
      H<span className="[font-stretch:150%]">o</span>wlsAI
    </span>
  );
}
