import type { Miss } from "@howlsai/engine";

/** From here on, a listener without training hears it too. */
const FAR_CENTS = 50;

/** Says how a note was off. */
export function missText({ cents, where }: Miss): string {
  const [side, slightly] = cents < 0 ? ["Flat", "A little flat"] : ["Sharp", "A little sharp"];
  if (where !== "all") return `${side} at the ${where}`;
  return Math.abs(cents) < FAR_CENTS ? slightly : side;
}

/** Says how many notes were off, and how many in the take before if that is known. */
export function countText(count: number, last: number | null): string {
  const now =
    count === 0
      ? "Right on the notes. Nothing to fix."
      : `${count} ${count === 1 ? "note" : "notes"} to work on.`;
  return last === null ? now : `${now} Your last take had ${last}.`;
}
