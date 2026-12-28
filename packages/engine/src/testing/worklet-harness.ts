import { createBlock, type AudioBlock } from "../core/audio";

export const QUANTUM = 128;

interface Processor {
  port: { onmessage: ((event: { data: unknown }) => void) | null };
  process(inputs: AudioBlock[], outputs: AudioBlock[]): boolean;
}

/** Runs a worklet file outside a browser, one 128-frame step at a time. */
export class WorkletHarness {
  /** What the processor has sent to the page. */
  readonly sent: unknown[] = [];
  private readonly processor: Processor;

  private constructor(ProcessorClass: new () => Processor, sampleRate: number) {
    Object.assign(globalThis, { currentFrame: 0, sampleRate });
    this.processor = new ProcessorClass();
    Object.assign(this.processor.port, {
      postMessage: (message: unknown) => this.sent.push(message),
    });
  }

  static async load(
    importWorklet: () => Promise<unknown>,
    sampleRate = 48_000,
  ): Promise<WorkletHarness> {
    let ProcessorClass: (new () => Processor) | undefined;
    Object.assign(globalThis, {
      AudioWorkletProcessor: class {
        port = { onmessage: null, postMessage: () => undefined };
      },
      registerProcessor: (_: string, registered: new () => Processor) => {
        ProcessorClass = registered;
      },
    });
    await importWorklet();
    if (!ProcessorClass) throw new Error("The worklet did not register a processor.");
    return new WorkletHarness(ProcessorClass, sampleRate);
  }

  get currentFrame(): number {
    return (globalThis as unknown as { currentFrame: number }).currentFrame;
  }

  /** Browsers under load can report the wrong frame, or skip some. */
  set currentFrame(frame: number) {
    Object.assign(globalThis, { currentFrame: frame });
  }

  /** Delivers a message from the page. */
  send(data: unknown): void {
    this.processor.port.onmessage?.({ data });
  }

  /** Runs `quanta` steps. `input` supplies each step's input; an empty block means no signal. */
  run(quanta: number, input: (step: number) => AudioBlock = () => [], outputChannels = 2) {
    const output = createBlock(outputChannels, quanta * QUANTUM);
    for (let step = 0; step < quanta; step++) {
      const start = step * QUANTUM;
      const block = output.map((channel) => channel.subarray(start, start + QUANTUM));
      this.processor.process([input(step)], [block]);
      this.currentFrame += QUANTUM;
    }
    return output;
  }
}

/** A stand-in for a message port that delivers at once, so tests can step through time. */
export class InstantPort {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly sent: unknown[] = [];
  closed = false;

  postMessage(message: unknown): void {
    this.sent.push(message);
  }

  close(): void {
    this.closed = true;
  }

  deliver(data: unknown): void {
    this.onmessage?.({ data });
  }
}
