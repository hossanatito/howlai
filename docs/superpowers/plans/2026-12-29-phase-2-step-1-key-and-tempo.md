# Phase 2, round 1, step 1: Key and tempo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adding a beat sets the key and the tempo, tuning follows them, and echoes land in time.

**Architecture:** The engine gets a listener that hears a beat once, in the worker, and returns a handful of facts: key, tempo, how far it is from concert pitch, where the beats fall. A second, small one finds a key from the notes of a singer. Both answers are stored in the project. Who wins (picked, beat, singing) is worked out from what is stored and never written over it. Key and tempo are put into the sound just before it reaches the engine, as the key is now, so no effect changes how it sounds by itself.

**Tech Stack:** as before. Nothing is added.

**Spec:** [Beat and tuning](../specs/2026-12-29-phase-2-round-1-beat-and-tuning-design.md), "Key and tempo", "Echoes in time", "How it is built", "Testing", and step 1 of its build order

**One thing for the founder to know before the build:** the listener misses one target, see "Against the targets".

**Four differences from the design:**

1. **What is known about a beat is kept in the project, not in a file of its own.** It is a few numbers, not a long list like the voice study.
2. **The tempo shows when the sound has an echo that follows the beat,** not with every echo. Otherwise it would do nothing in sounds that were changed by hand before.
3. **A beat is left at concert pitch when it is less than 10 cents off.** Nobody hears that, and the measurement itself wanders by 3.
4. **A beat shorter than 10 seconds has no tempo.** It can still have a key. The tempo can be typed.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer, and a song is as long in one as in the other. Nothing in `process` allocates. Results never depend on block size.
- No golden file changes. A project without a beat and without a heard key sounds exactly as before.
- Every preset stays within 1.5 LU of the untouched take on songs and 2 on exercises, true peak below −1 dB, 20 times real time or better on one core. The `id` of a preset never changes.
- A 10-minute beat is studied in 20 seconds or less on one core of the build machine.
- Pink (`--voice`) stands for the voice and nothing else may use it. Never write "Auto-Tune".
- Everything works with a keyboard, a screen reader, a 360 px phone and reduced motion. Touch targets are at least 44 px.
- No music and no sung clips in the repository. No GPL or AGPL code.
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- The build does not deploy anything.

**Left for later:** the key menu inside the pitch view (step 2); using where the beats fall (stutter, round 2); beats that change key or tempo; the listening page (step 4); real phones.

## Measured before planning

A throwaway version ran on openly licensed music with known answers: 600 two-minute dance tracks (GiantSteps+, CC BY-SA 4.0), 20 exact songs (Tiny AAM, CC BY 4.0), 178 loops and 39 drum loops (Freesound Loop Dataset, CC), and VocalSet for singing. "Held back" means the listener had not learned from these.

| Question | Result |
| --- | --- |
| Key of whole songs, 390 with a certain label, five rounds, each on songs held back | Sure about 62 %. Of those the notes are right for 91 %, the name for 85 % |
| The numbers in this plan, on 78 songs held back | Sure about 58 %. Notes 89 %, name 87 % |
| 56 songs whose experts were less certain | Sure about 43 %. Notes 96 % |
| 84 loops, many with one instrument only, some with a wrong title | Sure about 71 %. Notes 75 % |
| Of those, the 21 hip-hop, trap, soul and lo-fi loops | Sure about 11, of which 8 right |
| Drums alone, 39 loops | Sure about none, but two come close |
| Key profiles from the literature in place of our own | 50 to 60 % of all songs. Not used |
| Tempo of 527 tracks and 20 exact songs | Where sure (98 % and 95 %), the tempo, its half or double is right for 94.8 % and 100 %. Typical error 0.002 %, 9 of 10 within 0.014 % |
| Tempo of loops with a title | Sure about 92 %, right for 87 % |
| Two songs of 125 and 128 in one file | "Not sure", as it should be. So are noise and silence |
| 20 songs moved by +35 and −40 cents | The offset is found within 3 cents wherever it counts as sure |
| Where the beats fall, 9 exact songs | 4 to 8 ms late, always the same way. One made-up Afrobeats pattern is caught half a beat off |
| Key from singing alone, 65 clips | Sure about 82 %. Notes 91 % |
| Speed, one core | 18.4 s for 13.3 minutes of music, so 14 s for a 10-minute beat |

