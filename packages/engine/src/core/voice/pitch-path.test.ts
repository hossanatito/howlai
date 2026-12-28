import { expect, it } from "vitest";
import { drain, noise, sing } from "../../testing";
import { STUDY_STEP_FRAMES, VOICE_HOP_FRAMES } from "./analysis";
import { PitchListener } from "./pitch-listener";
import { findPitch } from "./pitch-path";

const cents = (a: number, b: number) => 1_200 * Math.log2(a / b);

/** 80 to 1,000 Hz in 4 seconds, with vibrato. */
const slide = Float32Array.from({ length: 800 }, (_, hop) => {
  const vibrato = (50 / 1_200) * Math.sin(2 * Math.PI * 5.5 * hop * 0.005);
  return 80 * 12.5 ** (hop / 799) * 2 ** vibrato;
});

function listen(audio: Float32Array, blockFrames = 16_384): Float32Array {
  const listener = new PitchListener();
  for (let at = 0; at < audio.length; at += blockFrames) {
    const block = audio.subarray(at, at + blockFrames);
    listener.add(block, block.length);
  }
  return drain(findPitch(listener.finish()));
}

/** How far the pitch is off, in cents, leaving out the 8 hops at either end. Infinite if not heard. */
function mistakes(heard: Float32Array, sung: Float32Array): number[] {
  expect(heard).toHaveLength(sung.length);
  return Array.from(sung, (hz, hop) =>
    heard[hop] > 0 ? Math.abs(cents(heard[hop], hz)) : Infinity,
  ).slice(8, -8);
}

it("follows a voice from 80 to 1,000 Hz without octave errors", () => {
  const heard = listen(sing(slide, { breath: 0.01 }));
  expect(Math.max(...mistakes(heard, slide))).toBeLessThan(50);
});

it("is not fooled by hiss", () => {
  const voice = sing(slide);
  const power = voice.reduce((sum, value) => sum + value * value, 0) / voice.length;
  // White noise between -a and a has a power of a² / 3. This puts it 20 dB below the voice.
  const hiss = noise(voice.length, Math.sqrt(3 * power) / 10);
  const heard = listen(voice.map((value, i) => value + hiss[i]));
  expect(Math.max(...mistakes(heard, slide).filter(Number.isFinite))).toBeLessThan(700);
  expect(mistakes(heard, slide).filter(Number.isFinite).length).toBeGreaterThan(750);
});

it("hears a pitch when it is sung, not before or after", () => {
  // Rises by 20 cents every hop, so being one hop off is an error of 20 cents.
  const glide = Float32Array.from({ length: 160 }, (_, hop) => 110 * 2 ** (hop / 60));
  const off = mistakes(listen(sing(glide)), glide);
  expect(off.reduce((sum, value) => sum + value, 0) / off.length).toBeLessThan(6);
});

it("knows where singing starts and stops", () => {
  const song = new Float32Array(600);
  song.fill(220, 100, 300);
  song.fill(330, 400, 500);
  const heard = listen(sing(song, { breath: 0.002 }));
  for (const [hop, hz] of song.entries()) {
    const isNearEdge = [100, 300, 400, 500].some((edge) => Math.abs(hop - edge) <= 5);
    if (!isNearEdge) expect(heard[hop] > 0, `hop ${hop}`).toBe(hz > 0);
  }
});

it.each([
  ["noise", noise(96_000)],
  ["silence", new Float32Array(96_000)],
  ["a single click", new Float32Array(96_000).fill(1, 48_000, 48_001)],
])("hears nothing sung in %s", (_, audio) => {
  expect(listen(audio).every((hz) => hz === 0)).toBe(true);
});

it("does not depend on how the audio is cut into blocks", () => {
  const voice = sing(slide.subarray(200, 400), { breath: 0.01 });
  const whole = listen(voice, voice.length);
  for (const frames of [128, 1_000, 16_384]) expect(listen(voice, frames)).toEqual(whole);
});

it("copes with a vocal of a few frames, or none", () => {
  expect(listen(new Float32Array(0))).toHaveLength(0);
  expect(listen(new Float32Array(1))).toHaveLength(1);
});

it("takes short steps, so that playback goes on meanwhile on a slow phone", () => {
  const listener = new PitchListener();
  const hops = 400;
  listener.add(new Float32Array(hops * VOICE_HOP_FRAMES), hops * VOICE_HOP_FRAMES);
  const steps = [...findPitch(listener.finish())];
  expect(steps.length).toBeGreaterThanOrEqual((hops * VOICE_HOP_FRAMES) / STUDY_STEP_FRAMES);
});
