# Phase 1, step 2a: Level Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every take plays at a good level, however quietly or loudly it was sung. The beat sits just under it without touching a slider, and no mix can distort.

**Architecture:** Loudness is measured while audio comes in, next to the waveform peaks, and kept with the asset. The renderer brings vocal and beat to a standard loudness before anything else and ends in a limiter. Exporting the Original by itself skips both.

**Tech Stack:** as before. No new dependencies.

**Spec:** [Phase 1 design](../specs/2026-12-28-phase-1-core-studio-design.md), "Signal path" and the first part of step 2 of its build order

**Scope:** Step 2 of the design is the whole mix chain. This plan is its first half, Level and the limiter, because everything after it is set against a known level. The second half gets its own plan: ducking, gate, EQ, compressor, de-esser, saturation, delay and reverb.

**One difference from the design:** it has the study of the voice find the loudness. Here it is measured while the audio is stored, so beats get it too, and Original is level the moment a take ends.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer. Nothing in `process` allocates. Results never depend on block size.
- A recording is never at risk: whatever goes wrong while measuring, the take is stored as before.
- Loudness follows ITU-R BS.1770-4, as heard from two speakers, so a mono signal counts on both sides.
- Vocal to −16 LUFS, beat to −18 LUFS, never more than 24 dB of boost. A mix aims for −14 LUFS and lands between −16 and −12.
- The mix stays below −1 dB true peak, with 5 ms of look-ahead.
- Exporting "Original" by itself, with no beat in it, stays sample-exact: no level, no limiter.
- No network requests beyond the app's own files. No GPL or AGPL code. Never write "Auto-Tune".
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- Sung clips stay out of the repository.

**Left for later:** ducking and the effects (step 2b); background noise in the study (step 3); the output meter, "hold to hear the original" and its running measure, MP3 and M4A (step 4); the limiter as an effect people can add (step 2b, same class).

## Measured before planning

A throwaway prototype ran on the 71 VocalSet clips and on a dense synthetic beat of −6.4 LUFS. These numbers are why the values below are fixed. The rows about takes, mixes and release times used a limiter target of −1 dB; it is now −1.4, which means up to 0.4 dB more limiting at the peaks. Task 6 measures them again.

| Question | Result |
| --- | --- |
| Loudness meter on test signals 1 to 5 of EBU Tech 3341 | Within 0.03 LU. Equal to ffmpeg's to 0.1 LU on the beat, before and after limiting |
| How loud real takes are | −47.6 to −9.1 LUFS, median −24. Bringing them to −16 takes −7 to +24 dB |
| How hard the limiter works on a voice alone at −16 | Not at all on 65 of 71 clips. Worst clip: 5 dB, over 1 dB for 3% of the time |
| 12 mixes of real voice and beat | −14.8 to −13.9 LUFS. Limited by 0.8 dB at the median and 3.3 dB at most |
| Release of 50, 100 or 200 ms | Distortion of a 55 Hz tone that is 6 dB too loud: 0.63%, 0.35%, 0.19%. Over 1 dB of limiting for up to 2.7%, 3.1%, 3.8% of the time. 100 ms chosen |
| Peaks between samples that the limiter misses, by a strict meter (16-fold, 64 taps) | A 32-tap filter lets through 0.16 dB on the beat, 0.36 dB on white noise. So it aims for −1.4 dB: noise then peaks at −1.03, bursts at −1.06, tones from 55 to 17,000 Hz at −1.25 or below. ffmpeg reads the loud beat at −1.3 |
| Speed of the limiter, stereo | 439 times real time on a mix at −14 LUFS, 87 times on one that is 11 dB hotter. It looks between samples only near the ceiling, which gave the same peaks as looking everywhere in a test with 24 taps |
| Measuring 10 minutes | 0.33 s in mono, 0.54 s in stereo |
| Loudness of a tuned take against the untouched one, 36 clips | Soft Tune within 0.2 LU, Hard Tune within 0.5 LU |

## Changed while building

- The limiter looks between samples with 48 taps instead of 32, so it is 264 frames late, not 256. One noise signal had made 32 look good enough; over 36 of them it missed up to 0.59 dB.
- On real singing, a mix may come out at −16.2 LUFS (one clip that sings a quarter of the time) and Original up to 0.8 LU below −16 (three clips with high notes that stick out).
- An older project saves the loudness of each track by itself, so one missing file does not keep the other from being levelled.

## Review Focus