**Against the targets**

| Target | Whole songs | Loops |
| --- | --- | --- |
| Notes of the key, 9 of 10 | Just met (89 to 91 %) | Missed (75 %) |
| Name of the key, 8 of 10 | Met | Missed (70 %) |
| Tempo, 19 of 20 | Just met (95 % of all 547) | Missed (87 %) |
| Sure about 7 of 10 | **Missed: 6 of 10** | Met |

The limits for "sure" were chosen while looking at the same songs, so new music may do a little worse.

Asking for less certainty reaches 7 of 10, but then more keys are wrong, and a wrong key set with confidence is what the design rules out. So this plan keeps "not sure" for 4 of 10 whole songs. No openly licensed Afrobeats or Amapiano with a known key was found. This plan recommends building it like this, as a key is always two taps away, and deciding about a trained model when the founder has tried it with their own beats.

The profile was learned from music that is shared under CC BY-SA 4.0. The app holds 50 numbers and none of the music, and credits the makers.

## Review Focus

1. A beat that is removed, replaced or exported while the studio is still listening to it: nothing is left open, the old answer never lands on the new beat, and the export has the key and the tempo. (Task 7)
2. A person corrects the key after the beat was heard: it stays, also after a reload, and nobody offers them the old one. (Task 6)
3. A beat that lies exactly between two notes, with a key picked by hand on either side of it: tuning goes to the notes of the beat, not a semitone beside them. (Task 5)
4. A song with a very slow or fast typed tempo: echoes stay between 20 and 1,000 ms, and the song still ends when they have faded. (Task 5)
5. An empty or senseless entry in the tempo field, on a phone keyboard with a comma as the decimal sign: "92,5" works, and nonsense brings the old value back. (Task 8)

## File structure

```
packages/engine/src/core/
  voice/fft.ts                  + createTransform(size)
  beat/onsets.ts                when the sound gets stronger, 100 times a second
  beat/tempo.ts                 one tempo for the whole song, and where its beats fall
  beat/held-notes.ts            how much there is of each note, with drums played down
  beat/key-profile.ts           the learned numbers, and how likely each key is
  beat/study-beat.ts            all of it, step by step
  pitch/sung-key.ts             a key from the notes of a singer
  pitch/pitch-effect.ts         + tuningCents
  sound/note-lengths.ts         note lengths in milliseconds
  sound/delay-effect.ts         + followsBeat, note, withTempo()
packages/engine/src/web/        + studyBeat, hearKey
packages/engine/src/testing/    made-beat.ts, real-beats.ts
packages/presets/src/           followsBeat: true in every echo
apps/web/src/features/projects/song-facts.ts   who wins: key, tempo, tuning, offers
apps/web/src/features/studio/
  key-menu.tsx                  + where the key comes from
  tempo-field.tsx               number, ½ and ×2
  beat-news.tsx                 listening, doubts, offers, concert pitch
  effect-controls.tsx           note lengths in place of the time
docs/spikes/2026-12-29-key-and-tempo.md        what was measured, with credits
```

---

### Task 1: The tempo of a beat

**Files:** Create `core/beat/{onsets,tempo}.ts` with tests, `testing/made-beat.ts`. Modify `core/voice/fft.ts`.

**Interfaces — Produces:**

```ts
// fft.ts; `transform` stays as it is, made with createTransform(FFT_SIZE)
export function createTransform(size: number): (real: Float64Array, imaginary: Float64Array) => void; // size: a power of 4

// onsets.ts
export const ONSET_RATE = 100;
export const ONSET_BANDS = 6;
export class OnsetListener {
  add(mono: Float32Array, frames: number): void;
  /** `ONSET_BANDS` values for each hundredth of a second. */
  finish(): Float32Array;
}

// tempo.ts
export interface HeardTempo {
  readonly tempo: number;        // beats a minute, unrounded
  readonly strength: number;
  /** How well the second weakest quarter of the song follows it, from 0 to 1. */
  readonly fit: number;
  readonly isSure: boolean;
}
export function findTempo(onsets: Float32Array): HeardTempo | null;  // null under 10 seconds or in silence
export function findFirstBeat(onsets: Float32Array, tempo: number): { frame: number; sureness: number };

// made-beat.ts
export type BeatStyle = "afrobeats" | "amapiano" | "trap" | "worship" | "pop";
export function madeBeat(style: BeatStyle, seconds: number, options: { key: SongKey; tempo: number; cents?: number }): Float32Array[]; // left, right
```

