import type { AudioBlock } from "../audio";
import { createBlock } from "../audio";
import { toGain } from "../decibels";
import type { ModuleDefinition, ModuleProcessor, ProcessContext } from "../module";
import { percent, resolveParams, type ParamSpec, type ParamValues } from "../params";
import type { PresetModule } from "../preset";
import { SmoothedValue } from "../smoothing";
import type { VoiceAnalysis } from "../voice/analysis";
import { followsKey, harmonyNotes, INTERVALS, type Interval } from "./harmony";
import { chooseNotes, KEY_LABELS, KEY_NAMES, toHz, toNote, type SongKey } from "./melody";
import {
  SHIFTER_LATENCY_FRAMES,
  SHIFTER_TAIL_FRAMES,
  Singer,
  TakeWindow,
  type SingerSettings,
} from "./pulse-shifter";
import { Buzz, buzzTailFrames, robotNote, unsungGainFor } from "./robot";
import { slowMovement } from "./slow-movement";
import { tuneCurve } from "./tune-curve";

/** Stands for "no key": every note goes to the nearest semitone. */
export const NEAREST = "nearest";
/** The robot's note goes with the key of the song. */
const ROOT_OF_KEY = "key";

/**
 * Nobody sings exactly together. If the harmonies did, every consonant would come three times as
 * loud, so they are later than the lead and hold their consonants back.
 */
const HARMONIES = [
  { name: "harmony1", lateFrames: 720 },
  { name: "harmony2", lateFrames: 1_200 },
] as const;
const HARMONY_CONSONANTS = 0.35;
const FADE_FRAMES = 960;

const keyLabels = Object.fromEntries(KEY_NAMES.map((name, root) => [name, KEY_LABELS[root]]));

/**
 * Brings a voice in tune, moves it up or down, changes how large the singer sounds, and lets the
 * singer be joined by two others. Or it turns the singer into a robot, which knows only one note.
 */
export const pitchEffect: ModuleDefinition = {
  type: "pitch",
  name: "Pitch",
  stage: "voice",
  params: {
    speedMs: {
      kind: "number",
      label: "Speed",
      group: "Tune",
      min: 0,
      max: 400,
      default: 80,
      unit: "ms",
      step: 1,
      idleWhen: { robot: true },
    },
    amount: { ...percent("Amount", 100, "Tune"), idleWhen: { robot: true } },
    keepVibrato: { ...percent("Keep vibrato", 0, "Tune"), idleWhen: { robot: true } },
    root: {
      kind: "choice",
      label: "Key",
      group: "Tune",
      options: [NEAREST, ...KEY_NAMES],
      default: NEAREST,
      isFromSong: true,
    },
    scale: {
      kind: "choice",
      label: "Scale",
      group: "Tune",
      options: ["major", "minor"],
      default: "major",
      isFromSong: true,
    },
    tuningCents: {
      kind: "number",
      label: "Tuning",
      group: "Tune",
      min: -100,
      max: 100,
      default: 0,
      unit: "cents",
      step: 1,
      isFromSong: true,
    },
    shift: semitonesParam("Pitch", 1),
    formant: semitonesParam("Tone", 0.5),
    harmony1: intervalParam("Harmony 1"),
    harmony1Db: { ...levelParam("Harmony 1 level"), idleWhen: { harmony1: "off" } },
    harmony1Side: { ...sideParam("Harmony 1 side", -60), idleWhen: { harmony1: "off" } },
    harmony2: intervalParam("Harmony 2"),
    harmony2Db: { ...levelParam("Harmony 2 level"), idleWhen: { harmony2: "off" } },
    harmony2Side: { ...sideParam("Harmony 2 side", 60), idleWhen: { harmony2: "off" } },
    robot: { kind: "switch", label: "Robot voice", group: "Robot", default: false },
    robotNote: {
      kind: "choice",
      label: "Note",
      group: "Robot",
      options: [ROOT_OF_KEY, ...KEY_NAMES],
      default: ROOT_OF_KEY,
      optionLabels: { [ROOT_OF_KEY]: "The song's key", ...keyLabels },
      idleWhen: { robot: false },
    },
    buzz: { ...percent("Buzz", 60, "Robot"), idleWhen: { robot: false } },
  },
  output: (values) => (lateness(values) > 0 ? "stereo" : "same"),
  latencyFrames: () => SHIFTER_LATENCY_FRAMES,
  tailFrames: (values) =>
    SHIFTER_TAIL_FRAMES + lateness(values) + buzzTailFrames(buzzOf(values), Number(values.shift)),
  create: (context) => new PitchEffect(context),
};

