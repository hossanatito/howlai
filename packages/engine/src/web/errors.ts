export type EngineErrorCode =
  | "unsupported-file"
  | "empty-file"
  | "too-long"
  | "storage-full"
  | "storage-unavailable"
  | "asset-busy"
  | "asset-missing"
  | "mic-blocked"
  | "mic-missing"
  | "mic-busy"
  | "mic-unsupported"
  /** The microphone went away before the take began. */
  | "mic-lost"
  /** What makes the file has to be fetched first, and that failed. */
  | "encoder-missing"
  | "cancelled"
  | "internal";

/** Something went wrong in a way the app can explain. The message is for developers. */
export class EngineError extends Error {
  override readonly name = "EngineError";

  constructor(
    readonly code: EngineErrorCode,
    message: string = code,
  ) {
    super(message);
  }
}

const CODE_BY_NAME: Readonly<Record<string, EngineErrorCode>> = {
  QuotaExceededError: "storage-full",
  NoModificationAllowedError: "asset-busy",
  NotFoundError: "asset-missing",
  AbortError: "cancelled",
};

export function toEngineError(error: unknown): EngineError {
  if (error instanceof EngineError) return error;
  // A DOMException is not an Error in every browser, so this looks at its shape.
  const { name = "", message = String(error) } = (error ?? {}) as Partial<Error>;
  return new EngineError(CODE_BY_NAME[name] ?? "internal", message);
}