**Fixed values**

- Onsets: Hann windows of 2,048 around every 480th frame. For each bin `log(1 + 100 × magnitude / 32)`, and only how much it rises since the last window. Averaged over the bins between 20, 150, 400, 1,000, 3,000, 7,000 and 16,000 Hz.
- One curve: every band divided by its own mean (bands with a mean below 1e-6 left out), cut at its 99th percentile, added up, minus its moving mean over one second, scaled to a deviation of 1.
- Spectrum `S`: the curve under a Hann window, filled up to 262,144 values, magnitudes divided by the sum of the window, read between bins in straight lines.
- Score of a tempo with `f` beats a second: `S(f) + S(2f) + S(4f) + 0.7 S(8f) + 0.5 S(f/2) + 0.5 S(f/4)`, times `exp(−½ (log2(tempo / 115) / 0.9)²)`. Tried at 12,000 tempos from 60 to 200, evenly spaced in ratio.
- Fit of a quarter: its own spectrum at `f`, `2f` and `4f`, each against its strongest value within 10 %; the best of the three counts.
- Sure: strength above 0.25 and fit above 0.5.
- First beat: the bands (cut as above) laid over each other in 48 parts of a beat, smoothed over 3. The strongest part is the beat, 6 ms are taken off, and `sureness` is 1 minus the strength half a beat later divided by its own, at least 0.

**Steps**

- [ ] `madeBeat` from the five patterns of the prototype: drums, a bass on the root and the fifth, and chords or plucks from the key, with a fixed random seed.
- [ ] Failing tests:

```ts
// fft: the existing tests, plus
it.each([64, 1_024, 4_096])("finds a tone in %d values")          // all of its strength in the right bin, 1e-9
// tempo
it.each(styles)("hears the tempo of %s")                           // at 60, 75, 92.5, 104, 128, 150, 180: it, its half or double within 0.05 %, isSure
it("fits the last beat as well as the first")                      // 5 minutes at 103.7: off by less than 20 ms at the end
it("is not sure of a beat that changes its tempo")                 // 60 s at 125, then 60 s at 128
it("is not sure of noise")
it("says nothing about silence, or less than 10 seconds")          // null
it("knows where the beats fall")                                   // pop, trap and amapiano with 0, 100 and 333 ms before them: within 10 ms
it("does not depend on how the sound comes in")                    // blocks of 128 and 12,000 frames: equal
```

- [ ] Run `cd packages/engine && npx vitest run src/core/beat src/core/voice`. Expected: the new ones fail, as nothing is there. Then the code, then PASS.
- [ ] Commit: `feat(engine): hear the tempo of a beat`

---

### Task 2: The key of a beat

**Files:** Create `core/beat/{held-notes,key-profile,study-beat}.ts` with tests. Modify `core/index.ts`.

**Interfaces**

- Consumes: `OnsetListener`, `findTempo`, `findFirstBeat`, `createResampler`, `RealSpectrum`, `SongKey`.
- Produces:

```ts
// held-notes.ts
export interface HeldNotes {
  /** The share of each of the twelve notes, C first. Adds up to 1, or all 0 without any. */
  readonly middle: Float64Array;
  readonly bass: Float64Array;
  readonly tuningCents: number;      // −50 to 50
  readonly tuningSureness: number;   // 0 to 1
  /** How much of the sound in the middle holds its pitch, from 0 to 1. */
  readonly heldShare: number;
}
export class NoteListener { add(mono: Float32Array, frames: number): void; finish(): HeldNotes }

// key-profile.ts
export function findKey(notes: HeldNotes): { key: SongKey; sureness: number; isSure: boolean };
export function hasSameNotes(a: SongKey, b: SongKey): boolean;

// study-beat.ts
export interface BeatStudy {
  /** Null when not sure. */
  readonly key: SongKey | null;
  readonly tempo: number | null;
  /** How far the beat is from concert pitch. 0 when not sure, or too little to hear. */
  readonly tuningCents: number;
  readonly firstBeatFrame: number;
  /** From 0 to 1 each. */
  readonly sureness: { readonly key: number; readonly tempo: number; readonly tuning: number; readonly firstBeat: number };
}
/** Yields how far it is, from 0 to 1, after every quarter of a second of sound. */
export function* studyBeat(source: FrameSource): Generator<number, BeatStudy>;
```

