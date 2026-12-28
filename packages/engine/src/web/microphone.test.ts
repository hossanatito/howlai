import { expect, it, vi } from "vitest";
import { openMicrophone } from "./microphone";

const devices = (getUserMedia: () => Promise<MediaStream>) =>
  ({ getUserMedia }) as unknown as MediaDevices;

it.each([
  ["NotAllowedError", "mic-blocked"],
  ["SecurityError", "mic-blocked"],
  ["NotFoundError", "mic-missing"],
  ["OverconstrainedError", "mic-missing"],
  ["NotReadableError", "mic-busy"],
  ["AbortError", "mic-busy"],
  ["TypeError", "mic-unsupported"],
])("explains %s as %s", async (name, code) => {
  const failing = devices(() => Promise.reject(new DOMException("", name)));
  await expect(openMicrophone(failing)).rejects.toMatchObject({ code });
});

it("says when the browser has no microphone access at all", async () => {
  await expect(openMicrophone(undefined)).rejects.toMatchObject({ code: "mic-unsupported" });
});

it("asks for the voice exactly as it is", async () => {
  const getUserMedia = vi.fn(() => Promise.resolve({} as MediaStream));
  await openMicrophone(devices(getUserMedia));
  expect(getUserMedia).toHaveBeenCalledWith({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
    },
  });
});
