import { describe, expect, it, vi } from "vitest";
import {
  amplitudeAt,
  arraySource,
  describeModuleContract,
  drain,
  loudnessOf,
  noise,
  powerDb,
  renderSong,
  runEffect,
  sing,
  testGain,
  toneDifferenceDb,
  use,
} from "../../testing";
import { createBlock } from "../audio";
import { createRegistry } from "../module";
import type { ParamValues } from "../params";
import { createRenderer, type Renderer } from "../renderer";
import { studyVoice } from "../voice/study";
import { pitchEffect, songKeyUse } from "./pitch-effect";
import { robotNote } from "./robot";
import { slowMovement } from "./slow-movement";

// Only to count how often it is asked for.
vi.mock("./slow-movement", async (load) => {
  const actual = await load<typeof import("./slow-movement")>();
  return { ...actual, slowMovement: vi.fn(actual.slowMovement) };
});

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const cents = (a: number, b: number) => 1_200 * Math.log2(a / b);
const inC = { root: "C", scale: "major" };

const open = (audio: Float32Array, params: ParamValues) =>
  createRenderer({
    vocal: arraySource(audio),
    voice: drain(studyVoice(arraySource(audio))),
    beat: null,
    mix: {
      vocalOffsetFrames: 0,
      beatGainDb: 0,
      beatMuted: false,
      duckDb: 0,
      vocalTrimDb: 0,
      vocalTone: null,
    },
    modules: [use("pitch", params)],
    registry: createRegistry([pitchEffect]),
    mode: "mix",
    levels: null,
    vocalPeaks: null,
  });

function play(renderer: Renderer, frames: number): Float32Array {
  const output = createBlock(1, frames);
  renderer.render(output, frames);
  return output[0];
}

const tune = async (audio: Float32Array, params: ParamValues) =>
  play(await open(audio, params), audio.length);

/** The period around a frame, found by comparing just two neighbouring periods. */
function periodAt(audio: Float32Array, frame: number, guess: number): number {
  const likeness = (lag: number) => {
    let [product, a, b] = [0, 0, 0];
    for (let i = frame; i < frame + guess; i++) {
      product += audio[i] * audio[i + lag];
      a += audio[i] ** 2;
      b += audio[i + lag] ** 2;
    }
    return product / Math.sqrt(a * b);
  };
  let best = Math.round(guess * 0.85);
  for (let lag = best; lag < guess * 1.15; lag++) if (likeness(lag) > likeness(best)) best = lag;
  const [before, here, after] = [likeness(best - 1), likeness(best), likeness(best + 1)];
  return best + (0.5 * (before - after)) / (before - 2 * here + after);
}

describeModuleContract(pitchEffect, [
  { speedMs: 0 },
  { speedMs: 400, amount: 50, root: "A", scale: "minor" },
]);
describeModuleContract(pitchEffect, [
  { harmony1: "third above", harmony2: "sixth below" },
  { shift: 12, harmony1: "octave above", harmony1Side: 100, harmony1Db: 0 },
]);
describeModuleContract(pitchEffect, [
  { robot: true, buzz: 100 },
  { robot: true, buzz: 0, harmony1: "third above" },
]);
// To move the tone of what is not sung, its copies are scattered, and a single sample with them.
describeModuleContract(
  pitchEffect,
  [
    { shift: 12, formant: 12 },
    { shift: -12, formant: -12 },
    { amount: 0, formant: 6 },
  ],
  { peakWithinFrames: 360 },
);