**Fixed values**

- Both channels are added up and halved. Middle: at 6,000 Hz, windows of 2,048 every 1,024, 200 to 2,200 Hz. Bass: at 2,000 Hz, every 512, 32 to 280 Hz. Hann windows, magnitudes divided by 512.
- A peak is a bin that is louder than both neighbours and above 1e-5; its pitch and strength come from a parabola through the logarithms of the three.
- **Held:** a peak counts only as strongly as it is also there in every one of the 3 windows before it, or every one of the 3 after it (bass: 1), within 20 cents; the better side counts, and never more than the peak itself. This is what keeps drums out.
- In each window peaks are measured against the loudest held one, or against 3 % of the 90th percentile of all windows if that is more. Peaks below 0.03 (bass: 0.2) are left out.
- Tuning: the direction of the sum of all held middle peaks, each as an arrow that turns once per semitone. `tuningSureness` is the length of that sum against the sum of the lengths. The bass uses the tuning of the middle.
- Each peak goes to its nearest note after that shift, with `exp(−(distance in semitones / 0.2)²)` of its strength.
- `heldShare`: the held strength in the middle divided by all of it.
- Score of a key with root `r`: `start + Σ middleWeight[i] × (12 × middle[(r + i) % 12] − 1) + Σ bassWeight[i] × (12 × bass[(r + i) % 12] − 1)`, then a softmax over all 24. Sureness is the chance of its notes: a major key together with the minor key that shares them.
- The weights, learned from 312 songs of GiantSteps+, from the root up:

```ts
major: { start: -0.95,
  middle: [2.15, -2.26, 0.55, -1.26, 2.26, -0.29, -1.11, 2.84, -1.25, -0.14, -1.59, 0.1],
  bass: [0.75, -0.02, -0.24, -0.42, -0.05, 0.09, -0.21, 0.28, -0.03, -0.01, -0.3, 0.15] },
minor: { start: 0.95,
  middle: [2.54, -2.19, 0.61, 1.2, -0.14, -0.36, -1.13, 2.65, -0.67, -1.92, 0.74, -1.32],
  bass: [0.7, -0.26, -0.19, 0.26, -0.21, -0.25, -0.11, 0.32, 0, -0.31, 0.13, -0.06] },
```

- A key is sure with sureness above 0.65, `heldShare` above 0.25 and `tuningSureness` above 0.035. Tuning is sure above 0.05, and counts from 10 cents.

**Steps**

- [ ] Failing tests:

```ts
// held notes
it("puts a held A at A")                          // 440 Hz: middle[9] > 0.99, tuning within 1 cent
it("hears a low C in the bass")                   // 65.41 Hz: bass[0] > 0.99
it("finds how far a chord is from concert pitch") // −45, −20, 0, 35 cents: within 2
it("leaves out what does not last")               // 30 kicks and snares over a held chord: shares within 0.05 of the chord alone
// key
it.each(24 keys)("hears %s")                      // madeBeat worship, amapiano, trap, pop, 40 s each: whenever sure, its notes are right; sure for at least 9 of 10. afrobeats: only that it is never wrong when sure
it("is not sure of drums alone")                  // the drums of each style
it("is not sure of silence or noise")
it.each([["C major", "A minor", true], ["C major", "C minor", false], ["F# major", "Eb minor", true]])("knows whether %s and %s share their notes")
// study
it("keeps concert pitch when it is not sure, or less than 10 cents off")  // 6 cents: 0; 30 cents: 28 to 32
it("knows a 5-second loop by its key only")       // tempo null
it("survives a voice alone, silence and one frame")
it("reports how far it is, and never goes back")
```

- [ ] Run `npx vitest run src/core/beat`. Expected: fail, then the code, then PASS.
- [ ] Commit: `feat(engine): hear the key and the pitch of a beat`

---

### Task 3: Checked with real beats

**Files:** Create `testing/real-beats.ts`, `core/beat/real-beats.test.ts`, `docs/spikes/2026-12-29-key-and-tempo.md`. Modify `apps/web/src/app/licences/page.tsx`.

