import { SAMPLE_RATE } from "@howlsai/engine";

/** Formats a length or position as minutes and seconds. */
export function formatTime(frames: number): string {
  const seconds = Math.floor(frames / SAMPLE_RATE);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
