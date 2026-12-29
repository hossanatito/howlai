const HZ = 1_000;
const PERIOD_FRAMES = 48;
/** Ten periods later, a steady tone is back where it was. */
const PERIODS = 10;
const WINDOW_FRAMES = PERIODS * PERIOD_FRAMES;

/** How far a tone that should be at 1 kHz is off at the worst moment, in cents. */
export function mostCentsOff(tone: Float32Array): number {
  let worst = 0;
  let last = phaseAt(tone, 0);
  for (let at = WINDOW_FRAMES; at + WINDOW_FRAMES <= tone.length; at += WINDOW_FRAMES) {
    const phase = phaseAt(tone, at);
    const turns = (phase - last) / (2 * Math.PI);
    const cents = 1_200 * Math.log2(1 + (turns - Math.round(turns)) / PERIODS);
    worst = Math.max(worst, Math.abs(cents));
    last = phase;
  }
  return worst;
}

function phaseAt(tone: Float32Array, at: number): number {
  let [re, im] = [0, 0];
  for (let i = 0; i < WINDOW_FRAMES; i++) {
    const angle = (2 * Math.PI * HZ * i) / 48_000;
    re += tone[at + i] * Math.cos(angle);
    im -= tone[at + i] * Math.sin(angle);
  }
  return Math.atan2(im, re);
}
