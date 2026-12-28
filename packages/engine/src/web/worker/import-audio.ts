import { ALL_FORMATS, AudioSampleSink, BlobSource, Input, type AudioSample } from "mediabunny";
import { MAX_TAKE_FRAMES, SAMPLE_RATE } from "../../core/constants";
import { EngineError } from "../errors";
import { readPcm } from "../pcm-stream";
import type { AudioAsset, EngineApi, ImportResult } from "../protocol";
import type { CallContext } from "../rpc";
import { BYTES_PER_SAMPLE, writeAsset } from "./asset-writer";
import type { AudioStore } from "./audio-store";

const MAX_SECONDS = MAX_TAKE_FRAMES / SAMPLE_RATE;
/** Encoders pad files, so one made from exactly ten minutes of audio runs slightly over. */
const LENGTH_TOLERANCE_SECONDS = 1;

type ImportFileParams = Parameters<EngineApi["importFile"]>[0];
type ImportPcmParams = Parameters<EngineApi["importPcm"]>[0];

/** Decodes a file piece by piece straight to disk, so its length does not matter to memory. */
export async function importFile(
  store: AudioStore,
  { id, kind, file }: ImportFileParams,
  { signal, onProgress }: CallContext,
): Promise<ImportResult> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = (await input.canRead()) ? await input.getPrimaryAudioTrack() : null;
    if (!track) throw new EngineError("unsupported-file", "No readable audio in this file");

    const seconds = (await track.getDurationFromMetadata()) ?? (await track.computeDuration());
    if (seconds > MAX_SECONDS + LENGTH_TOLERANCE_SECONDS) throw new EngineError("too-long");
    await requireSpace(seconds * SAMPLE_RATE * (kind === "beat" ? 2 : 1) * BYTES_PER_SAMPLE);
    if (!(await track.canDecode())) return { status: "needs-fallback" };

    const asset = await writeAsset(store, id, kind, async (writer) => {
      for await (const sample of new AudioSampleSink(track).samples()) {
        const channels = takeChannels(sample);
        const { sampleRate, timestamp, duration } = sample;
        sample.close();
        signal.throwIfAborted();
        writer.write(channels, channels[0].length, sampleRate);
        onProgress(Math.min(1, (timestamp + duration) / seconds));
        if (writer.isFull) break;
      }
    });
    return { status: "imported", asset };
  } finally {
    input.dispose();
  }
}

/** Stores audio that the page has already decoded. */
export function importPcm(
  store: AudioStore,
  { id, kind, sampleRate, port }: ImportPcmParams,
): Promise<AudioAsset> {
  return writeAsset(store, id, kind, async (writer) => {
    for await (const channels of readPcm(port)) {
      writer.write(channels, channels[0].length, sampleRate);
    }
  });
}

/** Copies a decoded sample out, leaving off anything the encoder placed before the start. */
function takeChannels(sample: AudioSample): Float32Array<ArrayBuffer>[] {
  const early = Math.max(0, Math.round(-sample.timestamp * sample.sampleRate));
  const frameOffset = Math.min(early, sample.numberOfFrames);
  const frames = sample.numberOfFrames - frameOffset;
  return Array.from({ length: sample.numberOfChannels }, (_, planeIndex) => {
    const channel = new Float32Array(frames);
    if (frames > 0) sample.copyTo(channel, { planeIndex, format: "f32-planar", frameOffset });
    return channel;
  });
}

export async function requireSpace(bytes: number): Promise<void> {
  const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
  if (quota - usage < bytes) throw new EngineError("storage-full");
}