function semitonesParam(label: string, step: number): ParamSpec {
  const range = { min: -12, max: 12, default: 0, unit: "semitones", step } as const;
  return { kind: "number", label, group: "Voice", ...range };
}

function intervalParam(label: string): ParamSpec {
  const optionLabels = Object.fromEntries(
    INTERVALS.map((interval) => [interval, interval[0].toUpperCase() + interval.slice(1)]),
  );
  return {
    kind: "choice",
    label,
    group: "Harmony",
    options: INTERVALS,
    default: "off",
    optionLabels,
  };
}

function levelParam(label: string): ParamSpec {
  const range = { min: -24, max: 0, default: -6, unit: "dB", step: 0.5 } as const;
  return { kind: "number", label, group: "Harmony", ...range };
}

function sideParam(label: string, side: number): ParamSpec {
  const range = { min: -100, max: 100, default: side, unit: "%", step: 1 } as const;
  return { kind: "number", label, group: "Harmony", ends: ["left", "right"], ...range };
}

/** How late the last voice is. 0 without harmonies. */
function lateness(values: ParamValues): number {
  return Math.max(
    0,
    ...HARMONIES.map(({ name, lateFrames }) => (values[name] === "off" ? 0 : lateFrames)),
  );
}

/** From 0 to 1. Only a robot buzzes. */
function buzzOf({ robot, buzz }: ParamValues): number {
  return robot === true ? Number(buzz) / 100 : 0;
}

class PitchEffect implements ModuleProcessor {
  private readonly voice: VoiceAnalysis;
  private readonly take: TakeWindow;
  private readonly lead: Singer;
  private readonly buzz: Buzz;
  private readonly harmonies: readonly HarmonyVoice[];
  private values: ParamValues = {};
  /** What was sung, as if the notes of the song were at concert pitch. */
  private pitch: Float32Array;
  /** The melody that the singer most likely meant, or the one note of a robot. */
  private notes: Uint8Array = new Uint8Array(0);
  private robotNote = 0;
  /** How the voice swings around its slow movement, in semitones. Null until somebody asks. */
  private vibrato: Float32Array | null = null;

  constructor({ inputChannels, maxFrames, voice }: ProcessContext) {
    this.pitch = voice.pitch;
    this.voice = voice;
    this.take = new TakeWindow(inputChannels, maxFrames);
    this.lead = new Singer(this.take, voice);
    this.buzz = new Buzz(inputChannels);
    this.harmonies = HARMONIES.map(() => new HarmonyVoice(this.take, voice));
  }

  setParams(values: ParamValues): void {
    const hasChanged = (...names: string[]) =>
      names.some((name) => values[name] !== this.values[name]);
    const isRobot = values.robot === true;
    const hasNewNotes = hasChanged("root", "scale", "tuningCents", "robot", "robotNote");
    const isNewMelody = hasNewNotes || hasChanged("speedMs", "keepVibrato", "shift", "formant");
    const key = keyOf(values);
    if (hasNewNotes) {
      this.pitch = transposed(this.voice.pitch, -Number(values.tuningCents));
      const { pitch } = this;
      this.robotNote = robotNote(pitch, String(values.robotNote), key);
      this.notes = isRobot
        ? Uint8Array.from(pitch, (hz) => (hz > 0 ? this.robotNote : 0))
        : chooseNotes(pitch, key);
      this.vibrato = null;
    }
    if (isNewMelody || hasChanged("amount", "buzz")) {
      const amount = isRobot ? 1 : Number(values.amount) / 100;
      this.lead.set({
        curve: this.curveTo(this.notes, amount, values),
        formant: Number(values.formant),
        lateFrames: 0,
        unsungGain: unsungGainFor(buzzOf(values)),
      });
      const tone = this.robotNote + Number(values.shift) + Number(values.tuningCents) / 100;
      this.buzz.set(toHz(tone), buzzOf(values));
    }
    HARMONIES.forEach(({ name, lateFrames }, index) => {
      const harmony = this.harmonies[index];
      const interval = values[name] as Interval;
      if (interval !== "off" && (isNewMelody || hasChanged(name))) {
        harmony.set({
          curve: this.curveTo(harmonyNotes(this.notes, interval, key), 1, values),
          formant: Number(values.formant),
          lateFrames,
          unsungGain: HARMONY_CONSONANTS,
        });
      }
      const gain = interval === "off" ? 0 : toGain(Number(values[`${name}Db`]));
      harmony.setLevel(gain, Number(values[`${name}Side`]) / 100);
    });
    this.values = values;
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    this.take.add(input, frames);
    this.lead.sing(output, frames);
    this.buzz.process(output, frames);
    if (output.length > input.length) copyChannel(output[0], output[1], frames);
    for (const harmony of this.harmonies) harmony.addTo(output, frames);
  }

