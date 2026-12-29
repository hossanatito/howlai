/** The pitch of a voice is known for every 5 ms. */
export const VOICE_HOP_FRAMES = 240;

/**
 * How much audio a study goes through between two pauses. Playback runs on the same thread, so this
 * has to be short enough for a slow phone.
 */
export const STUDY_STEP_FRAMES = 6_000;
/** The level of digital silence. */
export const SILENT_LEVEL_DB = -120;
/** Neighbouring pulses are never further apart than this. */
export const MAX_PULSE_GAP_FRAMES = 960;

/** What is known about a vocal before any effect runs. */
export interface VoiceAnalysis {
  /** In Hz at every hop, and 0 where nothing is sung. */
  readonly pitch: Float32Array;
  /**
   * Where each pulse of the voice lies, in frames, rising from before the vocal to past its end. That
   * can be between two frames. Parts that are not sung have evenly spaced pulses instead.
   */
  readonly pulses: Float64Array;
  /** How loud the recording is in every hop, in dB. As long as `pitch`. */
  readonly level: Float32Array;
}

/** For vocals nobody has studied. */
export const NO_VOICE: VoiceAnalysis = {
  pitch: new Float32Array(0),
  pulses: new Float64Array(0),
  level: new Float32Array(0),
};

/** Goes up whenever a stored analysis could no longer be used as it is. */
const FILE_VERSION = 3;
const HEADER_BYTES = 16;
const PULSE_BYTES = Float64Array.BYTES_PER_ELEMENT;
const VALUE_BYTES = Float32Array.BYTES_PER_ELEMENT;

/** Version, number of hops and number of pulses, then the pulses, the pitches and the levels. */
export function encodeVoice({ pitch, pulses, level }: VoiceAnalysis): Uint8Array<ArrayBuffer> {
  const layout = layOut(pitch.length, pulses.length);
  const bytes = new Uint8Array(layout.bytes);
  new Uint32Array(bytes.buffer, 0, 3).set([FILE_VERSION, pitch.length, pulses.length]);
  new Float64Array(bytes.buffer, HEADER_BYTES, pulses.length).set(pulses);
  new Float32Array(bytes.buffer, layout.pitch).set(pitch);
  new Float32Array(bytes.buffer, layout.level).set(level);
  return bytes;
}

/** Returns null for anything but a whole file of the current version. */
export function decodeVoice(bytes: Uint8Array): VoiceAnalysis | null {
  if (bytes.length < HEADER_BYTES) return null;
  const { buffer } = bytes.slice();
  const [version, hops, pulseCount] = new Uint32Array(buffer, 0, 3);
  const layout = layOut(hops, pulseCount);
  if (version !== FILE_VERSION || bytes.length !== layout.bytes) return null;
  return {
    pitch: new Float32Array(buffer, layout.pitch, hops),
    pulses: new Float64Array(buffer, HEADER_BYTES, pulseCount),
    level: new Float32Array(buffer, layout.level, hops),
  };
}

/** Where each part begins, and where the file ends. */
function layOut(hops: number, pulseCount: number) {
  const pitch = HEADER_BYTES + pulseCount * PULSE_BYTES;
  const level = pitch + hops * VALUE_BYTES;
  return { pitch, level, bytes: level + hops * VALUE_BYTES };
}