**Interfaces — Produces:** `realBeats: readonly { name: string; group: "song" | "loop" | "drums"; key: SongKey | null; tempo: number | null }[]` and `readRealBeat(name): Float32Array[]`, from the folder in `BEATS_DIR` with 16-bit WAV files and a `beats.json` in the same form. Without the folder the tests are skipped, like those with `VOCALS_DIR`.

**Steps**

- [ ] Outside the repository, a folder with the 78 songs held back, the 20 exact songs (with a key only where it never changes), the 84 loops with a key in their title and the 39 drum loops.
- [ ] Tests over the whole folder, one result per group:

```ts
it("is right where it is sure, for whole songs")   // notes ≥ 0.88, name ≥ 0.8, tempo or its half or double ≥ 0.94; sure of the key ≥ 0.55, of the tempo ≥ 0.9
it("is right about loops most of the time")        // notes ≥ 0.72, tempo ≥ 0.85
it("is hardly ever sure of a key in drums")        // 2 of 39 at most
it("studies ten minutes in 20 seconds")            // ten minutes put together from songs, on one core
```

- [ ] Run in four parts with `--shard`. Expected: PASS. The code should repeat the prototype's results within 3 points; if it does not, look for the difference before anything else, and never move a limit to pass.
- [ ] The document: the tables above again with the numbers of the real code, what was tried and dropped, and credit to the makers of all four datasets as Zenodo names them. The licences page gets "GiantSteps+ EDM Key Dataset, CC BY-SA 4.0: the numbers that recognise a key were learned from its labels", with a link.
- [ ] Commit: `test(engine): check key and tempo with real beats`

---

### Task 4: A key from singing, and both in the worker

**Files:** Create `core/pitch/sung-key.ts` with a test, `web/worker/study-beat-asset.ts` with a test. Modify `web/{protocol,engine-client}.ts`, `web/worker/engine.worker.ts`, `core/index.ts`.

**Interfaces**

- Consumes: `chooseNotes(pitch, null)`, `studyBeat`, `VoiceLibrary.prepare`, `AssetPool`, `yieldToEvents`.
- Produces:

```ts
/** Yields after each shift it tried. Null when not sure. */
export function* findSungKey(pitch: Float32Array): Generator<number, SongKey | null>;

interface EngineClient {
  /** Listens to a beat. Takes seconds, and can be called off. */
  studyBeat(beat: AssetRef, options?: TaskOptions): Promise<BeatStudy>;
  /** The key a vocal is sung in, or null if that is not clear. */
  hearKey(vocal: AssetRef): Promise<SongKey | null>;
}
```

**Fixed values**

- The melody is chosen at 20 shifts from −50 to 45 cents; the one with the smallest mean distance from what was sung counts, where a hop can add 1 semitone at most.
- The time spent on each of the twelve notes is compared (as a correlation) with major `[5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4]` and minor `[5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4]` in all 24 keys.
- Sure: at least 5 seconds sung, at least 4 notes with more than 4 % of the time each, and more than 0.15 ahead of the best key with other notes.
- `studyBeat` in the worker reads the beat like `measureLoudness` does: it gives way to other work after every step, checks its signal, and always lets go of the file.

**Steps**

- [ ] Failing tests:

```ts
it.each(["C major", "A minor", "F# major", "Eb minor"])("hears a tune in %s")   // a synthetic singer, also 30 cents off
it("is not sure of one note, three notes, or speech")                           // null
it("studies a stored beat, and lets go of it")                                  // the file can be removed afterwards
it("stops when it is called off, and lets go of the beat")                      // rejects with "cancelled", at the latest after one step
it("answers playback in between")                                               // another call resolves before the study does
// with VOCALS_DIR
it("hears the key of real singing")                                             // where sure, notes right ≥ 0.88; sure ≥ 0.75
```

- [ ] Run `npx vitest run src/core/pitch src/web`. Expected: fail, then the code, then PASS. For a 10-minute vocal `findSungKey` takes under 2 s, and the worker gives way after every shift.
- [ ] Commit: `feat(engine): hear the key of a singer, and study beats in the worker`

---

### Task 5: Tuning and echoes that follow

**Files:** Modify `core/pitch/pitch-effect.ts`, `core/params.ts`, `core/sound/delay-effect.ts`, `core/index.ts`, `packages/presets/src/{clean-vocal,styles,tuned}.ts`. Create `core/sound/note-lengths.ts`. Tests beside each.

**Interfaces — Produces:**

