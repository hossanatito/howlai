import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";
import { howlPath } from "./howl-path";

export const metadata: Metadata = { title: { absolute: "HowlsAI: record vocals in your browser" } };

const HOWL = howlPath({ width: 1_200, height: 240 });

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <header className="flex items-center justify-between px-5 py-5 sm:px-10">
        <Wordmark className="text-xl" />
        <Link href="/projects" className="py-2 underline-offset-4 hover:underline">
          Your projects
        </Link>
      </header>

      <main className="flex flex-1 flex-col justify-center gap-10 pb-16">
        <h1 className="max-w-4xl px-5 font-display text-5xl leading-[1.02] font-bold tracking-tight text-balance [font-stretch:88%] sm:px-10 sm:text-7xl">
          Sing it before you lose it
        </h1>

        <svg
          viewBox="0 0 1200 240"
          preserveAspectRatio="none"
          className="h-36 w-full neon sm:h-56"
          aria-hidden
        >
          <path
            d={HOWL}
            pathLength={1}
            className="howl fill-voice/20 stroke-voice stroke-2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div className="flex flex-col gap-6 px-5 sm:flex-row sm:items-center sm:gap-10 sm:px-10">
          <Button asChild variant="voice" size="lg">
            <Link href="/studio">Open the studio</Link>
          </Button>
          <p className="max-w-md text-lg text-muted-foreground">
            Record a vocal, on its own or over a beat, and download the WAV. No account, and your
            voice never leaves this device.
          </p>
        </div>
      </main>
    </div>
  );
}
