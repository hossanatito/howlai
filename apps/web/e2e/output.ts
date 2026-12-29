import type { Page } from "@playwright/test";

/** What the page plays, sample by sample. */

const RATE = 48_000;

/** Where a tone is not what it should be, and for how long nothing at all was heard there. */
export function breaksInTone(output: readonly number[], hz: number) {
  // Every sample of a tone follows from the two before it. Any gap or jump breaks that.
  const next = 2 * Math.cos((2 * Math.PI * hz) / RATE);
  const breaks: { at: number; silentFrames: number }[] = [];
  let end = 0;
  for (let i = 2; i < output.length; i++) {
    if (i < end || Math.abs(output[i] - next * output[i - 1] + output[i - 2]) < 0.001) continue;
    let silentFrames = 0;
    while (output[i + silentFrames] === 0) silentFrames++;
    breaks.push({ at: seconds3(i), silentFrames });
    end = i + silentFrames + 480;
  }
  return breaks;
}

/** Where nothing at all was heard for a while. There is always some sound in a song. */
export function silencesIn(output: readonly number[]) {
  const silences: { at: number; frames: number }[] = [];
  let frames = 0;
  output.forEach((sample, i) => {
    if (sample === 0) {
      frames++;
      return;
    }
    if (frames >= 16) silences.push({ at: seconds3(i - frames), frames });
    frames = 0;
  });
  return silences;
}

/** The skips since `from`. What the browser does while the song loads is of no interest. */
export function skipsAfter(from: number, skips: Heard["skips"]) {
  return skips
    .filter(({ at }) => at >= from)
    .map(({ at, frames }) => ({ at: seconds3(at - from), frames }));
}

const seconds3 = (frames: number) => Number((frames / RATE).toFixed(3));

/** Listens in on what the page plays, from its next load on. */
export async function tapOutput(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const tap = `registerProcessor("tap", class extends AudioWorkletProcessor {
      process([input]) {
        if (input.length > 0) this.port.postMessage({ frame: currentFrame, samples: input[0].slice() });
        return true;
      }
    });`;
    const module = URL.createObjectURL(new Blob([tap], { type: "text/javascript" }));
    const heard: Heard = { sampleRate: 0, samples: [], skips: [] };
    let nextFrame: number | null = null;
    Object.assign(window, { heard });
    type Connect = (this: AudioNode, to: AudioNode) => AudioNode;
    const connect = Reflect.get(AudioNode.prototype, "connect") as Connect;
    const connectAndListen: Connect = function (to) {
      const { context } = this;
      if (to === context.destination) {
        void context.audioWorklet.addModule(module).then(() => {
          heard.sampleRate = context.sampleRate;
          const node = new AudioWorkletNode(context, "tap");
          node.port.onmessage = ({
            data,
          }: MessageEvent<{ frame: number; samples: Float32Array }>) => {
            // A browser under load can report an old frame for a step. Nothing is skipped then.
            const frame = Math.max(data.frame, nextFrame ?? data.frame);
            const frames = frame - (nextFrame ?? frame);
            if (frames > 0) heard.skips.push({ at: heard.samples.length, frames });
            nextFrame = frame + data.samples.length;
            heard.samples.push(...data.samples);
          };
          connect.call(this, node);
        });
      }
      return connect.call(this, to);
    };
    Object.assign(AudioNode.prototype, { connect: connectAndListen });
  });
}

interface Heard {
  /** What the device plays at, which does not have to be what the song is stored at. */
  sampleRate: number;
  /** Everything played since the page was loaded, on the left side. */
  readonly samples: number[];
  /** Where the clock of the browser jumped, as it can when the device is too busy for its audio. */
  readonly skips: { readonly at: number; readonly frames: number }[];
}

export function heard(page: Page): Promise<Heard> {
  return page.evaluate(() => (window as unknown as { heard: Heard }).heard);
}

/** Counted in the page: fetching all of it is enough work to interrupt the beat on a slow machine. */
export function framesHeard(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { heard: Heard }).heard.samples.length);
}

/** What the browser hears in a file, at this sample rate. */
export async function decode(
  page: Page,
  file: Buffer,
  sampleRate: number,
): Promise<Float32Array[]> {
  const channels = await page.evaluate(
    async ([base64, rate]) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const context = new OfflineAudioContext(1, 1, rate);
      const sound = await context.decodeAudioData(bytes.buffer);
      return Array.from({ length: sound.numberOfChannels }, (_, channel) =>
        Array.from(sound.getChannelData(channel)),
      );
    },
    [file.toString("base64"), sampleRate] as const,
  );
  return channels.map((samples) => Float32Array.from(samples));
}
