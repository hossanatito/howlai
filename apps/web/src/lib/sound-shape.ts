import {
  effects,
  resolveParams,
  type Modules,
  type ParamValue,
  type ParamValues,
} from "@howlsai/engine";

interface Box {
  readonly width: number;
  readonly height: number;
}

/** What a sound does to the picture. Times are fractions of the width. */
interface Look {
  readonly waves: number;
  /** How tall it is, from 0 to 1. */
  readonly size: number;
  /** From 0, which leaves the waves round, to 1, which makes them steps. */
  readonly snap: number;
  /** How much the quiet parts come up, from 0 to 1. */
  readonly density: number;
  readonly isRobot: boolean;
  /** From 0 to 1, for a voice that is driven hard. */
  readonly grit: number;
  readonly isLoFi: boolean;
  readonly echo: { readonly level: number; readonly gap: number };
  /** How much room there is around the voice, from 0 to 1. */
  readonly room: number;
}

const POINTS = 220;
/** Where the howl itself ends, which leaves space for what rings on. */
const END = 0.86;
const LINE = 0.6;
const ROBOT_BLOCKS = 26;

/** How much of the height a voice takes up, and how much of that lies over the next voice. */
const LEAD_SHARE = 0.42;
const HARMONY_SHARE = 0.3;
const OVERLAP = 0.05;
const FILLED = 0.92;
/** The second singer comes in a little late, and the third a little later. */
const LATE = 0.035;

/**
 * Draws one long howl the way these effects leave it, as a closed SVG path for every voice. The first
 * path is the singer. The same effects always give the same picture.
 */
export function soundShape(modules: Modules, { width, height }: Box): string[] {
  const look = lookOf(modules);
  const voices = [{ share: LEAD_SHARE, isAbove: false }, ...harmoniesOf(modules)];
  // From high to low. The singer stays between those above and those below.
  const above = voices.filter(({ isAbove }) => isAbove);
  const stack = [...above, voices[0], ...voices.slice(1).filter(({ isAbove }) => !isAbove)];
  const total = stack.reduce((sum, { share }) => sum + share - OVERLAP, OVERLAP);
  const scale = (FILLED / total) * height;

  let edge = ((1 - FILLED) / 2) * height;
  const middles = new Map(
    stack.map((voice) => {
      const middle = edge + (voice.share / 2) * scale;
      edge += (voice.share - OVERLAP) * scale;
      return [voice, middle];
    }),
  );
  return voices.map((voice, index) => {
    const middle = middles.get(voice) ?? height / 2;
    const reach = (voice.share / 2) * scale * look.size;
    const heights = Array.from({ length: POINTS }, (_, i) => {
      const time = i / (POINTS - 1);
      const fadeOut = Math.min(1, (1 - time) * 14);
      return Math.max(LINE, reach * soundAt(time - index * LATE, look) * fadeOut);
    });
    return outline(heights, middle, width);
  });
}

function outline(heights: readonly number[], middle: number, width: number): string {
  const side = (direction: -1 | 1) =>
    heights.map((height, i) => {
      const x = (i / (heights.length - 1)) * width;
      return `${x.toFixed(1)} ${(middle + direction * height).toFixed(1)}`;
    });
  return `M${[...side(-1), ...side(1).reverse()].join("L")}Z`;
}

/** How loud it is at a moment, from 0 to 1, with everything that rings on. */
function soundAt(time: number, look: Look): number {
  const { level, gap } = look.echo;
  const echoes = [1, 2].map((n) => level * 0.55 ** (n - 1) * howlAt(time - n * gap, look));
  return Math.max(howlAt(time, look), ...echoes, roomAt(time, look));
}

/** What is left in the room of everything before this moment. */
function roomAt(time: number, look: Look): number {
  const { room } = look;
  if (room === 0) return 0;
  const left = Array.from({ length: 12 }, (_, i) => {
    const ago = (i + 1) * 0.035;
    return howlAt(time - ago, look) * Math.exp(-ago * (5.5 - 3 * room));
  });
  return Math.min(1, 0.35 + room) * Math.max(...left);
}

/** The howl itself: it swells, wavers and trails off. */
function howlAt(time: number, look: Look): number {
  const { waves, snap, density, isRobot, grit, isLoFi } = look;
  const block = Math.floor(time * ROBOT_BLOCKS);
  const at = isRobot ? (block + 0.5) / ROBOT_BLOCKS : time;
  if (time <= 0 || at >= END) return 0;

  const swell = Math.sin(Math.PI * (at / END) ** 0.7) ** (2.2 - 1.3 * density);
  const wave = Math.cos(2 * Math.PI * waves * at);
  const steps = Math.sign(wave) * Math.abs(wave) ** (1 - 0.88 * snap ** 3);
  const wavering = 1 - (0.45 * (0.35 + at) * (1 - steps)) / 2;
  const chopping = block % 2 === 0 ? 1 : 0.42;
  const sung = swell * (isRobot ? chopping : wavering);
  const worn = isLoFi ? (Math.round(sung * 14) / 14) * (1 + 0.12 * Math.sin(190 * time)) : sung;
  return Math.min(1, worn * (1 + 0.14 * grit * Math.sin(260 * time)));
}

function lookOf(modules: Modules): Look {
  const pitch = settingsOf(modules, "pitch");
  const eq = settingsOf(modules, "eq");
  const compressor = settingsOf(modules, "compressor");
  const saturation = settingsOf(modules, "saturation");
  const delay = settingsOf(modules, "delay");
  const reverb = settingsOf(modules, "reverb");

  const shift = Number(pitch?.shift ?? 0);
  const isRobot = pitch?.robot === true;
  const isThin = Number(eq?.lowCutHz ?? 0) > 250;
  return {
    waves: 8 * 2 ** (shift / 14),
    size: 0.74 * 2 ** (-shift / 30) * (isThin ? 0.45 : 1),
    snap: pitch ? (Number(pitch.amount) / 100) * (1 - Number(pitch.speedMs) / 400) : 0,
    density: compressor ? Math.min(1, Number(compressor.ratio) / 6) : 0,
    isRobot,
    grit: saturation ? (Number(saturation.drive) / 24) * (Number(saturation.mix) / 100) * 2 : 0,
    isLoFi: settingsOf(modules, "lo-fi") !== null,
    echo: {
      level: delay ? Math.min(0.6, Number(delay.mix) / 40) : 0,
      gap: 0.05 + 0.28 * (Number(delay?.timeMs ?? 0) / 1_000),
    },
    room: reverb ? (Number(reverb.mix) / 100) * Math.min(1, Number(reverb.seconds) / 3) : 0,
  };
}

function harmoniesOf(modules: Modules): { share: number; isAbove: boolean }[] {
  const pitch = settingsOf(modules, "pitch");
  if (!pitch) return [];
  return [pitch.harmony1, pitch.harmony2]
    .filter((interval) => interval !== "off")
    .map((interval) => ({ share: HARMONY_SHARE, isAbove: isAbove(interval) }));
}

const isAbove = (interval: ParamValue) => String(interval).endsWith("above");

/** All settings of an effect, or null if it is not there or off. */
function settingsOf(modules: Modules, type: string): ParamValues | null {
  const effect = modules.find((module) => module.type === type);
  const definition = effects.get(type);
  if (!effect || effect.bypass || !definition) return null;
  return resolveParams(definition.params, effect.params);
}
