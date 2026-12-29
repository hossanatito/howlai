import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import type { Modules } from "../edit-modules";
import { percent, resolveParams, type ParamValues } from "../params";
import { settle, SmoothedValue } from "../smoothing";
import { LONGEST_MS, nearestNote, NOTE_LENGTHS, noteMilliseconds } from "./note-lengths";

/** Whatever note comes closest to the time of the echo. */
const NEAREST = "nearest";
const FRAMES_PER_MS = SAMPLE_RATE / 1_000;
const GLIDE_FRAMES = 480;
/** A new time or direction takes longer, as it changes what is heard more. */
const FADE_FRAMES = 2_400;

const LOW_CUT_SHARE = shareAt(200);
const DARKEST_HZ = 800;
const BRIGHTEST_HZ = 12_000;
/** How far the echoes have to fade to be over. */
const FADED_DB = 80;
/** How long the filters ring on after the last echo. */
const RINGING_FRAMES = 480;

/** Repeats the voice, quieter and duller every time. */
export const delayEffect: ModuleDefinition = {
  type: "delay",
  name: "Delay",
  stage: "sound",
  params: {
    followsBeat: { kind: "switch", label: "Follow the beat", default: false },
    note: {
      kind: "choice",
      label: "Note length",
      options: [NEAREST, ...NOTE_LENGTHS.map(({ name }) => name)],
      default: NEAREST,
      optionLabels: { [NEAREST]: "Nearest" },
      isInTime: true,
    },
    timeMs: {
      kind: "number",
      label: "Time",
      min: 20,
      max: LONGEST_MS,
      default: 250,
      unit: "ms",
      step: 1,
      scale: "log",
      isInTime: false,
    },
    feedback: {
      kind: "number",
      label: "Feedback",
      min: 0,
      max: 70,
      default: 30,
      unit: "%",
      step: 1,
    },
    brightness: percent("Brightness", 50),
    mix: percent("Mix", 20),
    pingPong: { kind: "switch", label: "Ping-pong", default: false },
  },
  output: () => "stereo",
  latencyFrames: () => 0,
  tailFrames: (values) => framesOf(values) + repeatFrames(values) + RINGING_FRAMES,
  fadeFrames: repeatFrames,
  create: () => new Delay(),
};

/** Gives echoes that follow the beat the length of a note. Without a tempo they keep their own time. */
export function withTempo(modules: Modules, tempo: number | null): Modules {
  if (tempo === null) return modules;
  return modules.map((module) => {
    if (module.type !== delayEffect.type) return module;
    const { followsBeat, note, timeMs } = resolveParams(delayEffect.params, module.params);
    if (followsBeat !== true) return module;
    const name = note === NEAREST ? nearestNote(Number(timeMs), tempo) : String(note);
    return { ...module, params: { ...module.params, timeMs: noteMilliseconds(name, tempo) } };
  });
}

/** Whether a tempo would change anything here. */
export function followsTempo(modules: Modules): boolean {
  return modules.some(
    ({ type, params, bypass }) =>
      type === delayEffect.type &&
      !bypass &&
      resolveParams(delayEffect.params, params).followsBeat === true,
  );
}

class Delay implements ModuleProcessor {
  private readonly left = new EchoLine();
  private readonly right = new EchoLine();
  private readonly brightness = new SmoothedValue(1, GLIDE_FRAMES);
  private readonly feedback = new SmoothedValue(0, GLIDE_FRAMES);
  private readonly mix = new SmoothedValue(0, GLIDE_FRAMES);
  /** 1 if every echo changes sides. */
  private readonly bounce = new SmoothedValue(0, FADE_FRAMES);

  /** The time that is fading out, the one that is fading in, and the one that was asked for. */
  private lastFrames = 0;
  private frames = 0;
  private wantedFrames = 0;
  private fadedFrames = FADE_FRAMES;

