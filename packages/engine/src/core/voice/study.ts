import { createBlock, type AudioBlock, type FrameSource } from "../audio";
import { STUDY_STEP_FRAMES, type VoiceAnalysis } from "./analysis";
import { findBreaths } from "./breaths";
import { HopLevels } from "./hop-levels";
import { PitchListener } from "./pitch-listener";
import { findPitch } from "./pitch-path";
import { findPulses } from "./pulses";
import { learnRoomNoise } from "./room-noise";

/** Listening takes about this much of the time that studying a finished vocal takes. */
const LISTENING_SHARE = 0.7;
const PATH_SHARE = 0.1;
const NOISE_SHARE = 0.05;
const BREATHS_SHARE = 0.05;
const PULSES_END = 1 - NOISE_SHARE - BREATHS_SHARE;

/** Gets to know a vocal, as it comes in. */
export class VoiceStudy {
  private readonly listener = new PitchListener();
  private readonly levels = new HopLevels();

  /** Takes the next stretch of a mono vocal. */
  add(block: AudioBlock, frames: number): void {
    this.listener.add(block[0], frames);
    this.levels.add(block[0], frames);
  }

  /** Does the part that needs the whole vocal. Yields progress from 0 to 1. */
  *finish(source: FrameSource): Generator<number, VoiceAnalysis, void> {
    const pitch = yield* within(0, PATH_SHARE, findPitch(this.listener.finish()));
    const pulses = yield* within(PATH_SHARE, PULSES_END, findPulses(source, pitch));
    const level = this.levels.finish();
    const known = { pitch, level };
    const noiseEnd = 1 - BREATHS_SHARE;
    const noise = yield* within(PULSES_END, noiseEnd, learnRoomNoise(source, known));
    const breaths = yield* within(noiseEnd, 1, findBreaths(source, known));
    yield 1;
    return { pitch, pulses, level, noise, breaths };
  }
}

/** Studies a vocal that is already there. Yields progress from 0 to 1. */
export function* studyVoice(source: FrameSource): Generator<number, VoiceAnalysis, void> {
  const study = new VoiceStudy();
  const block = createBlock(source.channels, STUDY_STEP_FRAMES);
  for (let position = 0; position < source.frames; position += STUDY_STEP_FRAMES) {
    const frames = Math.min(STUDY_STEP_FRAMES, source.frames - position);
    source.read(position, block, frames);
    study.add(block, frames);
    yield (LISTENING_SHARE * (position + frames)) / source.frames;
  }
  return yield* within(LISTENING_SHARE, 1, study.finish(source));
}

/** Fits the progress of one part of a job into the whole. */
function* within<T>(
  from: number,
  to: number,
  steps: Generator<number, T, void>,
): Generator<number, T, void> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    yield from + (to - from) * step.value;
  }
}
