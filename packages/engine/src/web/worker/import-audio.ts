import {
  ALL_FORMATS,
  AudioSampleSink,
  BlobSource,
  Input,
  type AudioSample,
  type InputAudioTrack,
} from "mediabunny";
import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "../../core/constants";
import { EngineError } from "../errors";
import { readPcm } from "../pcm-stream";
import type { AudioAsset, EngineApi, ImportResult } from "../protocol";
import type { CallContext } from "../rpc";
import {
  BYTES_PER_SAMPLE,
  writeAsset,
  type AssetWriter,
  type StoredListener,
} from "./asset-writer";
import { requireSpace, type AudioStore } from "./audio-store";

const MAX_SECONDS = MAX_TAKE_FRAMES / SAMPLE_RATE;
/** Encoders pad files, so one made from exactly ten minutes of audio runs slightly over. */
const LENGTH_TOLERANCE_SECONDS = 1;
/** Rates outside this range only occur in damaged files. */
const MIN_SAMPLE_RATE = 4_000;
const MAX_SAMPLE_RATE = 768_000;

type ImportFileParams = Parameters<EngineApi["importFile"]>[0];
type ImportPcmParams = Parameters<EngineApi["importPcm"]>[0];

/** Decodes a file piece by piece straight to disk, so its length does not matter to memory. */
export async function importFile(
  store: AudioStore,
  { id, kind, file }: ImportFileParams,
  { signal, onProgress }: CallContext,
  onStored?: StoredListener,
): Promise<ImportResult> {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });
  try {
    const { track, seconds, canDecode } = await inspect(input).catch(blameFile);
    if (seconds > MAX_SECONDS + LENGTH_TOLERANCE_SECONDS) throw new EngineError("too-long");
    await requireSpace(store, seconds * SAMPLE_RATE * (kind === "beat" ? 2 : 1) * BYTES_PER_SAMPLE);
    if (!canDecode) return { status: "needs-fallback", seconds };

    const fill = async (writer: AssetWriter) => {
      const reader = new SampleReader();
      for await (const sample of decode(track)) {
        const channels = reader.read(sample);
        const { sampleRate, timestamp, duration } = sample;
        sample.close();
        signal.throwIfAborted();
        writer.write(channels, channels[0].length, sampleRate);
        onProgress(Math.min(1, (timestamp + duration) / seconds));
        if (writer.isFull) break;
      }
    };
    return { status: "imported", asset: await writeAsset(store, id, kind, fill, onStored) };
  } finally {
    input.dispose();
  }
}

/** Stores audio that the page has already decoded. */
export function importPcm(
  store: AudioStore,
  { id, kind, sampleRate, port }: ImportPcmParams,
  { signal }: CallContext,
  onStored?: StoredListener,
): Promise<AudioAsset> {
  const fill = async (writer: AssetWriter) => {
    for await (const channels of readPcm(port)) {
      signal.throwIfAborted();
      writer.write(channels, channels[0].length, sampleRate);
    }
    signal.throwIfAborted();
  };
  return writeAsset(store, id, kind, fill, onStored);
}

interface Inspection {
  readonly track: InputAudioTrack;
  readonly seconds: number;
  readonly canDecode: boolean;
}

async function inspect(input: Input): Promise<Inspection> {
  const track = (await input.canRead()) ? await input.getPrimaryAudioTrack() : null;
  if (!track) throw new Error("No readable audio in this file");
  const sampleRate = await track.getSampleRate();
  if (!(sampleRate >= MIN_SAMPLE_RATE && sampleRate <= MAX_SAMPLE_RATE)) {
    throw new Error(`Unlikely sample rate: ${sampleRate}`);
  }
  if ((await track.getNumberOfChannels()) < 1) throw new Error("This file has no channels");
  return {
    track,
    seconds: (await track.getDurationFromMetadata()) ?? (await track.computeDuration()),
    canDecode: await track.canDecode(),
  };
}

async function* decode(track: InputAudioTrack): AsyncGenerator<AudioSample, void, undefined> {
  try {
    yield* new AudioSampleSink(track).samples();
  } catch (reason) {
    blameFile(reason);
  }
}

/** Parsers and decoders fail in many ways, and all of them mean that the file is no good. */
function blameFile(reason: unknown): never {
  throw new EngineError("unsupported-file", String(reason));
}

/** Copies decoded samples out, into the same memory each time: a song has thousands of them. */
class SampleReader {
  private readonly planes: Float32Array<ArrayBuffer>[] = [];

  /** Valid until the next call. Leaves off anything the encoder placed before the start. */
  read(sample: AudioSample): Float32Array<ArrayBuffer>[] {
    const early = Math.max(0, Math.round(-sample.timestamp * sample.sampleRate));
    const frameOffset = Math.min(early, sample.numberOfFrames);
    const frames = sample.numberOfFrames - frameOffset;
    return Array.from({ length: sample.numberOfChannels }, (_, planeIndex) => {
      const channel = this.plane(planeIndex, frames);
      if (frames > 0) sample.copyTo(channel, { planeIndex, format: "f32-planar", frameOffset });
      return channel;
    });
  }

  private plane(index: number, frames: number): Float32Array<ArrayBuffer> {
    if (index >= this.planes.length || this.planes[index].length < frames) {
      this.planes[index] = new Float32Array(frames);
    }
    return this.planes[index].subarray(0, frames);
  }
}