describe("tuning", () => {
  it("changes nothing when there is nothing to correct", async () => {
    const audio = sing(new Float32Array(300).fill(hz(60.4)), { breath: 0.01 });
    expect(await tune(audio, { speedMs: 0, amount: 0 })).toEqual(audio);
  });

  it("leaves noise and silence exactly as they were", async () => {
    const audio = new Float32Array(60_000);
    audio.set(noise(40_000), 10_000);
    expect(await tune(audio, { speedMs: 0, ...inC })).toEqual(audio);
  });

  it("brings a scale that is up to 40 cents off into the key", async () => {
    const scale = [48, 50, 52, 53, 55, 57, 59, 60];
    const offsets = [0.4, -0.4, 0.3, -0.2, -0.35, 0.4, -0.3, 0.25];
    const hopsPerNote = 60;
    const pitch = Float32Array.from({ length: scale.length * hopsPerNote }, (_, hop) => {
      const index = Math.floor(hop / hopsPerNote);
      return hz(scale[index] + offsets[index]);
    });
    const tuned = await tune(sing(pitch, { breath: 0.002 }), { speedMs: 0, ...inC });
    const heard = drain(studyVoice(arraySource(tuned))).pitch;
    scale.forEach((note, index) => {
      const held = heard.slice(index * hopsPerNote + 8, (index + 1) * hopsPerNote - 8).sort();
      expect(Math.abs(cents(held[held.length / 2], hz(note))), `note ${note}`).toBeLessThan(5);
    });
    heard.forEach((value, hop) => {
      const before = heard[hop - 1];
      if (value > 0 && before > 0) expect(Math.abs(cents(value, before))).toBeLessThan(700);
    });
  });

  it("arrives within 10 ms with speed 0", async () => {
    const changeHop = 100;
    const pitch = Float32Array.from({ length: 200 }, (_, hop) =>
      hop < changeHop ? hz(57.3) : hz(58.7),
    );
    const tuned = await tune(sing(pitch), { speedMs: 0, ...inC });
    const period = 48_000 / hz(59);
    const after = periodAt(tuned, changeHop * 240 + 480, period);
    expect(Math.abs(cents(period, after))).toBeLessThan(5);
  });

  it("glides slowly with a high speed", async () => {
    // A slide up from A to a sharp B, over 40 ms.
    const pitch = Float32Array.from({ length: 200 }, (_, hop) =>
      hz(57 + 2.4 * Math.min(1, Math.max(0, (hop - 96) / 8))),
    );
    const tuned = await tune(sing(pitch), { speedMs: 200 });
    const heard = drain(studyVoice(arraySource(tuned))).pitch;
    // Right after the slide it is still sharp. Half a second later it is nearly there.
    expect(cents(heard[108], hz(59))).toBeGreaterThan(25);
    expect(Math.abs(cents(heard[195], hz(59)))).toBeLessThan(8);
  });

  it("glides without a click when settings change while singing", async () => {
    const audio = sing(new Float32Array(400).fill(hz(57.4)));
    const largestStep = (signal: Float32Array) =>
      signal.reduce((max, v, i) => (i ? Math.max(max, Math.abs(v - signal[i - 1])) : 0), 0);
    const renderer = await open(audio, { amount: 0 });
    const settings: ParamValues[] = [
      { speedMs: 0 },
      { speedMs: 0, root: "F♯", scale: "minor" },
      { speedMs: 0, amount: 0 },
      { speedMs: 200, root: "C", scale: "major" },
    ];
    for (const params of settings) {
      play(renderer, 12_345);
      expect(renderer.updateModules([use("pitch", params)])).toBe(true);
      expect(largestStep(play(renderer, 6_000))).toBeLessThan(2 * largestStep(audio));
    }
  });
});

describe("keeping vibrato", () => {
  /** An A sung 30 cents too low, with a vibrato of 50 cents. */
  const swinging = sing(
    Float32Array.from({ length: 400 }, (_, hop) =>
      hz(56.7 + 0.5 * Math.sin(2 * Math.PI * 5.5 * hop * 0.005)),
    ),
    { breath: 0.002 },
  );
  const fast = { speedMs: 0, ...inC };

  /** The size and the middle of a vibrato in cents, over nine whole swings, seen from a note. */
  function vibratoIn(audio: Float32Array, note: number) {
    const heard = drain(studyVoice(arraySource(audio))).pitch.slice(36, 363);
    const off = Array.from(heard, (value) => cents(value, hz(note)));
    const middle = off.reduce((sum, value) => sum + value, 0) / off.length;
    const power = off.reduce((sum, value) => sum + (value - middle) ** 2, 0) / off.length;
    return { size: Math.sqrt(2 * power), middle };
  }

  it("lets a sung vibrato through a hard tune", async () => {
    expect(vibratoIn(await tune(swinging, fast), 57).size).toBeLessThan(5);
    const kept = vibratoIn(await tune(swinging, { ...fast, keepVibrato: 100 }), 57);
    expect(Math.abs(kept.size - 50)).toBeLessThan(5);
    expect(Math.abs(kept.middle)).toBeLessThan(5);
  });

  it("does what it always did with nothing kept", async () => {
    const before = await tune(swinging, { ...fast, speedMs: 40 });
    expect(await tune(swinging, { ...fast, speedMs: 40, keepVibrato: 0 })).toEqual(before);
  });

  it("keeps the vibrato of the harmonies as well", async () => {
    const lead = await tune(swinging, { ...fast, keepVibrato: 100 });
    const renderer = await open(swinging, {
      ...fast,
      keepVibrato: 100,
      harmony1: "octave above",
      harmony1Side: -100,
      harmony1Db: 0,
    });
    const [left] = [createBlock(2, lead.length)].map((sides) => {
      renderer.render(sides, lead.length);
      return sides[0];
    });
    const harmony = left.map((value, i) => value - lead[i]);
    expect(Math.abs(vibratoIn(harmony, 69).size - 50)).toBeLessThan(5);
  });

  it("leaves a robot on its one note", async () => {
    const robot = { ...fast, robot: true, buzz: 0 };
    const kept = await tune(swinging, { ...robot, keepVibrato: 100 });
    expect(kept).toEqual(await tune(swinging, robot));
  });

  it("studies the movement of the voice only once while the slider moves", async () => {
    const renderer = await open(swinging, fast);
    vi.mocked(slowMovement).mockClear();
    for (const keepVibrato of [0, 20, 60, 100, 0]) {
      expect(renderer.updateModules([use("pitch", { ...fast, keepVibrato })])).toBe(true);
      play(renderer, 4_800);
    }
    expect(slowMovement).toHaveBeenCalledTimes(1);
  });
});