1. A silent take, a whisper, or one much shorter than a second: silence stays silent, nothing turns into NaN, and a whisper gets at most 24 dB. (Task 1, Task 3)
2. A vocal or beat that is already as loud as a file can be, or beyond full scale: it comes down, and the mix stays under the ceiling. (Task 2, Task 3)
3. A project from before loudness was measured, or one whose audio is gone: it opens, and voice and beat sit well together. (Task 5, Task 6)
4. Seeking, nudging or moving the beat slider in a loud passage: no click, and the vocal stays in time although the limiter is late. (Task 3)
5. Which exports are untouched: Original alone and "Vocal only" with Original are sample-exact, also after a failed study. Everything else sounds like the preview. (Task 4, Task 6)

## File structure

```
packages/engine/src/
  core/level/loudness.ts     LoudnessMeter
  core/level/limiter.ts      Limiter, with its true-peak detector
  core/level/levels.ts       the standard levels, and how far a track is from them
  testing/true-peak.ts       a slow, exact peak meter for tests
```

---

### Task 1: Loudness meter

**Files:** Create `core/level/loudness.ts` and its test. Modify `core/index.ts`.

**Interfaces — Produces:**

```ts
class LoudnessMeter {
  add(block: AudioBlock, frames: number): void;  // any length; one or two channels
  finish(): number | null;                       // LUFS over everything so far; null if there is nothing to hear
}
```

**Fixed values**

- K-weighting at 48 kHz, from the standard: shelf `b = 1.53512485958697, −2.69169618940638, 1.19839281085285`, `a = −1.69065929318241, 0.73248077421585`; then high-pass `b = 1, −2, 1`, `a = −1.99004745483398, 0.99007225036621`.
- Loudness is `−0.691 + 10 · log10(power)`, with the power of both channels added up. A mono signal counts twice.
- Blocks of 400 ms every 100 ms. Leave out blocks below −70 LUFS, then those more than 10 LU below the mean of the rest.
- Audio shorter than 400 ms counts as one block of its own length. The result is `null` if no block passes or it is not a finite number.
- Keep one sum per 100 ms, never the audio.

**Steps**

- [ ] Failing tests, then the code:

```ts
it.each(ebuCases)("reads test signal %s of EBU Tech 3341 within 0.1 LU")
// 997 Hz tones, stereo. Seconds at dBFS:
//  1: 20 at −23 → −23          2: 20 at −33 → −33
//  3: 10 at −36, 60 at −23, 10 at −36 → −23
//  4: 10 at −72, 10 at −36, 60 at −23, 10 at −36, 10 at −72 → −23
//  5: 20 at −26, 20.1 at −20, 20 at −26 → −23
it("counts a mono signal on both speakers")             // test signal 1 in mono: −23
it("does not depend on how the audio is cut into blocks") // 128, 1,000 and 16,384 frames: equal numbers
it("measures audio shorter than one block")             // 100 ms of the tone at −20: within 0.5 LU of −20
it("hears nothing in silence, near silence, no audio or NaN")  // zeros, tone at −80, no add, one NaN: null
```

- [ ] `pnpm --filter @howlsai/engine test`, lint and typecheck pass. Commit.

### Task 2: Limiter

**Files:** Create `core/level/limiter.ts`, `testing/true-peak.ts` and tests. Modify `core/index.ts`, `testing/index.ts`.

**Interfaces — Produces:**

```ts
const LIMITER_LATENCY_FRAMES = 256;                      // 240 of look-ahead, 16 to see between samples
class Limiter {
  constructor(channels: number);
  process(block: AudioBlock, frames: number): void;      // in place; what comes out went in 256 frames earlier
  reset(): void;
}
// testing/true-peak.ts, sharing no code with the limiter
function truePeakDb(signal: Float32Array): number;       // 16-fold oversampling, 64 taps per phase, Kaiser window with beta 8
```

**Fixed values**

