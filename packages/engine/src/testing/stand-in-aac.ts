import { CustomAudioEncoder, EncodedPacket, registerEncoder, type AudioSample } from "mediabunny";

const PACKET_FRAMES = 1_024;
const SAMPLE_RATE = 48_000;
/** Enough of an AAC description for 48 kHz in stereo. */
const DESCRIPTION = Uint8Array.of(0x11, 0x90);

/** Everything that was encoded since the last call, one array per channel. */
let encoded: Float32Array[][] = [];

/** Stands in for the AAC encoder of a browser. It keeps what it gets, and makes packets of nothing. */
class StandInAacEncoder extends CustomAudioEncoder {
  private waitingFrames = 0;
  private packets = 0;

  static override supports(codec: string): boolean {
    return codec === "aac";
  }

  init(): void {
    encoded = [];
  }

  encode(sample: AudioSample): void {
    encoded.push(
      Array.from({ length: sample.numberOfChannels }, (_, planeIndex) => {
        const channel = new Float32Array(sample.numberOfFrames);
        sample.copyTo(channel, { format: "f32-planar", planeIndex });
        return channel;
      }),
    );
    this.waitingFrames += sample.numberOfFrames;
    for (; this.waitingFrames >= PACKET_FRAMES; this.waitingFrames -= PACKET_FRAMES) this.emit();
  }

  flush(): void {
    if (this.waitingFrames > 0) this.emit();
  }

  close(): void {
    // Nothing to let go of.
  }

  private emit(): void {
    const { numberOfChannels, bitrate = 0 } = this.config;
    const seconds = PACKET_FRAMES / SAMPLE_RATE;
    const bytes = new Uint8Array(Math.round((bitrate / 8) * seconds)).fill(1);
    const packet = new EncodedPacket(bytes, "key", this.packets * seconds, seconds);
    const decoderConfig = {
      codec: "mp4a.40.2",
      sampleRate: SAMPLE_RATE,
      numberOfChannels,
      description: DESCRIPTION,
    };
    this.onPacket(packet, this.packets++ === 0 ? { decoderConfig } : undefined);
  }
}

export function installStandInAac(): void {
  registerEncoder(StandInAacEncoder);
}

/** What the last file was made from, one array per channel. */
export function encodedAudio(): Float32Array[] {
  const [first = []] = encoded;
  return first.map((_, channel) =>
    Float32Array.from(encoded.flatMap((block) => [...block[channel]])),
  );
}
