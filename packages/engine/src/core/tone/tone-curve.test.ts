import { describe, expect, it } from "vitest";
import { arraySource, drain, loudnessOf, sing } from "../../testing";
import { toGain } from "../decibels";
import { FadingFilters } from "../sound/fading-filters";
import { designFilter, filterPower, type FilterSettings } from "../sound/filter";
import { studyVoice } from "../voice/study";
import { toneCurve, type ToneCurve } from "./tone-curve";
import { toneFilters } from "./tone-filters";
import { measureTone, TONE_HZ, type VoiceTone } from "./voice-tone";

const melody = (hz: number) =>
  Float32Array.from({ length: 1_000 }, (_, hop) => hz * 2 ** (Math.sin(hop / 40) / 4));
const voice = sing(melody(180), { breath: 0.002 });

function toneOf(audio: Float32Array): VoiceTone {
  const source = arraySource(audio);
  const tone = drain(measureTone(source, drain(studyVoice(source))));
  if (!tone) throw new Error("Expected singing");
  return tone;
}

function shape(audio: Float32Array, filters: ReturnType<typeof toneFilters>, gainDb = 0) {
  const fading = new FadingFilters(1);
  fading.change(filters);
  fading.reset();
  const output = audio.slice();
  fading.process([output], output.length);
  return output.map((sample) => sample * toGain(gainDb));
}

const play = ({ db, gainDb }: ToneCurve, audio: Float32Array) =>
  shape(audio, toneFilters(db), gainDb);
const own = toneOf(voice);

const tones: readonly (readonly [string, FilterSettings])[] = [
  ["more air", { shape: "highShelf", hz: 6_000, db: 6 }],
  ["less air", { shape: "highShelf", hz: 5_000, db: -8 }],
  ["more warmth", { shape: "lowShelf", hz: 300, db: 5 }],
  ["less warmth", { shape: "lowShelf", hz: 300, db: -6 }],
  ["more presence", { shape: "bell", hz: 3_000, db: 5, q: 0.7 }],
  ["less nose", { shape: "bell", hz: 1_000, db: -5, q: 0.7 }],
  ["more body", { shape: "bell", hz: 400, db: 4, q: 0.7 }],
  ["a dark tilt", { shape: "highShelf", hz: 1_500, db: -6 }],
];

describe("the curve between two voices", () => {
  it.each(tones)("finds %s", (_, settings) => {
    const other = toneOf(shape(voice, [designFilter(settings)]));
    const matched = toneOf(play(toneCurve(own, other, 1), voice));
    const left = matched.db.map((db, band) => other.db[band] - db);
    const heard = left.filter((_db, band) => own.evidence[band] > 0.5);
    const mean = heard.reduce((sum, db) => sum + db, 0) / heard.length;
    for (const db of heard) expect(Math.abs(db - mean)).toBeLessThan(2);
  });

  it("is flat between a voice and itself, and with an amount of 0", () => {
    const other = toneOf(sing(melody(220), { tone: 3 }));
    for (const curve of [toneCurve(own, own, 1), toneCurve(own, other, 0)]) {
      for (const db of curve.db) expect(Math.abs(db)).toBeLessThan(1e-9);
      expect(curve.gainDb).toBeCloseTo(0, 9);
      expect(toneFilters(curve.db)).toEqual([]);
    }
  });

  it("goes half the way with half the amount", () => {
    const other = toneOf(sing(melody(220), { tone: 3 }));
    const whole = toneCurve(own, other, 1).db;
    toneCurve(own, other, 0.5).db.forEach((db, band) => {
      expect(db).toBeCloseTo(whole[band] / 2, 9);
    });
  });

  it("stays within 9 dB and keeps the loudness", () => {
    const highCut = designFilter({ shape: "highCut", hz: 700 });
    const lowCut = designFilter({ shape: "lowCut", hz: 2_500 });
    const [dull, shrill] = [shape(voice, [highCut, highCut]), shape(voice, [lowCut, lowCut])];
    for (const [from, to] of [
      [dull, shrill],
      [shrill, dull],
    ]) {
      const curve = toneCurve(toneOf(from), toneOf(to), 1);
      for (const db of curve.db) expect(Math.abs(db)).toBeLessThanOrEqual(9);
      expect(Math.max(...curve.db.map(Math.abs))).toBeGreaterThan(8);
      expect(Math.abs(loudnessOf([play(curve, from)]) - loudnessOf([from]))).toBeLessThan(0.5);
    }
  });

  it("lets bands follow their neighbours that nobody sang in", () => {
    const evidence = TONE_HZ.map((_, band) => (band < 6 ? 0.05 : 1));
    const low = { db: TONE_HZ.map((_, band) => (band < 6 ? -90 : -30)), evidence };
    const high = { db: TONE_HZ.map((_, band) => (band < 12 ? -30 : -24)), evidence };
    const { db } = toneCurve(low, high, 1);
    for (let band = 0; band < 6; band++) expect(db[band]).toBeCloseTo(db[6], 0);
  });

  it("is flat between voices that have nothing in common", () => {
    const db = TONE_HZ.map(() => -30);
    const nothing = { db, evidence: TONE_HZ.map(() => 0) };
    expect(toneCurve(own, nothing, 1)).toEqual({ db: TONE_HZ.map(() => 0), gainDb: 0 });
  });
});

describe("the filters for a curve", () => {
  it("draw it", () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    const evidence = TONE_HZ.map(() => 1);
    const flat = { db: TONE_HZ.map(() => 0), evidence };
    const errors = Array.from({ length: 200 }, () => {
      const other = { db: TONE_HZ.map(() => 40 * random()), evidence };
      const { db } = toneCurve(flat, other, 1);
      const filters = toneFilters(db);
      const drawn = TONE_HZ.map((hz) =>
        filters.reduce((sum, filter) => sum + 10 * Math.log10(filterPower(filter, hz)), 0),
      );
      return Math.max(...drawn.map((value, band) => Math.abs(value - db[band])));
    }).sort((a, b) => a - b);
    expect(errors[189]).toBeLessThan(1.7);
  });
});
