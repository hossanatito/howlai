export const MIN_TEMPO = 40;
export const MAX_TEMPO = 240;

/** Closer to a whole number than this, the rest is only the error of measuring. */
const WHOLE_WITHIN = 0.05;
const NUMBER = /^(\d+\.?\d*|\.\d+)$/;

/** The closest tempo that there can be, with two decimals. */
export function clampTempo(tempo: number): number {
  return Math.round(Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, tempo)) * 100) / 100;
}

/** A tempo the way people read it, and nothing if it is not known. */
export function toTempoText(tempo: number | null): string {
  if (tempo === null) return "";
  const whole = Math.round(tempo);
  return Math.abs(tempo - whole) < WHOLE_WITHIN ? String(whole) : tempo.toFixed(1);
}

/** The tempo that somebody typed, or null if it is none. */
export function fromTempoText(text: string): number | null {
  const number = text.trim().replace(",", ".");
  return NUMBER.test(number) ? clampTempo(Number(number)) : null;
}