describe("moving a voice", () => {
  /** An A with some vibrato and breath. */
  const pitch = Float32Array.from({ length: 300 }, (_, hop) =>
    hz(57 + 0.3 * Math.sin(2 * Math.PI * 5.5 * hop * 0.005)),
  );
  const voice = sing(pitch, { breath: 0.002 });

  it.each([-12, -5, 7, 12])(
    "moves the pitch by %i semitones and keeps the tone",
    async (semitones) => {
      const moved = await tune(voice, { amount: 0, shift: semitones });
      expect(centsOff(moved, pitch, semitones)).toBeLessThan(5);
      const wanted = sing(
        pitch.map((value) => value * 2 ** (semitones / 12)),
        { breath: 0.002 },
      );
      expect(toneDifferenceDb(moved, wanted)).toBeLessThan(2.5);
    },
  );

  it.each([-6, -3, 4, 6])(
    "moves the tone by %i semitones and keeps the pitch",
    async (semitones) => {
      const moved = await tune(voice, { amount: 0, formant: semitones });
      expect(centsOff(moved, pitch, 0)).toBeLessThan(5);
      const wanted = sing(pitch, { breath: 0.002, tone: semitones });
      expect(toneDifferenceDb(moved, wanted)).toBeLessThan(2.5);
      expect(toneDifferenceDb(voice, wanted)).toBeGreaterThan(4);
    },
  );

  it("moves the tone of an s without a buzz", async () => {
    const hiss = noise(480_000, 0.5, 3);
    const [moved] = await runEffect(pitchEffect, { formant: 6 }, [hiss]);
    const sound = moved.subarray(4_800);
    const likeness = (lag: number) => {
      let [product, power] = [0, 0];
      for (let i = 0; i + lag < sound.length; i++) {
        product += sound[i] * sound[i + lag];
        power += sound[i] ** 2;
      }
      return Math.abs(product / power);
    };
    const lags = Array.from({ length: 421 }, (_, i) => 60 + i);
    expect(Math.max(...lags.map(likeness))).toBeLessThan(0.05);
    // What was between 1 and 10 kHz is half an octave higher now, and just as strong.
    const higher = powerDb(sound, 1_000 * Math.SQRT2, 10_000 * Math.SQRT2);
    expect(Math.abs(higher - powerDb(hiss.subarray(4_800), 1_000, 10_000))).toBeLessThan(0.5);
  });

  it("adds a shift on top of tuning", async () => {
    const flat = new Float32Array(200).fill(hz(56.6));
    const moved = await tune(sing(flat), { speedMs: 0, shift: 7 });
    expect(centsOff(moved, new Float32Array(200).fill(hz(57)), 7)).toBeLessThan(5);
  });

  it.each([
    [39, -12],
    [79, -12],
    [83, 7],
    [84, 12],
  ])("stays clean for note %i moved by %i", async (note, shift) => {
    const audio = sing(new Float32Array(200).fill(hz(note)));
    for (const formant of [-6, 0, 6]) {
      const moved = await tune(audio, { speedMs: 0, shift, formant });
      const falseTones = outsideHarmonicsDb(moved.subarray(16_000, 28_000), hz(note + shift));
      expect(falseTones, `tone ${formant}`).toBeLessThan(-50);
    }
  });

  it("moves only the tone when no note is known", async () => {
    const [moved] = await runEffect(pitchEffect, { shift: 12, formant: 6 }, [voice]);
    const steady = moved.subarray(9_600);
    expect(Math.abs(loudnessOf([steady]) - loudnessOf([voice.subarray(9_600)]))).toBeLessThan(1);
    const brighter = powerDb(steady, 4_000, 12_000) - powerDb(steady, 200, 4_000);
    expect(brighter).toBeGreaterThan(powerDb(voice, 4_000, 12_000) - powerDb(voice, 200, 4_000));
    for (let at = 0; at + 240 <= steady.length; at += 60) {
      const part = steady.subarray(at, at + 240);
      expect(part.reduce((sum, value) => sum + value ** 2, 0) / 240).toBeGreaterThan(1e-5);
    }
  });

  it("sounds the same from the middle as from the start", async () => {
    const take = new Float32Array(72_000);
    take.set(voice.subarray(0, 24_000));
    take.set(noise(48_000, 0.2), 24_000);
    const vocal = arraySource(take);
    const song = {
      vocal,
      voice: drain(studyVoice(vocal)),
      modules: [use("pitch", { formant: 6 })],
    };
    const [whole] = await renderSong(song);
    const [part] = await renderSong({ ...song, from: 40_001 });
    expect(part).toEqual(whole.subarray(40_001));
  });

  it.each<ParamValues>([
    { shift: -12 },
    { shift: 5, formant: 3 },
    { amount: 0, shift: -7, formant: -3 },
    { harmony1: "octave below", harmony2: "third above" },
  ])("sounds the same from the middle of a long note with %j", async (params) => {
    const long = Float32Array.from({ length: 500 }, (_, hop) =>
      hop < 100 ? 0 : hz(57 + 0.4 * Math.sin(hop / 5.8)),
    );
    const vocal = arraySource(sing(long, { breath: 0.01 }));
    const song = { vocal, voice: drain(studyVoice(vocal)), modules: [use("pitch", params)] };
    const whole = await renderSong(song);
    for (const from of [60_000, 100_003]) {
      const part = await renderSong({ ...song, from, to: from + 9_600 });
      expect(part).toEqual(whole.map((channel) => channel.subarray(from, from + 9_600)));
    }
  });
});

