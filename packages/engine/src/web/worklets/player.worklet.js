/**
 * Plays audio that the engine worker renders ahead of time. The clock never waits: a chunk that
 * arrives late leaves a gap, and what follows stays in time.
 *
 * @import { PlayerChunk, PlayerCommand, PlayerEvent, PlayerFeedback } from "../player-protocol"
 */

const FRAMES_PER_REPORT = 1_024;

/**
 * @typedef {object} Stream
 * @property {number} id
 * @property {MessagePort} port
 * @property {PlayerChunk[]} chunks
 * @property {boolean} isStarted
 * @property {number | null} startFrame The context frame the stream begins on, once known.
 * @property {boolean} isAnnounced
 * @property {number} nextReport
 * @property {number} end
 */

class PlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    /** @type {Stream | null} */
    this.stream = null;
    this.port.onmessage = (/** @type {{ data: PlayerCommand }} */ { data }) => this.obey(data);
  }

  /** @param {PlayerCommand} command */
  obey(command) {
    if (command.type === "open") {
      this.close();
      this.open(command.id, command.port);
    } else if (command.type === "stop") {
      this.close();
    } else if (this.stream?.id === command.id) {
      this.stream.isStarted = true;
      this.stream.startFrame = command.atFrame;
    }
  }

  /**
   * @param {number} id
   * @param {MessagePort} port
   */
  open(id, port) {
    /** @type {Stream} */
    const stream = {
      id,
      port,
      chunks: [],
      isStarted: false,
      startFrame: null,
      isAnnounced: false,
      nextReport: FRAMES_PER_REPORT,
      end: Infinity,
    };
    port.onmessage = (/** @type {{ data: PlayerChunk }} */ { data }) => {
      stream.chunks.push(data);
      if (data.last) stream.end = data.position + data.channels[0].length;
    };
    this.stream = stream;
  }

  close() {
    if (!this.stream) return;
    this.stream.port.postMessage(/** @type {PlayerFeedback} */ ({ type: "stop" }));
    this.stream.port.close();
    this.stream = null;
  }

  /** @param {PlayerEvent} event */
  tell(event) {
    this.port.postMessage(event);
  }

  /**
   * @param {Float32Array[][]} _inputs
   * @param {Float32Array[][]} outputs
   */
  process(_inputs, [output]) {
    const { stream } = this;
    if (!stream?.isStarted) return true;
    if (stream.startFrame === null) {
      if (stream.chunks.length === 0) return true;
      stream.startFrame = currentFrame;
    }

    const position = currentFrame - stream.startFrame;
    const nextPosition = position + output[0].length;
    if (nextPosition <= 0) return true;
    if (!stream.isAnnounced) {
      stream.isAnnounced = true;
      this.tell({ type: "started", id: stream.id, contextFrame: stream.startFrame });
    }

    for (const chunk of stream.chunks) copyOverlap(chunk, output, position);
    while (stream.chunks.length > 0 && endOf(stream.chunks[0]) <= nextPosition) {
      stream.chunks.shift();
    }

    if (nextPosition >= stream.end) {
      this.tell({ type: "ended", id: stream.id });
      this.close();
    } else if (nextPosition >= stream.nextReport) {
      stream.nextReport += FRAMES_PER_REPORT;
      stream.port.postMessage(
        /** @type {PlayerFeedback} */ ({ type: "played", position: nextPosition }),
      );
    }
    return true;
  }
}

/** @param {PlayerChunk} chunk */
function endOf(chunk) {
  return chunk.position + chunk.channels[0].length;
}

/**
 * Copies the part of `chunk` that falls into the output, whose first frame is at `position`.
 *
 * @param {PlayerChunk} chunk
 * @param {Float32Array[]} output
 * @param {number} position
 */
function copyOverlap(chunk, output, position) {
  const from = Math.max(position, chunk.position, 0);
  const to = Math.min(position + output[0].length, endOf(chunk));
  output.forEach((target, index) => {
    const source = chunk.channels[Math.min(index, chunk.channels.length - 1)];
    for (let at = from; at < to; at++) target[at - position] = source[at - chunk.position];
  });
}

registerProcessor("howlsai-player", PlayerProcessor);

export {};
