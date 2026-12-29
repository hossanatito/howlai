import {
  KEY_NAMES,
  SAMPLE_RATE,
  SCALES,
  VOICE_HOP_FRAMES,
  type Singing,
  type SongKey,
  type SungNote,
} from "@howlsai/engine";
import { prepareCanvas, strokeTube } from "../../lib/tube";
import type { Stretch } from "./position-slider";

const VIEW_FRAMES = 10 * SAMPLE_RATE;
/** What was just heard stays in view for this long. */
const PAST_FRAMES = 3 * SAMPLE_RATE;
const MIN_ROWS = 12;
/** The middle of the piano, for a take without a note. */
const MIDDLE_C = 60;

/** A name needs this much, or it runs into the next one. */
const NAME_PX = 14;
const MARK_PX = 10;
const GAP_PX = 3;
/** Where a note is off by hardly more than a hair, the block still has to be seen. */
const MIN_BLOCK_PX = 2;

/**
 * The frames in view. The song moves under the playhead, except at both ends, or turns pages for
 * whoever wants less movement.
 */
export function viewAround(position: number, length: number, isPaged: boolean): Stretch {
  const lastPage = Math.max(0, Math.ceil(length / VIEW_FRAMES) - 1);
  const from = isPaged
    ? Math.min(lastPage, Math.floor(position / VIEW_FRAMES)) * VIEW_FRAMES
    : Math.min(Math.max(0, position - PAST_FRAMES), Math.max(0, length - VIEW_FRAMES));
  return { from, to: from + VIEW_FRAMES };
}

export interface Rows {
  /** The lowest and the highest note in view. */
  readonly low: number;
  readonly high: number;
  /** The notes that get a name. */
  readonly named: readonly number[];
}

/** One row for each semitone, from below the lowest note of the take to above the highest. */
export function rowsFor({ line, notes }: Singing, key: SongKey | null, height: number): Rows {
  const spoken = () =>
    Array.from(
      line.filter((note) => note > 0),
      Math.round,
    );
  const sung = notes.length > 0 ? notes.map(({ note }) => note) : spoken();
  const lowest = sung.reduce((low, note) => Math.min(low, note), sung[0] ?? MIDDLE_C) - 1;
  const highest = sung.reduce((high, note) => Math.max(high, note), sung[0] ?? MIDDLE_C) + 1;
  const missing = Math.max(0, MIN_ROWS - (highest - lowest + 1));
  const low = lowest - Math.floor(missing / 2);
  const high = highest + Math.ceil(missing / 2);
  const steps = namedSteps(key, height / (high - low + 1));
  return { low, high, named: notesOn(steps, key, low, high) };
}

/** The steps above the root of the key that have room for a name: all, those of its chord, or none. */
function namedSteps(key: SongKey | null, rowPx: number): readonly number[] {
  if (rowPx >= NAME_PX) return stepsOf(key);
  const third = key?.scale === "minor" ? 3 : 4;
  return rowPx >= NAME_PX / 2 ? [0, third, 7] : [0];
}

function stepsOf(key: SongKey | null): readonly number[] {
  return key ? SCALES[key.scale] : KEY_NAMES.map((_, step) => step);
}

function notesOn(
  steps: readonly number[],
  key: SongKey | null,
  low: number,
  high: number,
): number[] {
  return Array.from({ length: high - low + 1 }, (_, row) => low + row).filter((note) =>
    steps.includes((note + 12 - (key?.root ?? 0)) % 12),
  );
}

export interface PitchPictureProps {
  readonly singing: Singing;
  readonly key: SongKey | null;
  /** Where the vocal starts in the song. */
  readonly vocalStart: number;
  readonly stretch: Stretch;
}