```ts
// params.ts: `isFromSong?: true` moves to every kind of control
interface SpecBase {
  /** Shown only while the sound follows a tempo (true), or only while it does not (false). */
  readonly isInTime?: boolean;
}

// pitch-effect.ts
export interface SongTuning { readonly key: SongKey | null; readonly isPicked: boolean; readonly tuningCents: number }
export function withSongTuning(modules: Modules, tuning: SongTuning): Modules;   // replaces withSongKey
/** A beat between two notes has two names. This is its offset seen from the given key. */
export function tuningFor(key: SongKey | null, heard: { key: SongKey | null; tuningCents: number }): number;

// note-lengths.ts
export const NOTE_LENGTHS: readonly { name: string; label: string; beats: number; isTriplet: boolean }[];
export function nearestNote(milliseconds: number, tempo: number): string;      // straight or dotted
export function noteMilliseconds(name: string, tempo: number): number;

// delay-effect.ts: params + followsBeat (switch, "Follow the beat", default false),
//   note (choice, "Note length", ["nearest", ...names], default "nearest", isInTime: true); timeMs gets isInTime: false
export function withTempo(modules: Modules, tempo: number | null): Modules;
export function followsTempo(modules: Modules): boolean;
```

**Fixed values**

- `tuningCents`: a number from −65 to 65, default 0, from the song. Notes are chosen and the curve is drawn as if the voice were that much lower; the robot's tone is that much higher. At 0 nothing is computed differently, to the last bit.
- `tuningFor`: the heard offset, unless it is more than 35 cents and the notes of the picked key are those of the heard key one semitone towards it (up for a positive offset). Then 100 cents are taken off (or added). So a beat at +48 cents from A minor is at −52 from B♭ minor.
- Changed after the final review: a beat between two notes may have an unsure or wrong key. So the study also keeps `likelyKey`, the best guess, and `tuningFor` takes the direction whose key has more notes in common with the picked one. A key from the singing comes with the singer's own offset (`SungKey`), and `tuningNear` keeps the tuning within 50 cents of it. `tuningCents` goes from −100 to 100.
- A robot gets the key only if it was picked. Its tuning it always gets.
- Notes: 1/32, 1/16, 1/8, 1/4, 1/2, 1/1; dotted 1/16, 1/8, 1/4; triplets of 1/16, 1/8, 1/4. Labels like "1/8", "1/8 dotted", "1/8 triplet". A beat is 1/4.
- Nearest is by ratio, and only among notes that last 20 to 1,000 ms at this tempo. A note picked by hand that is longer than 1,000 ms is halved until it fits.
- `withTempo` sets `timeMs` in every Delay that follows, and changes nothing without a tempo.
- Every echo in the approved sounds gets `followsBeat: true`. Nothing else about them changes.

**Steps**

- [ ] Failing tests:

```ts
// tuning
it("sounds the same to the last bit at concert pitch")
it.each([-52, -20, 30, 48])("tunes to a beat that is %d cents off")            // a held note ends within 3 cents of a note + offset, harmonies and robot too
it.each([["A minor", 48], ["Bb minor", -52], ["C major", 48], ["D minor", 48]])("sees a beat 48 cents above A minor from %s as %d cents off")
it("keeps a robot on the note that was sung most, unless the key was picked")
// echoes
it.each([[145, 104, "1/16", 144.2], [145, 100, "1/16", 150], [290, 104, "1/8", 288.5], [380, 104, "1/8 dotted", 432.7], [180, 140, "1/16 dotted", 160.7]])("moves %d ms at %d beats a minute to %s")
it("never picks a triplet by itself")
it.each([40, 240])("keeps every note between 20 and 1,000 ms at %d")
it("changes nothing without a tempo, or in an echo that does not follow")
it("ends the song when the echoes in time have faded")                          // tempo 40, longest note: the last 50 ms are 75 dB down
// presets
it("follows the beat in every echo")
```

- [ ] Run `npx vitest run src/core` in two shards, and `pnpm --filter @howlsai/presets test`. Expected: PASS, and `git status` shows no golden file.
- [ ] Commit: `feat(engine): tuning and echoes follow the beat`

---

### Task 6: Who wins

**Files:** Create `apps/web/src/features/projects/song-facts.ts` with a test. Modify `projects/project.ts` and its test.

**Interfaces — Produces:**