  reset(frame: number): void {
    this.take.reset(frame);
    this.lead.reset(frame);
    this.buzz.reset();
    for (const harmony of this.harmonies) harmony.reset(frame);
  }

  private curveTo(notes: Uint8Array, amount: number, values: ParamValues): Float32Array {
    const speedMs = values.robot === true ? 0 : Number(values.speedMs);
    const shift = Number(values.shift);
    const swing = this.vibratoToKeep(values);
    return tuneCurve(this.pitch, notes, { speedMs, amount, swing }).map((move) => move + shift);
  }

  private vibratoToKeep({ robot, keepVibrato }: ParamValues): Float32Array | undefined {
    const kept = robot === true ? 0 : Number(keepVibrato) / 100;
    if (kept === 0) return undefined;
    this.vibrato ??= vibratoOf(this.pitch, this.notes);
    return this.vibrato.map((semitones) => semitones * kept);
  }
}

/** A singer beside the lead, with a level and a place between left and right. */
class HarmonyVoice {
  private readonly singer: Singer;
  private readonly sound: AudioBlock;
  private readonly left = new SmoothedValue(0, FADE_FRAMES);
  private readonly right = new SmoothedValue(0, FADE_FRAMES);

  constructor(take: TakeWindow, voice: VoiceAnalysis) {
    this.singer = new Singer(take, voice);
    this.sound = createBlock(take.channels.length, take.maxFrames);
  }

  set(settings: SingerSettings): void {
    this.singer.set(settings);
  }

  /** `side` goes from -1 to 1. Wherever it is, the voice stays as loud. */
  setLevel(gain: number, side: number): void {
    if (this.isSilent && gain > 0) this.singer.joinIn();
    const angle = ((side + 1) * Math.PI) / 4;
    this.left.setTarget(gain * Math.SQRT2 * Math.cos(angle));
    this.right.setTarget(gain * Math.SQRT2 * Math.sin(angle));
  }

  /** Adds this voice to both sides. */
  addTo(output: AudioBlock, frames: number): void {
    if (this.isSilent) return;
    const { sound, left, right } = this;
    this.singer.sing(sound, frames);
    const other = sound[sound.length - 1];
    for (let i = 0; i < frames; i++) {
      output[0][i] += left.next() * sound[0][i];
      output[1][i] += right.next() * other[i];
    }
  }

  reset(frame: number): void {
    this.left.snap();
    this.right.snap();
    this.singer.reset(frame);
  }

  private get isSilent(): boolean {
    const { left, right } = this;
    return left.settled && right.settled && left.value === 0 && right.value === 0;
  }
}

function copyChannel(from: Float32Array, to: Float32Array, frames: number): void {
  for (let i = 0; i < frames; i++) to[i] = from[i];
}

function vibratoOf(pitch: Float32Array, notes: Uint8Array): Float32Array {
  const slow = slowMovement(pitch, notes);
  return slow.map((middle, hop) => (notes[hop] > 0 ? toNote(pitch[hop]) - notes[hop] - middle : 0));
}

function transposed(pitch: Float32Array, cents: number): Float32Array {
  return cents === 0 ? pitch : pitch.map((hz) => hz * 2 ** (cents / 1_200));
}

function keyOf({ root, scale }: ParamValues): SongKey | null {
  if (root === NEAREST) return null;
  return { root: KEY_NAMES.indexOf(String(root)), scale: scale === "minor" ? "minor" : "major" };
}

/** What the key of a song is good for: nothing, the notes that are sung, or also harmonies. */
export type KeyUse = "none" | "notes" | "harmony";

/** What these effects use the key of the song for. */
export function songKeyUse(modules: readonly PresetModule[]): KeyUse {
  const uses = modules
    .filter(({ type, bypass }) => type === pitchEffect.type && !bypass)
    .map(({ params }) => keyUseOf(resolveParams(pitchEffect.params, params)));
  return uses.find((use) => use === "harmony") ?? uses.find((use) => use === "notes") ?? "none";
}

function keyUseOf(values: ParamValues): KeyUse {
  const intervals = HARMONIES.map(({ name }) => values[name] as Interval);
  if (intervals.some(followsKey)) return "harmony";
  if (values.robot === true) return values.robotNote === ROOT_OF_KEY ? "notes" : "none";
  // Even without tuning, an octave sings the notes that were most likely meant.
  const singsAlong = intervals.some((interval) => interval !== "off");
  return singsAlong || Number(values.amount) > 0 ? "notes" : "none";
}
