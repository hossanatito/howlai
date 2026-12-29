import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/wordmark";

export const metadata: Metadata = { title: "Licences" };

interface Work {
  readonly name: string;
  readonly role: string;
  readonly licence: string;
  /** The full text of the licence, in the public folder. */
  readonly file: string;
  readonly links: readonly { readonly label: string; readonly href: string }[];
}

const WORKS: readonly Work[] = [
  {
    name: "LAME",
    role: "Version 3.100 makes the MP3 files.",
    licence: "GNU Library General Public License, version 2 or later",
    file: "lame.txt",
    links: [
      { label: "Website", href: "https://lame.sourceforge.io" },
      {
        label: "Source code",
        href: "https://sourceforge.net/projects/lame/files/lame/3.100/lame-3.100.tar.gz",
      },
    ],
  },
  {
    name: "Mediabunny",
    role: "Reads and writes audio files, and brings LAME to the browser.",
    licence: "Mozilla Public License, version 2.0",
    file: "mediabunny.txt",
    links: [{ label: "Source code", href: "https://github.com/Vanilagy/mediabunny" }],
  },
  {
    name: "Anybody",
    role: "The typeface of the headings.",
    licence: "SIL Open Font License, version 1.1",
    file: "anybody.txt",
    links: [{ label: "Source", href: "https://github.com/Etcetera-Type-Co/Anybody" }],
  },
  {
    name: "Instrument Sans",
    role: "The typeface of everything else.",
    licence: "SIL Open Font License, version 1.1",
    file: "instrument-sans.txt",
    links: [{ label: "Source", href: "https://github.com/Instrument/instrument-sans" }],
  },
];

const linkStyles = "py-2 underline underline-offset-4 hover:text-foreground";

export default function LicencesPage() {
  return (
    <div className="min-h-dvh px-5 pb-20 sm:px-10">
      <header className="flex items-center py-5">
        <Link href="/" aria-label="HowlsAI home">
          <Wordmark className="text-xl" />
        </Link>
      </header>
      <main className="max-w-2xl pt-10">
        <h1 className="font-display text-4xl font-semibold">Licences</h1>
        <p className="mt-4 text-lg text-muted-foreground">
          HowlsAI is built on the work of others. These four are used as they are, without changes.
        </p>
        {WORKS.map(({ name, role, licence, file, links }) => (
          <section key={name} className="mt-8 border-t pt-6">
            <h2 className="font-display text-2xl font-semibold">{name}</h2>
            <p className="mt-2">{role}</p>
            <p className="text-muted-foreground">{licence}</p>
            <p className="mt-2 flex flex-wrap gap-x-6 text-muted-foreground">
              <a
                href={`/licences/${file}`}
                aria-label={`Full licence of ${name}`}
                className={linkStyles}
              >
                Full licence
              </a>
              {links.map(({ label, href }) => (
                <a key={href} href={href} aria-label={`${label} of ${name}`} className={linkStyles}>
                  {label}
                </a>
              ))}
            </p>
          </section>
        ))}
      </main>
    </div>
  );
}