  setParams(values: ParamValues): void {
    this.wantedFrames = framesOf(values);
    const hz = DARKEST_HZ * (BRIGHTEST_HZ / DARKEST_HZ) ** (Number(values.brightness) / 100);
    this.brightness.setTarget(shareAt(hz));
    this.feedback.setTarget(Number(values.feedback) / 100);
    this.mix.setTarget(Number(values.mix) / 100);
    this.bounce.setTarget(values.pingPong === true ? 1 : 0);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    const { left, right } = this;
    for (let i = 0; i < frames; i++) {
      this.advanceTime();
      const isNew = this.fadedFrames / FADE_FRAMES;
      const brightness = this.brightness.next();
      const leftEcho = left.read(this.lastFrames, this.frames, isNew, brightness);
      const rightEcho = right.read(this.lastFrames, this.frames, isNew, brightness);

      const leftVoice = input[0][i];
      const rightVoice = input[input.length - 1][i];
      const mix = this.mix.next();
      output[0][i] = leftVoice + mix * leftEcho;
      output[1][i] = rightVoice + mix * rightEcho;

      // In between the two ways to go, there is some of both.
      const bounce = this.bounce.next();
      const across = bounce * (rightEcho - leftEcho);
      const both = (leftVoice + rightVoice) / 2;
      const feedback = this.feedback.next();
      left.write(leftVoice + bounce * (both - leftVoice) + feedback * (leftEcho + across));
      right.write(rightVoice * (1 - bounce) + feedback * (rightEcho - across));
    }
  }

  reset(): void {
    this.left.reset();
    this.right.reset();
    for (const value of [this.brightness, this.feedback, this.mix, this.bounce]) value.snap();
    this.frames = this.wantedFrames;
    this.fadedFrames = FADE_FRAMES;
  }

  /** Reading at another speed would bend the pitch, so the echo fades from one time to the other. */
  private advanceTime(): void {
    if (this.fadedFrames < FADE_FRAMES) {
      this.fadedFrames++;
    } else if (this.frames !== this.wantedFrames) {
      this.lastFrames = this.frames;
      this.frames = this.wantedFrames;
      this.fadedFrames = 1;
    }
  }
}

/** What one side will repeat. Each echo that is read has lost some of its lows and highs. */
class EchoLine {
  private readonly buffer = new Float32Array(LONGEST_MS * FRAMES_PER_MS + 1);
  private position = 0;
  private withoutHighs = 0;
  private lows = 0;

  read(lastFrames: number, frames: number, isNew: number, brightness: number): number {
    let echo = this.before(frames);
    if (isNew < 1) {
      const last = this.before(lastFrames);
      echo = last + (echo - last) * isNew;
    }
    this.withoutHighs = settle(this.withoutHighs + brightness * (echo - this.withoutHighs));
    this.lows = settle(this.lows + LOW_CUT_SHARE * (this.withoutHighs - this.lows));
    return this.withoutHighs - this.lows;
  }

  write(sample: number): void {
    this.buffer[this.position] = settle(sample);
    this.position = this.position + 1 === this.buffer.length ? 0 : this.position + 1;
  }

  reset(): void {
    this.buffer.fill(0);
    this.withoutHighs = 0;
    this.lows = 0;
  }

  private before(frames: number): number {
    const at = this.position - frames;
    return this.buffer[at < 0 ? at + this.buffer.length : at];
  }
}

/** How long it takes the first echo to come back until it cannot be heard. */
function repeatFrames(values: ParamValues): number {
  const feedback = Number(values.feedback) / 100;
  const repeats = feedback > 0 ? Math.ceil(FADED_DB / (-20 * Math.log10(feedback))) : 0;
  return framesOf(values) * repeats;
}

function framesOf(values: ParamValues): number {
  return Math.round(Number(values.timeMs) * FRAMES_PER_MS);
}

/** How far a simple filter for this frequency goes towards its input with every frame. */
function shareAt(hz: number): number {
  return 1 - Math.exp((-2 * Math.PI * hz) / SAMPLE_RATE);
}
