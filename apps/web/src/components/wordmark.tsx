import Link from "next/link";
import { cn } from "cn";

/** The name, howled: the "o" is held longer than the rest. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("font-display font-[750] [font-stretch:80%]", className)}>
      H<span className="[font-stretch:150%]">o</span>wlsAI
    </span>
  );
}

/** The way back to the front page, which is only loaded on a tap. The room around it is for thumbs. */
export function HomeLink() {
  return (
    <Link href="/" prefetch={false} aria-label="HowlsAI home" className="-my-2 inline-block py-2">
      <Wordmark className="text-xl" />
    </Link>
  );
}
