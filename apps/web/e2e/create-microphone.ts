import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { writeWav } from "./audio";

const RATE = 48_000;
/** Longer than any test, because the browser breaks the tone each time it starts the file again. */
const SECONDS = 60;

/**
 * On a busy machine, the fake microphone pauses for 10 ms and then carries on. That is 5 full waves
 * of this tone, so only audio that the app itself loses puts the tone out of step.
 */
export const MICROPHONE_HZ = 500;
export const MICROPHONE_FILE = path.join(import.meta.dirname, ".generated/microphone.wav");

/** Makes what the fake microphone hears: one unbroken tone, so that a lost sample shows. */
export default async function createMicrophone(): Promise<void> {
  const tone = Float32Array.from(
    { length: SECONDS * RATE },
    (_, frame) => 0.5 * Math.sin((2 * Math.PI * MICROPHONE_HZ * frame) / RATE),
  );
  await mkdir(path.dirname(MICROPHONE_FILE), { recursive: true });
  await writeFile(MICROPHONE_FILE, writeWav({ sampleRate: RATE, bitDepth: 16, channels: [tone] }));
}
