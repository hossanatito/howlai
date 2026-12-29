import { presets } from "@howlsai/presets";
import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";
import { soundShape } from "@/lib/sound-shape";
import { HOWL_BOX } from "./howl-box";
import { HowlPicker } from "./howl-picker";

export const metadata: Metadata = { title: { absolute: "HowlsAI: record vocals in your browser" } };

const SHOWN = ["clean", "hard-tune", "worship-harmony", "worship-hall", "robot", "deep-voice"];

/** Worked out while the page is built, so that visitors do not have to load the engine for it. */
const sounds = SHOWN.flatMap((id) => presets.filter((preset) => preset.id === id)).map(
  ({ id, name, modules }) => ({ id, name, paths: soundShape(modules, HOWL_BOX) }),
);

const STEPS = [
  {
    title: "Bring your voice",
    text: "Sing over your beat or on its own. Already recorded? Upload the file.",
  },
  {
    title: "Tap a sound",
    text: "Tuned, polished, a hall, a robot, a choir of you. You hear it at once, and you can change every part of it.",
  },
  {
    title: "Take the song",
    text: "Save an MP3 to share, or a WAV to go on in other music software.",
  },
];

/** The links do not load their pages ahead, as those come with the whole engine. */
export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <header className="flex items-center justify-between px-5 py-5 sm:px-10">
        <Wordmark className="text-xl" />
        <Link
          href="/projects"
          prefetch={false}
          className="py-2.5 underline-offset-4 hover:underline"
        >
          Your projects
        </Link>
      </header>

      <main className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col justify-center gap-10 pt-6 pb-20 sm:pt-16 sm:pb-32">
          <h1 className="max-w-4xl px-5 font-display text-5xl leading-[1.02] font-bold tracking-tight text-balance [font-stretch:88%] sm:px-10 sm:text-7xl">
            Sing it before you lose it
          </h1>
          <HowlPicker sounds={sounds} />
          <div className="flex flex-col gap-6 px-5 sm:flex-row sm:items-center sm:gap-10 sm:px-10">
            <Button asChild variant="voice" size="lg">
              <Link href="/studio" prefetch={false}>
                Open the studio
              </Link>
            </Button>
            <p className="max-w-md text-lg text-muted-foreground">
              Record a vocal, tap a sound, download the song. No account, and your voice never
              leaves this device.
            </p>
          </div>
        </div>

        <div className="grid gap-10 border-t px-5 py-16 sm:px-10 md:grid-cols-3">
          {STEPS.map(({ title, text }) => (
            <section key={title}>
              <h2 className="font-display text-2xl font-semibold">{title}</h2>
              <p className="mt-3 max-w-sm text-lg text-muted-foreground">{text}</p>
            </section>
          ))}
        </div>
      </main>

      <footer className="flex items-center justify-between border-t px-5 py-5 text-muted-foreground sm:px-10">
        <p>Best with headphones.</p>
        <Link
          href="/licences"
          className="py-2.5 underline underline-offset-4 hover:text-foreground"
        >
          Licences
        </Link>
      </footer>
    </div>
  );
}
