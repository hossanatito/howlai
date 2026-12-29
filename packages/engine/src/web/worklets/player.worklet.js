/**
 * Plays audio that the engine worker renders ahead of time. The clock never waits: a chunk that
 * arrives late leaves a gap, and what follows stays in time. One stream follows another without a
 * break: the old one is heard until the new one is ready.
 *
 * @import { PlayerChunk, PlayerCommand, PlayerEvent, PlayerFeedback } from "../player-protocol"
 */

const FRAMES_PER_REPORT = 1_024;
/** How long one stream takes to fade into the next, or to silence. */
const FADE_SECONDS = 0.01;
/** How much a stream should have ready when it takes over, or the next hiccup would be heard. */
const RESERVE_SECONDS = 0.1;
/** How late it may get for that. A change has to be heard at some point. */
const PATIENCE_SECONDS = 0.5;

/**
 * @typedef {object} Stream
 * @property {number} id
 * @property {MessagePort} port
 * @property {PlayerChunk[]} chunks
 * @property {boolean} isStarted
 * @property {number | null} startFrame The context frame the stream begins on, once known.
 * @property {boolean} isHeard
 * @property {number} level From 0 to 1.
 * @property {number} nextReport
 * @property {number} end
 */

class PlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    /** The context frame that this step begins on, and the one that the next should begin on. */
    this.now = 0;
    this.next = 0;
    /** What the page asked for last. @type {Stream | null} */
    this.stream = null;
    /** What is heard until that is ready. @type {Stream | null} */
    this.previous = null;
    /** What is fading away. @type {Stream[]} */
    this.leaving = [];
    /** The loudest sample since the last report, and how long ago that was. */
    this.peak = 0;
    this.framesSinceReport = 0;
    this.port.onmessage = (/** @type {{ data: PlayerCommand }} */ { data }) => this.obey(data);
  }

  /** @param {PlayerCommand} command */
  obey(command) {
    if (command.type === "open") {
      if (this.stream?.isHeard) this.previous = this.stream;
      else this.letGo(this.stream);
      this.stream = this.open(command.id, command.port);
    } else if (command.type === "stop") {
      this.letGo(this.previous);
      this.letGo(this.stream);
      this.previous = null;
      this.stream = null;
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
      isHeard: false,
      level: 1,
      nextReport: FRAMES_PER_REPORT,
      end: Infinity,
    };
    port.onmessage = (/** @type {{ data: PlayerChunk }} */ { data }) => {
      stream.chunks.push(data);
      if (data.last) stream.end = data.position + data.channels[0].length;
    };
    return stream;
  }

  /**
   * Tells the engine to stop. What has already arrived is enough to fade away.
   *
   * @param {Stream | null} stream
   */
  letGo(stream) {
    if (!stream) return;
    stream.port.postMessage(/** @type {PlayerFeedback} */ ({ type: "stop" }));
    stream.port.close();
    if (stream.isHeard) this.leaving.push(stream);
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
    // A browser under load can report an old frame for a step. The clock never goes back.
    this.now = Math.max(this.next, currentFrame);
    this.next = this.now + output[0].length;
    if (this.stream && !this.stream.isHeard) this.tryToBegin(this.stream, output[0].length);
    if (this.leaving.length > 0) this.fadeAway(output);
    if (this.previous && this.play(this.previous, output)) this.previous = null;
    if (this.stream?.isHeard && this.play(this.stream, output)) {
      this.tell({ type: "ended", id: this.stream.id });
      this.stream = null;
    }
    this.reportLevel(output);
    return true;
  }

  /** @param {Float32Array[]} output */
  reportLevel(output) {
    if (!this.stream || !(this.stream.isHeard || this.previous)) {
      this.peak = 0;
      this.framesSinceReport = 0;
      return;
    }
    for (const channel of output) {
      for (const sample of channel) this.peak = Math.max(this.peak, Math.abs(sample));
    }
    this.framesSinceReport += output[0].length;
    if (this.framesSinceReport < FRAMES_PER_REPORT) return;
    this.tell({ type: "level", id: this.stream.id, peak: this.peak });
    this.peak = 0;
    this.framesSinceReport = 0;
  }

  /**
   * Begins the stream if it is time to, and there is enough to take over with.
   *
   * @param {Stream} stream
   * @param {number} frames
   */
  tryToBegin(stream, frames) {
    if (!stream.isStarted) return;
    if (stream.startFrame === null) {
      if (stream.chunks.length === 0) return;
      stream.startFrame = this.now;
    }
    const position = this.positionOf(stream);
    if (position + frames <= 0) return;
    if (this.previous) {
      // To fade from one to the other, the new one has to be there from the first frame on.
      if (position < 0) return;
      const reserve = position < PATIENCE_SECONDS * sampleRate ? RESERVE_SECONDS * sampleRate : 0;
      const isShort = !reaches(stream, position + Math.max(frames, reserve));
      if (isShort && reaches(this.previous, this.positionOf(this.previous) + frames)) {
        moveOn(stream, position + frames);
        return;
      }
      this.letGo(this.previous);
      this.previous = null;
      stream.level = 0;
    }
    stream.isHeard = true;
    this.tell({ type: "started", id: stream.id, contextFrame: stream.startFrame });
  }

  /**
   * Adds a stream that is heard to the output. Returns true at its end.
   *
   * @param {Stream} stream
   * @param {Float32Array[]} output
   */
  play(stream, output) {
    const nextPosition = add(stream, output, this.positionOf(stream), 1);
    if (nextPosition < stream.end) {
      moveOn(stream, nextPosition);
      return false;
    }
    stream.port.postMessage(/** @type {PlayerFeedback} */ ({ type: "stop" }));
    stream.port.close();
    return true;
  }

  /** @param {Float32Array[]} output */
  fadeAway(output) {
    for (const stream of this.leaving) add(stream, output, this.positionOf(stream), 0);
    this.leaving = this.leaving.filter(({ level }) => level > 0);
  }

  /**
   * How far a stream has got. Negative before it begins.
   *
   * @param {Stream} stream
   */
  positionOf(stream) {
    return this.now - (stream.startFrame ?? this.now);
  }
}

