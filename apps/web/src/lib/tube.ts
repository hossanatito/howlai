export interface TubeStyle {
  readonly color: string;
  readonly glows: boolean;
}

/** Levels closer together than this look jagged rather than like bent glass. */
export const TUBE_STEP_PX = 3;

const GLOW_PX = 12;
const LINE_PX = 2;

/**
 * Draws levels as one glowing outline between `top` and `top + height`: a straight tube in silence
 * that opens up as it gets louder.
 */
export function drawTube(
  context: CanvasRenderingContext2D,
  levels: Float32Array,
  { top, height }: { readonly top: number; readonly height: number },
  { color, glows }: TubeStyle,
): void {
  const middle = top + height / 2;
  const reach = height / 2 - GLOW_PX;
  // Quiet singing would hardly show if height followed the level directly.
  const points = Array.from(levels, (level, index) => ({
    x: index * TUBE_STEP_PX,
    y: 1 + Math.min(1, level) ** 0.7 * reach,
  }));

  const outline = new Path2D();
  for (const { x, y } of points) outline.lineTo(x, middle - y);
  for (const { x, y } of points.toReversed()) outline.lineTo(x, middle + y);
  outline.closePath();

  context.save();
  context.globalAlpha = 0.22;
  context.fillStyle = color;
  context.fill(outline);
  context.restore();
  strokeTube(context, outline, { color, glows });
}

/** Draws the line of a tube, without what is inside. */
export function strokeTube(
  context: CanvasRenderingContext2D,
  line: Path2D,
  { color, glows }: TubeStyle,
): void {
  context.save();
  context.strokeStyle = color;
  context.lineWidth = LINE_PX;
  context.lineJoin = "round";
  if (glows) {
    context.shadowColor = color;
    context.shadowBlur = GLOW_PX * devicePixelRatio;
  }
  context.stroke(line);
  context.restore();
}

/** Matches a canvas to its size on screen and clears it. Returns null while it has no size. */
export function prepareCanvas(canvas: HTMLCanvasElement) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const context = canvas.getContext("2d");
  if (!context || width === 0 || height === 0) return null;
  const [columns, rows] = [width, height].map((size) => Math.round(size * devicePixelRatio));
  // Setting a size also gets new memory for it, which is too much for every frame.
  if (canvas.width !== columns) canvas.width = columns;
  if (canvas.height !== rows) canvas.height = rows;
  context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);
  const styles = getComputedStyle(canvas);
  return {
    context,
    width,
    height,
    colors: {
      voice: styles.getPropertyValue("--voice"),
      beat: styles.getPropertyValue("--beat"),
      text: styles.getPropertyValue("--foreground"),
      quietText: styles.getPropertyValue("--muted-foreground"),
      line: styles.getPropertyValue("--border"),
      background: styles.getPropertyValue("--surface"),
    },
  };
}