/** Draws the notes of a take as blocks, the voice as a line through them, and what was off. */
export function drawPitch(canvas: HTMLCanvasElement, view: PitchPictureProps): void {
  const surface = prepareCanvas(canvas);
  if (!surface) return;
  const { context, width, height, colors } = surface;
  const { singing, key, vocalStart, stretch } = view;
  const { low, high, named } = rowsFor(singing, key, height);
  const rowPx = height / (high - low + 1);
  const pxPerFrame = width / (stretch.to - stretch.from);
  const xAt = (vocalFrame: number) => (vocalStart + vocalFrame - stretch.from) * pxPerFrame;
  const yAt = (note: number) => (high - note + 0.5) * rowPx;

  context.fillStyle = colors.line;
  // Without a key, a line for every semitone would only be in the way.
  for (const note of key ? notesOn(SCALES[key.scale], key, low, high) : named) {
    context.fillRect(0, yAt(note) - 0.5, width, 1);
  }

  const inView = singing.notes.filter(
    ({ startFrame, endFrame }) => xAt(endFrame) >= 0 && xAt(startFrame) <= width,
  );
  context.fillStyle = colors.quietText;
  context.globalAlpha = 0.28;
  const blockPx = Math.max(MIN_BLOCK_PX, rowPx - 2);
  for (const { startFrame, endFrame, note } of inView) {
    const [left, right] = [xAt(startFrame), xAt(endFrame)];
    context.beginPath();
    context.roundRect(left, yAt(note) - blockPx / 2, right - left, blockPx, 3);
    context.fill();
  }
  context.globalAlpha = 1;

  strokeTube(context, voiceLine(singing.line, { width, xAt, yAt }), {
    color: colors.voice,
    glows: true,
  });

  context.fillStyle = colors.text;
  for (const note of inView) drawMark(context, note, singing.line, { rowPx, height, xAt, yAt });

  context.font = `600 12px ${getComputedStyle(canvas).fontFamily}`;
  context.textBaseline = "middle";
  // So that a name can be read on top of a note.
  context.strokeStyle = colors.background;
  context.lineWidth = 4;
  context.lineJoin = "round";
  context.fillStyle = colors.quietText;
  for (const note of named) {
    const name = KEY_NAMES[note % 12];
    context.strokeText(name, 8, yAt(note));
    context.fillText(name, 8, yAt(note));
  }
}

interface Places {
  readonly xAt: (vocalFrame: number) => number;
  readonly yAt: (note: number) => number;
}

function voiceLine(
  line: Float32Array,
  { width, xAt, yAt }: Places & { readonly width: number },
): Path2D {
  const path = new Path2D();
  const pxPerHop = xAt(VOICE_HOP_FRAMES) - xAt(0);
  // More than one point for every pixel would only take longer.
  const step = Math.max(1, Math.floor(1 / pxPerHop));
  const first = Math.max(0, Math.floor(-xAt(0) / pxPerHop / step) * step);
  let isSinging = false;
  for (let hop = first; hop < line.length; hop += step) {
    const x = xAt(hop * VOICE_HOP_FRAMES);
    if (x > width + step * pxPerHop) break;
    const note = line[hop];
    if (note > 0 && isSinging) path.lineTo(x, yAt(note));
    else if (note > 0) path.moveTo(x, yAt(note));
    isSinging = note > 0;
  }
  return path;
}

/** Points down under a flat note, and up above a sharp one. */
function drawMark(
  context: CanvasRenderingContext2D,
  { note, miss }: SungNote,
  line: Float32Array,
  { rowPx, height, xAt, yAt }: Places & { readonly rowPx: number; readonly height: number },
): void {
  if (!miss) return;
  const x = (xAt(miss.startFrame) + xAt(miss.endFrame)) / 2;
  const down = miss.cents < 0 ? 1 : -1;
  const sung = line.subarray(miss.startFrame / VOICE_HOP_FRAMES, miss.endFrame / VOICE_HOP_FRAMES);
  // Clear of the note and of the voice.
  const furthest = sung.reduce(
    (most, value) => (value > 0 ? Math.max(most, down * yAt(value)) : most),
    down * yAt(note) + rowPx / 2,
  );
  const beside = down * furthest + down * GAP_PX;
  // Next to the lowest and the highest note there can be too little room.
  const base = down > 0 ? Math.min(beside, height - MARK_PX) : Math.max(beside, MARK_PX);
  context.beginPath();
  context.moveTo(x - MARK_PX / 2, base);
  context.lineTo(x + MARK_PX / 2, base);
  context.lineTo(x, base + down * MARK_PX);
  context.fill();
}