```ts
interface Beat extends AudioAsset { name: string; readonly study?: BeatStudy }              // missing: not heard yet
interface Vocal extends AudioAsset { readonly sungKey?: SongKey | null }                    // missing: not heard yet; null: not sure
interface Project {                                                                         // `key` goes
  readonly pickedKey: SongKey | "nearest" | null;
  readonly pickedTempo: number | null;
  /** The key of a new beat that differs from the picked one, until the user decides. */
  readonly offeredKey: SongKey | null;
  /** False in projects from before the studio could listen, until their audio changes. */
  readonly isHeard: boolean;
}

// song-facts.ts
export function songKey(project): { key: SongKey | null; from: "picked" | "beat" | "singing" | null };
export function songTempo(project): number | null;
export function songTuning(project): SongTuning;
export function isUnsureOfKey(project): boolean;     // everything there is was heard, nothing was picked, and neither has a key, whatever the sound
export function usesTempo(project): boolean;         // a beat, and an echo that follows
// project.ts
export function withPickedKey(project, key: SongKey | "nearest"): Project;   // also ends an offer
export function withPickedTempo(project, tempo: number): Project;            // 40 to 240, two decimals
export function withBeatStudy(project, beatId: string, study: BeatStudy): Project;
export function withSungKey(project, vocalId: string, key: SongKey | null): Project;
```

**Rules**

- Key: picked, else the beat's, else the singing's. Tempo: picked, else the beat's. Tuning: `tuningFor` the key in use, only with a beat that was heard.
- `songKey` gives a robot sound only a picked key, so that the menu never shows one it ignores.
- A new beat takes the picked tempo, the offer and its study with it; the picked key stays. A new vocal takes only `sungKey` with it.
- An offer is made when a study arrives, a choice is there, and its notes differ from the beat's key. A choice made later ends it, and nothing brings it back.
- An answer for a beat or vocal that is no longer in the project changes nothing.
- `completeProject`: without `pickedKey`, a stored `key` becomes the picked one, and `isHeard` is false. Adding or changing the beat, and any new vocal, sets it to true. While it is false, `songKey` and `songTempo` only know what was picked.

**Steps**

- [ ] Failing tests:

```ts
it("takes the key that was picked, then the beat's, then the singer's")
it("goes back to the singer's key when the beat is taken away")
it("keeps a picked key with a new beat, and offers the new one")
it("offers nothing when the new beat has the same notes")          // A minor picked, C major heard
it("counts nearest note as a choice")
it("does not offer the beat's key to someone who corrected it")    // study, then pick, then a reload through completeProject
it("keeps a typed tempo until the beat changes")
it("ignores what was heard about a beat that is gone")
it("opens an older project with the same sound")                   // toRenderSession equal to before, with and without a key, with a beat
it("listens to both tracks of an older project once one changes")
it("does not show a heard key for Robot")
```

- [ ] Run `pnpm --filter web test`. Expected: fail, then the code, then PASS.
- [ ] Commit: `feat(web): know where the key and the tempo come from`

---

### Task 7: Listening in the background

**Files:** Modify `studio/studio-store.ts`, `studio/fakes.ts` and `studio-store.test.ts`.

**Interfaces — Produces:** in `StudioState`: `isListening: boolean` (to the beat); `setKey(key: SongKey | "nearest")`; `setTempo(tempo: number)`. `fakes.engine.studyBeat` and `hearKey`.

**Rules**

- After any task and on opening, when `isHeard`: the voice first (as now), then the beat if it has no study, then the key of the vocal if it has none. One at a time.
- Answers are saved with `commit`, show at once and reach playback without a stop.
- Every task except an export first calls the listening off and waits until it has let go. It starts again afterwards. Leaving the studio calls it off too.
- An export waits for the listening, and can be called off meanwhile.
- After a failure the studio goes on as if it were not sure, and tries again on the next visit. Only what should never happen goes to the console.

**Steps**

- [ ] Failing tests:

```ts
it("hears a new beat while it can already be played")            // phase idle, play works, then the key and tempo reach player.update
it("does not listen twice")                                      // a reload with a stored study: studyBeat not called
it("lets go of a beat before it is deleted")                     // removeBeat: abort seen, then "delete beat-1"
it("does not put an old answer on a new beat")
it("listens again after a recording")
it("exports with what it hears")                                 // exportSong called after studyBeat resolves, with its key and echo time
it("gives up waiting when the export is called off")
it("leaves an older project alone until its audio changes")
it("goes on without a key when listening fails")
```

