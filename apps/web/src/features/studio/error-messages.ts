import type { EngineErrorCode, TakeEndReason } from "@howlsai/engine/web";

const ERROR_MESSAGES: Readonly<Record<EngineErrorCode, string | null>> = {
  "unsupported-file": "We can't read audio from that file. Try a WAV, MP3 or M4A.",
  "empty-file": "There was no sound to keep. Try again with a longer take or another file.",
  "too-long": "That's longer than 10 minutes. Trim it and try again.",
  "storage-full":
    "There isn't enough free space on this device. Delete old projects or other files, then try again.",
  "storage-unavailable":
    "This browser won't let us save audio. If you're in a private window, open HowlsAI in a normal one.",
  "asset-busy": "This project is open in another tab. Close it there, then try again.",
  "asset-missing":
    "This project's audio is gone from this browser. Record or upload it again to carry on.",
  "mic-blocked":
    "The microphone is blocked. Allow it for this site in your browser settings, then try again.",
  "mic-missing": "We can't find a microphone. Plug one in, then try again.",
  "mic-busy": "Another app is using the microphone. Close it, then try again.",
  "mic-unsupported":
    "This browser can't record. If you opened HowlsAI inside another app, open it in Safari or Chrome.",
  "mic-lost": "We lost the microphone before the take began. Check it, then try again.",
  "encoder-missing":
    "We couldn't load the MP3 maker. Check your connection and try again, or choose WAV, which works offline.",
  cancelled: null,
  internal: "Something went wrong on our side. Reload the page and try again.",
};

/** Says what happened and what to do, or null if the user called it off themselves. */
export function describeError(code: EngineErrorCode): string | null {
  return ERROR_MESSAGES[code];
}

export function noVoiceIn(name: string): string {
  return `We couldn't hear a voice in “${name}”. Try a recording of one person singing.`;
}

const TAKE_END_MESSAGES: Readonly<Record<TakeEndReason, string | null>> = {
  stopped: null,
  limit: "Takes can be up to 10 minutes long, so we stopped there. Your take is saved.",
  "mic-lost": "We lost the microphone, so we stopped there. Everything up to that point is saved.",
  "storage-full":
    "This device ran out of space, so we stopped there. Everything up to that point is saved.",
  "storage-failed":
    "This device stopped saving audio, so we stopped there. Everything up to that point is saved.",
};

/** Explains why a take ended, or null if the singer stopped it. */
export function describeTakeEnd(reason: TakeEndReason): string | null {
  return TAKE_END_MESSAGES[reason];
}
