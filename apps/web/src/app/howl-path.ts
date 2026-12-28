/** Outlines one long howl: it swells, wavers and trails off. Used as the landing page's picture. */
export function howlPath({ width, height }: { width: number; height: number }): string {
  const steps = 160;
  const half = Array.from({ length: steps + 1 }, (_, index) => {
    const time = index / steps;
    const swell = Math.sin(Math.PI * time ** 0.7) ** 2.2;
    const waver = 0.72 + 0.28 * Math.cos(time * 58) * (0.35 + time);
    return { x: time * width, y: 1 + swell * waver * (height / 2 - 8) };
  });
  const middle = height / 2;
  const top = half.map(({ x, y }) => `${x.toFixed(1)} ${(middle - y).toFixed(1)}`);
  const bottom = half.map(({ x, y }) => `${x.toFixed(1)} ${(middle + y).toFixed(1)}`);
  return `M${[...top, ...bottom.reverse()].join("L")}Z`;
}
