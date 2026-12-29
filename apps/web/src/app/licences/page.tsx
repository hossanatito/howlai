import type { Metadata } from "next";
import { HomeLink } from "@/components/wordmark";

export const metadata: Metadata = { title: "Licences" };

interface Work {
  readonly name: string;
  readonly role: string;
  readonly licence: string;
  /** Where its full text is. */
  readonly licenceHref: string;
  readonly links: readonly { readonly label: string; readonly href: string }[];
}

const WORKS: readonly Work[] = [
  {
    name: "LAME",
    role: "Version 3.100 makes the MP3 files.",
    licence: "GNU Library General Public License, version 2 or later",
    licenceHref: "/licences/lame.txt",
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
    licenceHref: "/licences/mediabunny.txt",
    links: [{ label: "Source code", href: "https://github.com/Vanilagy/mediabunny" }],
  },
  {
    name: "Anybody",
    role: "The typeface of the headings.",
    licence: "SIL Open Font License, version 1.1",
    licenceHref: "/licences/anybody.txt",
    links: [{ label: "Source", href: "https://github.com/Etcetera-Type-Co/Anybody" }],
  },
  {
    name: "Instrument Sans",
    role: "The typeface of everything else.",
    licence: "SIL Open Font License, version 1.1",
    licenceHref: "/licences/instrument-sans.txt",
    links: [{ label: "Source", href: "https://github.com/Instrument/instrument-sans" }],
  },
  {
    name: "GiantSteps+ EDM Key Dataset",
    role: "By Ángel Faraldo, with labels by Daniel G. Camhi and Ángel Faraldo. The numbers that recognise the key of a beat were learned from them. HowlsAI holds none of its music.",
    licence: "Creative Commons Attribution-ShareAlike 4.0 International",
    licenceHref: "https://creativecommons.org/licenses/by-sa/4.0/legalcode",
    links: [{ label: "Website", href: "https://doi.org/10.5281/zenodo.4153506" }],
  },
];

const linkStyles = "py-2.5 underline underline-offset-4 hover:text-foreground";

export default function LicencesPage() {
  return (
    <div className="min-h-dvh px-5 pb-20 sm:px-10">
      <header className="flex items-center py-5">
        <HomeLink />
      </header>
      <main className="max-w-2xl pt-10">
        <h1 className="font-display text-4xl font-semibold">Licences</h1>
        <p className="mt-4 text-lg text-muted-foreground">
          HowlsAI is built on the work of others. The first four are used as they are, without
          changes.
        </p>
        {WORKS.map(({ name, role, licence, licenceHref, links }) => (
          <section key={name} className="mt-8 border-t pt-6">
            <h2 className="font-display text-2xl font-semibold">{name}</h2>
            <p className="mt-2">{role}</p>
            <p className="text-muted-foreground">{licence}</p>
            <p className="mt-2 flex flex-wrap gap-x-6 text-muted-foreground">
              <a href={licenceHref} aria-label={`Full licence of ${name}`} className={linkStyles}>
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
