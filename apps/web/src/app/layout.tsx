import "@fontsource-variable/anybody/wdth.css";
import "@fontsource-variable/instrument-sans/wght.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { FocusKeeper } from "@/components/focus-keeper";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "HowlsAI", template: "%s | HowlsAI" },
  description:
    "Record a vocal in your browser, tap a sound and download the song. Everything stays on your device.",
};

export const viewport: Viewport = { themeColor: "#08232b", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <FocusKeeper />
      </body>
    </html>
  );
}