/** @param {PlayerChunk} chunk */
function endOf(chunk) {
  return chunk.position + chunk.channels[0].length;
}

/**
 * Whether there is audio up to `position`, or none to come.
 *
 * @param {Stream} stream
 * @param {number} position
 */
function reaches(stream, position) {
  const last = stream.chunks.at(-1);
  return position >= stream.end || (last !== undefined && endOf(last) >= position);
}

/**
 * Drops what lies before `position`, and has the engine render further.
 *
 * @param {Stream} stream
 * @param {number} position
 */
function moveOn(stream, position) {
  while (stream.chunks.length > 0 && endOf(stream.chunks[0]) <= position) stream.chunks.shift();
  if (position < stream.nextReport) return;
  stream.nextReport += FRAMES_PER_REPORT;
  stream.port.postMessage(/** @type {PlayerFeedback} */ ({ type: "played", position }));
}

/**
 * Adds what a stream plays now to the output, on its way to `targetLevel`. Returns its next position.
 *
 * @param {Stream} stream
 * @param {Float32Array[]} output
 * @param {number} position How far the stream has got.
 * @param {number} targetLevel
 */
function add(stream, output, position, targetLevel) {
  const frames = output[0].length;
  const step = Math.sign(targetLevel - stream.level) / (FADE_SECONDS * sampleRate);
  for (const chunk of stream.chunks) addOverlap(chunk, output, position, stream.level, step);
  stream.level = within01(stream.level + step * frames);
  return position + frames;
}

/**
 * Adds the part of `chunk` that falls into the output, whose first frame is at `position`.
 *
 * @param {PlayerChunk} chunk
 * @param {Float32Array[]} output
 * @param {number} position
 * @param {number} level
 * @param {number} step How much the level changes with every frame.
 */
function addOverlap(chunk, output, position, level, step) {
  const from = Math.max(position, chunk.position, 0);
  const to = Math.min(position + output[0].length, endOf(chunk));
  output.forEach((target, index) => {
    const source = chunk.channels[Math.min(index, chunk.channels.length - 1)];
    for (let at = from; at < to; at++) {
      const gain = within01(level + step * (at - position));
      target[at - position] += source[at - chunk.position] * gain;
    }
  });
}

/** @param {number} level */
function within01(level) {
  return Math.min(1, Math.max(0, level));
}

registerProcessor("howlsai-player", PlayerProcessor);

export {};
