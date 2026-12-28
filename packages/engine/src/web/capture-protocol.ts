import type { PcmEndReason } from "./pcm-stream";

/** From the page to the capture worklet. */
export type CaptureCommand =
  | {
      readonly type: "record";
      /** The context frame to start on. */
      readonly atFrame: number;
      /** Recording stops by itself after this many frames. */
      readonly maxFrames: number;
    }
  | { readonly type: "stop"; readonly reason: PcmEndReason };

/** From the capture worklet to the page. */
export type CaptureEvent =
  | { readonly type: "level"; readonly peak: number }
  | { readonly type: "audio"; readonly channels: Float32Array[] }
  | { readonly type: "ended"; readonly reason: PcmEndReason };
