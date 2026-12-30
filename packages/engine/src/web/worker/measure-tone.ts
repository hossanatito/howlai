import type { FrameSource } from "../../core/audio";
import type { Renderer } from "../../core/renderer";
import { measureTone, type VoiceTone } from "../../core/tone/voice-tone";
import { soundsLikeWholeSong } from "../../core/tone/whole-song";
import type { AssetRef, HeardVoice, RenderSession } from "../protocol";
import type { CallContext } from "../rpc";
import { openSession, type SessionDeps } from "./open-session";
import { runSteps } from "./run-steps";
import { unlessAborted } from "./unless-aborted";

/** The share of the work that goes into studying a vocal, if that is not done yet. */
const STUDY_SHARE = 0.5;

/** Gets to know a stored recording of another voice. */
export async function hearVoice(
  { pool, voices }: SessionDeps,
  vocal: AssetRef,
  context: CallContext,
): Promise<HeardVoice> {
  const voice = await unlessAborted(
    voices.prepare(vocal, (share) => {
      context.onProgress(STUDY_SHARE * share);
    }),
    context.signal,
  );
  const audio = await pool.open(vocal);
  try {
    const tone = await runSteps(measureTone(audio.source, voice), secondHalf(context));
    return { tone, isWholeSong: soundsLikeWholeSong(voice) };
  } finally {
    audio.release();
  }
}

/** The tone of a session's vocal as its effects make it. Null if there is hardly any singing. */
export async function measureSound(
  deps: SessionDeps,
  session: RenderSession,
  context: CallContext,
): Promise<VoiceTone | null> {
  if (!session.vocal) return null;
  const voice = await unlessAborted(
    deps.voices.prepare(session.vocal, (share) => {
      context.onProgress(STUDY_SHARE * share);
    }),
    context.signal,
  );
  // Without a beat, the song begins with the take.
  const alone = { ...session, beat: null, mix: { ...session.mix, vocalTone: null } };
  const { renderer, close } = await openSession(deps, alone, {
    mode: "vocal",
    isLevelled: true,
    signal: context.signal,
  });
  try {
    return await runSteps(measureTone(renderedSource(renderer), voice), secondHalf(context));
  } finally {
    close();
  }
}

/** The output of a renderer, to be read like a recording. It is quickest from front to back. */
export function renderedSource(renderer: Renderer): FrameSource {
  let position = 0;
  return {
    channels: renderer.channels,
    frames: renderer.totalFrames,
    read: (from, output, frames) => {
      if (from !== position) renderer.seek(from);
      renderer.render(output, frames);
      position = from + frames;
    },
  };
}

function secondHalf({ signal, onProgress }: CallContext): CallContext {
  return {
    signal,
    onProgress: (share) => {
      onProgress(STUDY_SHARE + (1 - STUDY_SHARE) * share);
    },
  };
}
