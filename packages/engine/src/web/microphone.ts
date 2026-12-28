import { EngineError, type EngineErrorCode } from "./errors";

const CODE_BY_NAME: Readonly<Record<string, EngineErrorCode>> = {
  NotAllowedError: "mic-blocked",
  SecurityError: "mic-blocked",
  NotFoundError: "mic-missing",
  OverconstrainedError: "mic-missing",
  NotReadableError: "mic-busy",
  AbortError: "mic-busy",
};

/** Asks for the microphone with all voice processing off: it is made for calls and ruins singing. */
export async function openMicrophone(devices: MediaDevices | undefined): Promise<MediaStream> {
  // Missing on insecure pages and in many in-app browsers.
  if (!devices) throw new EngineError("mic-unsupported");
  try {
    return await devices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 1 },
      },
    });
  } catch (reason) {
    const { name, message } = reason as DOMException;
    throw new EngineError(CODE_BY_NAME[name] ?? "mic-unsupported", message);
  }
}