- [ ] Run `pnpm --filter web test`. Expected: fail, then the code, then PASS.
- [ ] Commit: `feat(web): listen to the beat in the background`

---

### Task 8: What the user sees

**Files:** Create `studio/{tempo-field,beat-news}.tsx`. Modify `studio/{key-menu,sound-cards,mix-controls,effect-controls,adjust-panel}.tsx`.

**Copy and behaviour**

- **Key row:** beside the menus "from your beat" or "from your singing", nothing for a picked key. When unsure: "Not sure about the key. Pick it if you know it." The hint about harmonies stays as it is.
- **Tempo:** a text field "Tempo" with `inputmode="decimal"`, taken over with Enter or on leaving. A comma counts as a point. Below 40 or above 240 it becomes 40 or 240; nonsense and an empty field bring the last value back. Shown without decimals when within 0.05 of a whole number, else with one. Buttons "½" and "×2", named "Half tempo" and "Double tempo", disabled where they would leave the range. Without a tempo the field is empty with "Not sure about the tempo. Type it if you know it.", and while listening it is empty without a doubt.
- **Beside the beat's name,** in one status region: "Listening to your beat"; the doubt about the key, if the sound that is on shows no key row; "Your beat is a little higher than concert pitch, so tuning follows it" (or "lower"), while it does; and the offer "Your new beat sounds like F minor." with the buttons "Use it" and "Keep A minor" (or "Keep nearest note"). After either, the focus goes to the beat's name.
- **Adjust, Delay:** the switch "Follow the beat". While it is on and there is a tempo, the menu "Note length" is there and Time is not. It shows the note in use, also when it was found by itself.
- All of it is disabled while the studio is busy, as the key menu is now.

**Steps**

- [ ] Component logic that can be tested without a browser goes into `lib/tempo-text.ts`: `toTempoText(tempo)`, `fromTempoText(text): number | null`. Failing tests: `"92,5"` → 92.5, `" 104 "` → 104, `"0"` → 40, `"999"` → 240, `""`, `"abc"`, `"-5"` → null; 103.98 → `"104"`, 92.5 → `"92.5"`.
- [ ] The components. Screenshots at 360 and 1,280 px of: a key from the beat; not sure; the offer; Delay with a note length. Look at them before going on.
- [ ] Run `pnpm lint && pnpm typecheck && pnpm --filter web test`. Expected: PASS.
- [ ] Commit: `feat(web): show the key and the tempo of the beat`

---

### Task 9: The whole way through

**Files:** Create `apps/web/e2e/beat.spec.ts`. Modify `e2e/{audio,studio,tuning.spec,keyboard.spec}.ts`, `README.md`, the design's status and `docs/testing/phone-checklist.md`.

**Steps**

- [ ] Browser tests, with a made-up beat of 20 s written to WAV by `e2e/audio.ts`:

```ts
test("a beat sets the key and the tempo")                         // A minor, 104: menus and field say so, "from your beat"
test("tuning uses the key of the beat")                           // the exported notes are those of A minor
test("the echo of an exported word is in time with the beat")     // Afro Snap at 100: 150 ms ± 1 between the word and its echo
test("a beat between two notes is followed")                      // 40 cents up: tuned notes within 5 cents of the beat's
test("a picked key stays when the beat changes, and the new one is offered")
test("a corrected key and a typed tempo are still there after a reload")
test("the beat can be removed while the studio listens")          // no error, and no file left in "audio"
test("singing without a beat sets the key")
test("a project from before sounds the same")                     // its export is equal, sample by sample
test("key, tempo and offer work with the keyboard and at 360 px") // no sideways scrolling, targets of 44 px
```

- [ ] Tests that relied on "Nearest note" without picking it now pick it. Nothing else about them changes.
- [ ] The whole suite on the built app, the engine in two shards, and the checks with real singing and real beats. Expected: PASS. Speed of all presets with a beat that is 30 cents off: 20 times real time or better.
- [ ] The README says what the studio hears by itself; the phone checklist gets "add a beat while it plays" and "study a 5-minute beat, note the time".
- [ ] Commit: `test(web): key and tempo from the beat, the whole way through`
