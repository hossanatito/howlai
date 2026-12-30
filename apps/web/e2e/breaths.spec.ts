import { breath, joined, levelOf, sungNotes, writeWav } from "./audio";
import { expect, test, wavUpload } from "./studio";

const RATE = 48_000;

test("breaths are quieter in the export, and the notes are not", async ({ studio }) => {
  const pause = new Float32Array(0.2 * RATE);
  const note = sungNotes([57], 1.5, RATE);
  const lines = joined(note, pause, breath(0.6, RATE), pause, note, pause);
  // No room is without a sound.
  const take = lines.map((sample, i) => sample + 0.0002 * Math.sin(i * i * 0.7));
  const file = writeWav({ sampleRate: RATE, bitDepth: 24, channels: [take] });
  await studio.upload("Upload vocal", wavUpload("Lines.wav", file));
  await studio.tuneOnly();
  const { wav: before } = await studio.exportWav();

  const panel = await studio.adjust();
  await panel.getByRole("switch", { name: "Breaths", exact: true }).click();
  const { wav: after } = await studio.exportWav();
  const change = (from: number, to: number) => {
    const [quieter, plain] = [after, before].map(({ channels }) =>
      levelOf(channels[0], from * RATE, to * RATE),
    );
    return quieter - plain;
  };
  expect(Math.abs(change(1.8, 2.2) + 12)).toBeLessThan(1);
  expect(Math.abs(change(0.1, 1.4))).toBeLessThan(0.2);
  expect(Math.abs(change(2.6, 3.9))).toBeLessThan(0.2);
});