describe("harmonies", () => {
  const steady = new Float32Array(400).fill(hz(60));
  const singer = sing(steady, { breath: 0.002 });
  const off = { harmony1: "off", harmony2: "off" };

  async function harmonise(audio: Float32Array, params: ParamValues) {
    const renderer = await open(audio, { speedMs: 0, ...inC, ...params });
    const output = createBlock(renderer.channels, audio.length);
    renderer.render(output, audio.length);
    return output;
  }

  it("needs both sides only for harmonies", async () => {
    expect(await harmonise(singer, off)).toHaveLength(1);
    expect(await harmonise(singer, { harmony1: "third above" })).toHaveLength(2);
    expect(await harmonise(singer, { harmony2: "octave below" })).toHaveLength(2);
  });

  it("counts from the tuned note", async () => {
    // 40 cents flat, and only half corrected.
    const flat = new Float32Array(400).fill(hz(59.6));
    const [left, right] = await harmonise(sing(flat, { breath: 0.002 }), {
      amount: 50,
      harmony1: "third above",
      harmony1Side: -100,
      harmony1Db: 0,
    });
    expect(centsOff(right, steady, -0.2)).toBeLessThan(5);
    const harmony = left.map((value, i) => value - right[i]);
    expect(centsOff(harmony, steady, 4)).toBeLessThan(5);
  });

  it("places each voice on its side", async () => {
    const [lead] = await harmonise(singer, off);
    const onOneSide = { harmony1: "third above", harmony1Side: -100 };
    const [left, right] = await harmonise(singer, onOneSide);
    expect(right).toEqual(lead);
    expect(left).not.toEqual(lead);
    const onBoth = { ...onOneSide, harmony2: "fifth above", harmony2Side: 100 };
    const both = await harmonise(singer, onBoth);
    expect(both[0]).toEqual(left);
    expect(
      centsOff(
        both[1].map((value, i) => value - lead[i]),
        steady,
        7,
      ),
    ).toBeLessThan(5);
  });

  it("sings as loud in the centre as on both sides together", async () => {
    const [lead] = await harmonise(singer, off);
    const power = async (harmony1Side: number) => {
      const sides = await harmonise(singer, { harmony1: "third above", harmony1Side });
      return sides.reduce(
        (sum, side) => sum + side.reduce((part, value, i) => part + (value - lead[i]) ** 2, 0),
        0,
      );
    };
    const centre = await power(0);
    for (const side of [-100, -40, 70]) {
      expect(Math.abs(10 * Math.log10((await power(side)) / centre))).toBeLessThan(0.01);
    }
  });

  it("leaves the lead as it is", async () => {
    const [lead] = await harmonise(singer, off);
    const quiet = { harmony1: "third above", harmony2: "fifth above", harmony1Db: -24 };
    const sides = await harmonise(singer, { ...quiet, harmony2Db: -24 });
    const added = lead.map((value, i) => (sides[0][i] + sides[1][i]) / 2 - value);
    expect(loudnessOf([added]) - loudnessOf([lead])).toBeLessThan(-18);
  });

  const loudest = { harmony1Db: 0, harmony2Db: 0 };

  it("does not pile up consonants", async () => {
    const click = new Float32Array(48_000);
    click.set(noise(240, 0.5), 24_000);
    const energy = (sides: readonly Float32Array[]) =>
      sides.flatMap((side) => [...side]).reduce((sum, value) => sum + value ** 2, 0) / sides.length;
    const alone = energy(await harmonise(click, off));
    const params = { ...loudest, harmony1: "third above", harmony2: "sixth below" };
    const louder = energy(await harmonise(click, { ...params, harmony1Side: 0, harmony2Side: 0 }));
    expect(10 * Math.log10(louder / alone)).toBeLessThan(2);
  });

  it("stays in the background when no note is known", async () => {
    const whisper = noise(96_000, 0.1);
    const params = { harmony1: "third above", harmony2: "sixth below" };
    const [left, right] = await harmonise(whisper, params);
    expect(loudnessOf([left, right]) - loudnessOf([whisper, whisper])).toBeLessThan(1);
  });

  it("stays clean two octaves up", async () => {
    const high = sing(new Float32Array(200).fill(hz(84)));
    const params = { shift: 12, harmony1: "octave above", harmony1Db: 0 };
    const [left] = await harmonise(high, params);
    expect(outsideHarmonicsDb(left.subarray(16_000, 28_000), hz(96))).toBeLessThan(-50);
  });

  it("changes the key and the voices without a click", async () => {
    const renderer = await open(singer, { ...inC, harmony1: "third above" });
    const play = (frames: number) => {
      const output = createBlock(2, frames);
      renderer.render(output, frames);
      return output;
    };
    const roughest = (sides: readonly Float32Array[]) =>
      Math.max(
        ...sides.map((side) =>
          side.reduce((most, v, i) => (i ? Math.max(most, Math.abs(v - side[i - 1])) : 0), 0),
        ),
      );
    play(9_600);
    const settings: ParamValues[] = [
      { root: "A", scale: "minor", harmony1: "third above" },
      { ...inC, harmony1: "sixth above", harmony2: "third below", harmony1Side: 80 },
      { ...inC, harmony1: "sixth above" },
      { root: "E♭", scale: "major", harmony1: "off", harmony2: "octave above" },
    ];
    for (const params of settings) {
      expect(renderer.updateModules([use("pitch", params)])).toBe(true);
      const change = roughest(play(9_600));
      expect(change).toBeLessThan(1.5 * roughest(play(9_600)));
    }
  });

  it("lets a voice join in at once", async () => {
    const params = { ...inC, harmony1: "third above", harmony1Side: -100 };
    const joined = { ...params, harmony2: "fifth above", harmony2Side: 100 };
    const [lead] = await harmonise(singer, off);
    const renderer = await open(singer, { speedMs: 0, ...params });
    renderer.render(createBlock(2, 24_000), 24_000);
    renderer.updateModules([use("pitch", { speedMs: 0, ...joined })]);
    const sides = createBlock(2, 2_400);
    renderer.render(sides, 2_400);

    const [, whole] = await harmonise(singer, joined);
    const power = (side: Float32Array, from: number) =>
      side
        .subarray(from, from + 1_920)
        .reduce((sum, value, i) => sum + (value - lead[24_480 + i]) ** 2, 0);
    const change = 10 * Math.log10(power(sides[1], 480) / power(whole, 24_480));
    expect(Math.abs(change)).toBeLessThan(1);
  });
});

