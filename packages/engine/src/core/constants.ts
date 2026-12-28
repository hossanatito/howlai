/** Every part of the engine works at this rate; other rates are converted on the way in. */
export const SAMPLE_RATE = 48_000;

/** The longest vocal or beat: 10 minutes. */
export const MAX_TAKE_FRAMES = 10 * 60 * SAMPLE_RATE;

/** Waveform resolution: one peak covers this many frames. */
export const FRAMES_PER_PEAK = 1_024;

/** How far the singer can shift the vocal against the beat, in either direction. */
export const MAX_NUDGE_MS = 500;