- Aim for −1.4 dB, so that what the detector misses (0.36 dB at worst) stays under −1.
- Peaks between samples: 4 phases of 32 taps, windowed sinc, Kaiser window with beta 4. Only where one of the 4 samples around the gap is above half the ceiling; elsewhere the sample itself is enough.
- One gain for all channels: the lowest gain needed anywhere in the look-ahead, let go with a time constant of 100 ms, then averaged over 240 frames.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("leaves audio below the ceiling exactly as it is, 256 frames later")
it.each(hotSignals)("keeps the true peak of %s below −1 dB")
// noise at 3 times full scale; bursts of 400 frames at 4 times; 55, 997, 7,001, 11,999 and 17,000 Hz at 2.5 times, starting at 45 degrees; silence after each
it("holds a steady tone 6 dB too loud at the ceiling")  // 997 Hz: peak between −1.5 and −1.3 dB after 100 ms
it("lets go within half a second")                      // 1 s at +6 dB, then −20 dB: within 0.1 dB of untouched 500 ms later
it("adds less than 1% distortion to a loud bass note")  // 55 Hz, 6 dB too loud
it("turns both channels down together")                 // left +6 dB, right −20 dB: the same gain on both
it("does not depend on the block size")                 // 1, 128 and 512: equal
it("forgets earlier audio on reset")
```

- [ ] Time it with a scratch script on a stereo mix at −14 LUFS. Expected: over 200 times real time on the build machine.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 3: Level and limiter in the renderer

**Files:** Create `core/level/levels.ts` and its test. Modify `core/{renderer,vocal-track,index}.ts`, `core/{renderer,golden}.test.ts`. New golden file `levelled-mix.wav`.

**Interfaces — Consumes:** `Limiter`, `LIMITER_LATENCY_FRAMES`. **Produces:**

```ts
interface TrackLevels { readonly vocalDb: number; readonly beatDb: number }  // gain that brings each track to its standard loudness
interface Measured { readonly loudness: number | null }
function chooseLevels(vocal: Measured | null, beat: Measured | null): TrackLevels;  // −16 and −18 LUFS, at most +24 dB; 0 for null
interface RendererOptions { /* as before */ readonly levels: TrackLevels | null }   // null: the audio as it is, with no limiter
```

- The vocal gets its gain before the voice effects, the beat before its slider. So the slider's 0 dB means "just under the voice".
- The beat is levelled while recording too, so voice and beat do not change places when the take is played back.
- With levels, all modes end in the limiter, "beat" and "vocal" too. The mix is rendered 256 frames ahead to make up for its delay, so `position` and `totalFrames` mean what they did.
- Seeking resets the limiter and fills its look-ahead. Its slow release starts afresh, which is the only difference between a seek and playing through.

**Steps**

- [ ] Failing tests, then the code. All existing renderer tests run with `levels: null` and must pass unchanged, golden files too:

```ts
// levels
it("brings a voice to −16 and a beat to −18, up or down")   // −30 → +14; −9 → −9
it("boosts by 24 dB at most, and leaves silence alone")     // −50 → +24; null → 0
// renderer
it("plays a quiet take and a loud beat at their standard loudness")  // tones at −38 and −6, one after the other: −16 and −18 within 0.1 LU
it("keeps vocal and beat in time through the limiter")      // quiet material: the output equals levels applied by hand, frame for frame
it("never goes over −1 dB true peak, however loud the material and the slider")  // noise at twice full scale, slider at +6
it("feeds voice effects the levelled vocal")
it("gives the same audio from the middle as from the start, where nothing is limited")
it("does not click when the beat slider moves or the vocal is nudged in a limited passage")
it("gives the same audio whatever the block size")          // the existing test, with levels
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 4: Loudness is kept with the audio

**Files:** Modify `web/protocol.ts`, `web/engine-client.ts`, `web/worker/{asset-writer,recover-take,open-session,export-wav,engine.worker}.ts`, `web/index.ts`, `core/wav.ts` and their tests, `testing/golden.ts`. Create `web/worker/measure-loudness.ts` and its test.

**Interfaces — Consumes:** `LoudnessMeter`, `chooseLevels`. **Produces:**

```ts
interface AudioAsset { /* as before */ readonly loudness: number | null }   // LUFS; null if there is nothing to hear
type TrackRef = AssetRef & Pick<AudioAsset, "loudness">;                      // AssetRef stays as it is
interface RenderSession { /* as before */ readonly vocal: TrackRef | null; readonly beat: TrackRef | null }
// EngineApi and EngineClient
measureLoudness(asset: AssetRef): number | null;                            // for audio stored before this existed
exportWav(...): File;                                                       // no longer says "clipped"; ExportedWav goes away
function encodePcm24(input: AudioBlock, frames: number, output: Uint8Array): void;
```