describe("a robot", () => {
  /** Eight notes with vibrato, and a rest after each. */
  const scale = Float32Array.from({ length: 480 }, (_, hop) => {
    const note = [57, 59, 60, 62, 64, 65, 67, 69][Math.floor(hop / 60)];
    return hop % 60 >= 50 ? 0 : hz(note + 0.5 * Math.sin(2 * Math.PI * 5.5 * hop * 0.005));
  });
  const singer = sing(scale, { breath: 0.002 });
  const robotInA = { robot: true, robotNote: "A" };

  it("holds one note, whatever is sung", async () => {
    // Whatever is set for tuning.
    const params = { ...robotInA, buzz: 0, amount: 0, speedMs: 400 };
    const { pitch } = drain(studyVoice(arraySource(await tune(singer, params))));
    const note = hz(57);
    const steady = Array.from(pitch.entries()).filter(([hop]) => hop % 60 >= 4 && hop % 60 < 46);
    const octave = Math.round(cents(steady[0][1], note) / 1_200) * 1_200;
    for (const [hop, heard] of steady) {
      expect(Math.abs(cents(heard, note) - octave), `hop ${hop}`).toBeLessThan(5);
    }
  });

  it("gives an s the note of the robot", async () => {
    const hiss = noise(96_000, 0.3);
    const output = await tune(hiss, { robot: true, robotNote: "G", buzz: 100 });
    // Whole periods of all the tones that are compared.
    const heard = output.subarray(48_000, 67_200);
    const root = hz(robotNote(new Float32Array(0), "G", null));
    let near = 0;
    let all = 0;
    for (let at = 0; at <= 4_000; at += 2.5) {
      const power = amplitudeAt(at, heard) ** 2;
      all += power;
      if (Math.abs(at - Math.round(at / root) * root) <= 10 && at > 10) near += power;
    }
    expect(near / all).toBeGreaterThan(0.8);
  });

  it.each([0, 60, 100])("is about as loud as the take with a buzz of %i", async (buzz) => {
    // Further away, the harmonics of a voice meet other resonances, which makes a difference too.
    const nearby = scale.map((value, hop) => (value ? hz(56 + (Math.floor(hop / 60) % 4)) : 0));
    for (const breath of [0.002, 0.02]) {
      const take = sing(nearby, { breath });
      const output = await tune(take, { ...robotInA, buzz });
      expect(Math.abs(loudnessOf([output]) - loudnessOf([take]))).toBeLessThan(1.5);
    }
  });

  it("sings a chord with harmonies", async () => {
    const steady = new Float32Array(400).fill(hz(58));
    const params = { ...inC, robot: true, buzz: 0, harmony1Side: -100, harmony2Side: 100 };
    const chord = { ...params, harmony1: "third above", harmony2: "fifth above" };
    const render = async (values: ParamValues) => {
      const renderer = await open(sing(steady, { breath: 0.002 }), values);
      const output = createBlock(renderer.channels, 96_000);
      renderer.render(output, 96_000);
      return output;
    };
    const [lead] = await render(params);
    const [left, right] = await render(chord);
    // C, with an E on the left and a G on the right.
    expect(centsOff(lead, steady, 2)).toBeLessThan(5);
    const [third, fifth] = [left, right].map((side) => side.map((value, i) => value - lead[i]));
    expect(centsOff(third, steady, 6)).toBeLessThan(5);
    expect(centsOff(fifth, steady, 9)).toBeLessThan(5);
  });

  it("is in the middle of its buzz after a jump", async () => {
    // The lower the note, the longer the buzz takes. This one is at 117 Hz.
    const vocal = arraySource(sing(scale.map((value) => value / 2)));
    const song = {
      vocal,
      voice: drain(studyVoice(vocal)),
      modules: [use("pitch", { robot: true, robotNote: "B♭", buzz: 100 })],
    };
    const [whole] = await renderSong(song);
    const from = 60_000;
    const [part] = await renderSong({ ...song, from, to: from + 4_800 });
    const expected = whole.subarray(from, from + 4_800);
    const power = (audio: Float32Array) => audio.reduce((sum, value) => sum + value ** 2, 0);
    const difference = part.map((value, i) => value - expected[i]);
    expect(10 * Math.log10(power(difference) / power(expected))).toBeLessThan(-25);
  });

  it("buzzes on the root when no note is known", async () => {
    const whisper = noise(96_000, 0.1);
    const output = await tune(whisper, { root: "D", scale: "minor", robot: true, buzz: 100 });
    const heard = output.subarray(48_000);
    const period = 48_000 / hz(robotNote(new Float32Array(0), "D", null));
    let [product, power] = [0, 0];
    for (let i = 0; i + 1_000 < heard.length; i++) {
      product += heard[i] * heard[i + Math.round(period)];
      power += heard[i] ** 2;
    }
    expect(product / power).toBeGreaterThan(0.6);
    expect(Math.abs(loudnessOf([heard]) - loudnessOf([whisper]))).toBeLessThan(3);
  });
});

