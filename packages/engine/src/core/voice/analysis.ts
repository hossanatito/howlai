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
  /**
   * The mean power of the room in every band of a spectrum, see `RealSpectrum`. Empty if the room is
   * silent, or if the take does not tell.
   */
  readonly noise: Float32Array;
  /**
   * The breaths between the phrases: pairs of hops, from where each begins up to where it is over. They
   * rise and never overlap.
   */
  readonly breaths: Uint32Array;
}

/** For vocals nobody has studied. */
export const NO_VOICE: VoiceAnalysis = {
  pitch: new Float32Array(0),
  pulses: new Float64Array(0),
  level: new Float32Array(0),
  noise: new Float32Array(0),
  breaths: new Uint32Array(0),
};

/**
 * What is known about a take that is played louder or softer than it was recorded. Only the noise is
 * compared with what is played; levels are only compared with each other.
 */
export function atLevel(voice: VoiceAnalysis, gain: number): VoiceAnalysis {
  return { ...voice, noise: voice.noise.map((power) => power * gain ** 2) };
}

/** Goes up whenever a stored analysis could no longer be used as it is. */
const FILE_VERSION = 5;
const HEADER_VALUES = 5;
/** The pulses after it have to start at a multiple of their size. */
const HEADER_BYTES = 24;
const PULSE_BYTES = Float64Array.BYTES_PER_ELEMENT;
const VALUE_BYTES = Float32Array.BYTES_PER_ELEMENT;

/**
 * Version, numbers of hops, pulses, bands and ends of breaths, then the pulses, pitches, levels, the
 * noise and the breaths.
 */
export function encodeVoice({
  pitch,
  pulses,
  level,
  noise,
  breaths,
}: VoiceAnalysis): Uint8Array<ArrayBuffer> {
  const layout = layOut(pitch.length, pulses.length, noise.length, breaths.length);
  const bytes = new Uint8Array(layout.bytes);
  const header = [FILE_VERSION, pitch.length, pulses.length, noise.length, breaths.length];
  new Uint32Array(bytes.buffer, 0, header.length).set(header);
  new Float64Array(bytes.buffer, HEADER_BYTES, pulses.length).set(pulses);
  new Float32Array(bytes.buffer, layout.pitch).set(pitch);
  new Float32Array(bytes.buffer, layout.level).set(level);
  new Float32Array(bytes.buffer, layout.noise).set(noise);
  new Uint32Array(bytes.buffer, layout.breaths).set(breaths);
  return bytes;
}

/** Returns null for anything but a whole file of the current version. */
export function decodeVoice(bytes: Uint8Array): VoiceAnalysis | null {
  if (bytes.length < HEADER_BYTES) return null;
  const { buffer } = bytes.slice();
  const header = new Uint32Array(buffer, 0, HEADER_VALUES);
  const [version, hops, pulseCount, bands, breathEnds] = header;
  const layout = layOut(hops, pulseCount, bands, breathEnds);
  if (version !== FILE_VERSION || bytes.length !== layout.bytes) return null;
  return {
    pitch: new Float32Array(buffer, layout.pitch, hops),
    pulses: new Float64Array(buffer, HEADER_BYTES, pulseCount),
    level: new Float32Array(buffer, layout.level, hops),
    noise: new Float32Array(buffer, layout.noise, bands),
    breaths: new Uint32Array(buffer, layout.breaths, breathEnds),
  };
}

/** Where each part begins, and where the file ends. */
function layOut(hops: number, pulseCount: number, bands: number, breathEnds: number) {
  const pitch = HEADER_BYTES + pulseCount * PULSE_BYTES;
  const level = pitch + hops * VALUE_BYTES;
  const noise = level + hops * VALUE_BYTES;
  const breaths = noise + bands * VALUE_BYTES;
  return { pitch, level, noise, breaths, bytes: breaths + breathEnds * VALUE_BYTES };
}