- The asset writer feeds the meter where it feeds the peaks: after the audio is in the file. Recovering a cut-off take measures it as well.
- `openSession` takes `levels: "standard" | "none"`. Playback always uses "standard". Export uses "none" when no effect is on and no beat is in the file: mode "vocal", or a project without a beat.
- `measureLoudness` reads one second at a time and lets the worker handle other messages in between.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("measures audio while it is stored")                 // asset writer: vocal and beat; equals LoudnessMeter on the same audio
it("keeps the take when measuring it fails")            // a meter that throws: the take is stored, loudness null
it("measures a take that was cut off")                  // recoverTake
it("measures audio that is already stored")
it("exports the original by itself sample for sample")  // the existing test, with a take at −38 LUFS; also mode "vocal" with a beat in the project
it("levels everything else")                            // a mix, and a vocal with an effect: −16 LUFS within 0.3; a muted beat counts as a mix
it("never writes a sample over the ceiling")            // replaces "says when the mix is too loud"
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 5: Project and studio

**Files:** Modify `features/projects/project.ts`, `features/studio/{studio-store,fakes}.ts` and their tests, `features/studio/key-menu.tsx`, `e2e/tuning.spec.ts` (it picks E♭ by name).

**Interfaces — Consumes:** `EngineClient.measureLoudness`. **Produces:**

```ts
/** Measures audio stored without a `loudness` (missing, not null). Returns the same project if there is none. */
function withLoudness(project: Project, measure: (asset: AssetRef) => Promise<number | null>): Promise<Project>;
```

- Opening a project measures what is missing before the studio is ready, and saves the result. If that fails, the audio plays at its own level, nothing is saved, and the next visit tries again.
- A beat measured this way gets its slider back at 0 dB, because the old value counted from the beat's own level.
- The "loudest parts are distorted" message goes away, with its test. The mix can no longer distort.
- Left over from Tune: the key menu shows both names of the black keys: C♯ / D♭, D♯ / E♭, F♯ / G♭, G♯ / A♭, A♯ / B♭. Stored keys do not change.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("measures the audio of an older project once")          // opened twice, measured once; the beat slider is back at 0
it("opens a project whose audio cannot be measured")       // idle, plays, nothing saved
it("leaves the slider of a measured beat alone")
it("sends the loudness of both tracks to the engine")      // toRenderSession
```

- [ ] Change the key menu. Look at it at 1,280 and 360 pixels wide.
- [ ] `pnpm --filter web test`, lint and typecheck pass. Commit.

### Task 6: Browser tests, real singing and samples

**Files:** Create `apps/web/e2e/level.spec.ts`. Modify `apps/web/e2e/{audio,tuning.spec}.ts`, `packages/engine/src/testing/real-singing.test.ts`, `docs/testing/phone-checklist.md`.

- [ ] Browser tests, each watched failing against a planted fault. `audio.ts` gets `strength(sound, hz, rate)`, the amplitude of one frequency, sharing no code with the engine. A 997 Hz tone at −16 LUFS has an amplitude of 0.158 and one at −18 of 0.126, in every channel:

```ts
test("a whisper and a loud beat come out well balanced")       // tone at −38 dBFS as vocal, then tone at −1 dBFS as beat: 0.158 and 0.126 within 0.3 dB
test("a loud mix stays under the ceiling")                     // full-scale noise for both, slider at +6: no sample over 0.892
test("Original by itself is exact, however quiet")             // also "Vocal only" with a beat in the project
test("a recording is measured")                                // the fake microphone with a silent beat: the 500 Hz tone has an amplitude of 0.171 (−16 LUFS) within 1 dB
test("a project from before loudness was measured is balanced") // delete `loudness` from both, slider at −12, reopen, export the mix
```

- [ ] "A vocal without notes is not changed by Hard Tune" now compares shape instead of bytes: likeness over 0.99999, because a tuned vocal is levelled.
- [ ] `real-singing.test.ts`, for each clip: Hard Tune within 1 LU of Original, true peak below −1 dB, and, unless the boost hit 24 dB, Original at standard level within 0.5 LU of −16 and a mix with noise at −18 LUFS as the beat between −16 and −12. Run it on the 71 clips in four parts side by side. Then let ffmpeg measure six exports from the browser: loudness within 0.5 LU of ours, true peak below −1 dB.
- [ ] Time a 3-minute mix in the browser: export, and gaps in playback with the engine slowed 5 times, as in Tune. Expected: no gaps, and an export that takes at most 1 second longer than before (the limiter alone needs about 0.4 s). Note the numbers in the ledger.
- [ ] Phone checklist: one take whispered and one shouted over the same loud beat. Both sit on top of it without touching a slider, and nothing crackles.
- [ ] Make a listening file for the founder with the real engine: a quiet and a loud singer over a synthetic beat, each first as Phase 0 mixed them and then levelled.
- [ ] Everything passes, forced: `pnpm turbo run lint typecheck test build --force`, `pnpm format:check`, `pnpm test:e2e`. Commit and push; CI is green.