/** How far a voice is from where it should be, in cents, in the middle of all its hops. */
function centsOff(audio: Float32Array, pitch: Float32Array, semitones: number): number {
  const heard = drain(studyVoice(arraySource(audio))).pitch;
  const off = Array.from(heard.subarray(20, 180), (value, i) =>
    Math.abs(cents(value, pitch[i + 20]) - 100 * semitones),
  ).sort((a, b) => a - b);
  return off[off.length / 2];
}

/**
 * The power of all that is not a multiple of a frequency, in dB below the whole. A tenth of a cent,
 * which nobody hears, would count as well, so the exact frequency is looked up first.
 */
function outsideHarmonicsDb(audio: Float32Array, frequency: number): number {
  const window = Float64Array.from(audio, (_, i) => Math.sin((Math.PI * i) / audio.length) ** 2);
  const weight = window.reduce((sum, value) => sum + value, 0);
  const rest = Float64Array.from(audio);
  const power = () => rest.reduce((sum, value, i) => sum + window[i] * value ** 2, 0);
  const waveAt = (hz: number) => {
    const step = (2 * Math.PI * hz) / 48_000;
    let [a, b] = [0, 0];
    rest.forEach((value, i) => {
      a += (2 * window[i] * value * Math.cos(step * i)) / weight;
      b += (2 * window[i] * value * Math.sin(step * i)) / weight;
    });
    return { a, b, step, size: Math.hypot(a, b) };
  };
  const nearby = Array.from({ length: 41 }, (_, i) => frequency * 2 ** ((i - 20) / 200 / 1_200));
  // The voice is loudest near 700 Hz, where a small difference shows better than at a low note.
  const strong = Math.ceil(700 / frequency);
  const sizes = nearby.map((hz) => waveAt(strong * hz).size);
  const exact = nearby[sizes.indexOf(Math.max(...sizes))];

  const whole = power();
  for (let harmonic = 1; harmonic * exact < 23_000; harmonic++) {
    const { a, b, step } = waveAt(harmonic * exact);
    rest.forEach((value, i) => {
      rest[i] = value - a * Math.cos(step * i) - b * Math.sin(step * i);
    });
  }
  return 10 * Math.log10(power() / whole);
}

describe("songKeyUse", () => {
  it.each([
    ["nothing at all", undefined, "none"],
    ["tuning", {}, "notes"],
    ["tuning by nothing", { amount: 0, shift: -12 }, "none"],
    ["a robot on the key", { robot: true }, "notes"],
    ["a robot on its own note", { robot: true, robotNote: "A" }, "none"],
    ["a third", { harmony1: "third above" }, "harmony"],
    ["a sixth without tuning", { amount: 0, harmony2: "sixth below" }, "harmony"],
    ["an octave", { harmony1: "octave below" }, "notes"],
    // It sings the notes that the singer most likely meant, which depends on the key.
    ["an octave without tuning", { amount: 0, harmony1: "octave below" }, "notes"],
  ])("with %s", (_, params, expected) => {
    expect(songKeyUse([use(testGain.type), ...(params ? [use("pitch", params)] : [])])).toBe(
      expected,
    );
  });

  it("does not count an effect that is switched off", () => {
    expect(songKeyUse([{ ...use("pitch"), bypass: true }])).toBe("none");
  });
});
