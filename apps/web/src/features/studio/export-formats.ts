import type { ExportFormat, ExportMode } from "@howlsai/engine/web";

/** The format for the whole song, and the one for the vocal on its own. */
export type Formats = Readonly<Record<ExportMode, ExportFormat>>;

/** A song gets sent to people, a vocal goes into other music software. */
export const FIRST_FORMATS: Formats = { mix: "mp3", vocal: "wav" };

export const FORMAT_NAMES: Readonly<Record<ExportFormat, string>> = {
  mp3: "MP3",
  m4a: "M4A",
  wav: "WAV",
};

/** The format used last, or the first choice where this browser cannot make it. */
export function usualFormat(
  mode: ExportMode,
  last: Formats,
  available: readonly ExportFormat[],
): ExportFormat {
  return available.includes(last[mode]) ? last[mode] : FIRST_FORMATS[mode];
}

/** Reads formats that were stored as JSON. What makes no sense becomes the first choice. */
export function readFormats(stored: string | null): Formats {
  const { mix, vocal } = parse(stored);
  return {
    mix: isFormat(mix) ? mix : FIRST_FORMATS.mix,
    vocal: isFormat(vocal) ? vocal : FIRST_FORMATS.vocal,
  };
}

function parse(stored: string | null): Partial<Record<ExportMode, unknown>> {
  try {
    return (JSON.parse(stored ?? "{}") ?? {}) as Partial<Record<ExportMode, unknown>>;
  } catch {
    return {};
  }
}

function isFormat(value: unknown): value is ExportFormat {
  return typeof value === "string" && Object.hasOwn(FORMAT_NAMES, value);
}
