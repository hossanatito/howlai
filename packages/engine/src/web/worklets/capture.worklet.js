/**
 * Records the microphone, mixed to mono, from an exact frame on. If the microphone falls silent, so
 * does the recording; it never loses time.
 *
 * @import { CaptureCommand, CaptureEvent } from "../capture-protocol"
 * @import { PcmEndReason } from "../pcm-stream"
 */

const FRAMES_PER_MESSAGE = 2_048;

/**
 * @typedef {object} Recording
 * @property {number} nextFrame The next context frame to record.
 * @property {number} endFrame
 * @property {boolean} hasBegun
 */

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    /** @type {Recording | null} */
    this.recording = null;
    this.buffer = new Float32Array(FRAMES_PER_MESSAGE);
    this.buffered = 0;
    this.peak = 0;
    this.peakFrames = 0;
    this.port.onmessage = (/** @type {{ data: CaptureCommand }} */ { data }) => {
      if (data.type === "stop") this.end(data.reason);
      else this.begin(data.atFrame, data.maxFrames);
    };
  }

  /**
   * @param {number} atFrame
   * @param {number} maxFrames
   */
  begin(atFrame, maxFrames) {
    this.recording = { nextFrame: atFrame, endFrame: atFrame + maxFrames, hasBegun: false };
  }

  /**
   * @param {Float32Array[][]} inputs
   * @param {Float32Array[][]} outputs
   */
  process([input], [output]) {
    for (let i = 0; i < output[0].length; i++) {
      let sample = 0;
      for (const channel of input) sample += channel[i] / input.length;
      this.measure(sample);
      this.record(currentFrame + i, sample);
    }
    return true;
  }

  /** @param {number} sample */
  measure(sample) {
    this.peak = Math.max(this.peak, Math.abs(sample));
    if (++this.peakFrames < FRAMES_PER_MESSAGE) return;
    this.tell({ type: "level", peak: this.peak });
    this.peak = 0;
    this.peakFrames = 0;
  }

  /**
   * Once it has begun, a recording takes every sample, whatever `frame` says: a browser under load
   * can report an old frame for a step. Silence stands in only for steps that never came.
   *
   * @param {number} frame
   * @param {number} sample
   */
  record(frame, sample) {
    const { recording } = this;
    if (!recording) return;
    if (!recording.hasBegun && frame < recording.nextFrame) return;
    recording.hasBegun = true;
    while (this.recording && recording.nextFrame < frame) this.append(recording, 0);
    if (this.recording) this.append(recording, sample);
  }

  /**
   * @param {Recording} recording
   * @param {number} sample
   */
  append(recording, sample) {
    recording.nextFrame++;
    this.buffer[this.buffered++] = sample;
    if (this.buffered === FRAMES_PER_MESSAGE) this.sendBuffer();
    if (recording.nextFrame === recording.endFrame) this.end("limit");
  }

  /** @param {PcmEndReason} reason */
  end(reason) {
    if (!this.recording) return;
    this.recording = null;
    this.sendBuffer();
    this.tell({ type: "ended", reason });
  }

  sendBuffer() {
    if (this.buffered === 0) return;
    this.tell({ type: "audio", channels: [this.buffer.slice(0, this.buffered)] });
    this.buffered = 0;
  }

  /** @param {CaptureEvent} event */
  tell(event) {
    this.port.postMessage(event);
  }
}

registerProcessor("howlsai-capture", CaptureProcessor);

export {};
