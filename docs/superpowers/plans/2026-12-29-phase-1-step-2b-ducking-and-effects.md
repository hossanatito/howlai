# Phase 1, step 2b: Ducking and Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The beat makes room while you sing, and one tap makes a raw take sound finished: clean, even, bright and in a space of its own.

**Architecture:** Ducking and the gate work out their gain curves up front, from the stored waveform and the study of the voice, so they react ahead of time and sound the same after a seek. Seven sound effects follow the effect interface from Phase 0. A preset gains a trim, so that switching presets changes the sound and not the volume.

**Tech Stack:** as before. No new dependencies; every effect is our own code.

**Spec:** [Phase 1 design](../specs/2026-12-28-phase-1-core-studio-design.md), "Signal path", "Effects" and the second part of step 2 of its build order

**Three differences from the design:**

1. **Ducking listens to the recording, not to the finished voice.** The dip then starts just before a word, echoes and reverb do not hold the beat down, and it works at once in every existing project.
2. **The gate needs no figures scaled by the level.** It compares the take only with itself.
3. **"Every preset within 1 LU" becomes: songs within 1.5 LU, everything else within 2.** The prototype held 1 LU on 35 of 35 song clips with two presets and on 33 of 35 with the third. The misses are singing exercises that swing from very quiet to very loud, where evening out is the compressor's job. Step 4 already plans to even out the rest for "hold to hear the original".

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer. Nothing in `process` allocates. Results never depend on block size: anything done "every N frames" counts frames since the reset, never blocks.
- **Nothing may slow down in silence.** Every filter, envelope and feedback path sets what has faded below 1e-20 to 0. Some processors are up to 50 times slower with such tiny numbers.
- Every effect passes `describeModuleContract` in mono and stereo, at its extremes too, and has a golden file.
- EQ curves within 0.5 dB, compressor and limiter against their textbook curves. Gate: no held note loses more than 0.5 dB.
- Mixes of songs land between −16 and −12 LUFS; exercises that are mostly pause or whisper may fall to −17. Every mix stays below −1 dB true peak.
- The fullest preset renders at 20 times real time or better on one core of the build machine.
- Exporting "Original" by itself, with no beat in it, stays sample-exact.
- No network requests beyond the app's own files. No GPL or AGPL code. Never write "Auto-Tune".
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- Sung clips stay out of the repository. No preset ships before the founder has heard it.

**Left for later:** noise cleanup, doubler, robot, lo-fi, harmony (step 3); controls for single effects, "hold to hear the original", the output meter (step 4); the final twenty presets (step 5). Delay times follow the tempo in Phase 2.

## Measured before planning

A throwaway prototype of everything below ran on the 71 VocalSet clips, each brought to −16 LUFS. These numbers are why the values are fixed.

| Question | Result |
| --- | --- |
| Does the beat dip when it should? | Down for 95 to 98% of what is sung, up again in 91 to 96% of rests over 0.8 s, also with hiss 18 dB below the voice |
| What 3 dB of ducking does to a mix | Median −15.3 LUFS instead of −14.3. All songs stay at −15.7 or louder. Eight exercises land between −16 and −16.7, and a whisper that would need more than 24 dB of boost lower still |
| Does the gate hurt the voice? | Held notes lose 0.00 dB. Consonants lose nothing at the median and 3.3 dB at worst, with heavy hiss. Rests go down by 6 to 12 dB at the median |
| The gate on a take in which no note is recognised, like rap or a whisper | With the noise line alone, a loud part once lost 18 dB. Keeping the line 20 dB below the loud parts, at least: 0.03 dB at worst |
| Common digital EQ filters against the analogue curve | Off by 0.6 to 2.4 dB for bells above 4 kHz and shelves above 8 kHz. The matched filters of Task 3 stay within 0.5 dB in the ranges set there |
| Changing an EQ band while it plays | Sliding the filter's numbers jolts the sound, up to 29 times its normal movement. Fading from the old filter to the new: 1.02 times |
| Automatic make-up in four very different compressor settings | The same as undoing the compression of a steady level of −9.3 to −11.6 dB. −10.5 chosen, so loudness stays within 1 dB |
| De-esser at full strength | "S" sounds lose 5.5 dB of harshness at the median. Sung notes lose 0.00 dB at the median, 0.4 dB in the worst 1% |
| Harshness from saturation (aliasing), 18 dB of drive | Without oversampling −18 dB. Twofold −38, fourfold with 16 taps per point −83, eightfold −94. Fourfold is already far below hearing, so it is chosen |
| Reverb | Length right within 10% at 500 Hz. Six diffusers per side instead of four: smooth after 15 to 65 ms, depending on size, instead of 18 to 165. Left and right are at most 3% alike. No single note rings out by more than 12.7 dB, where plain noise shows 9 to 10 |
| Speed of each, one core | EQ 698 times real time, compressor 565, de-esser 1,214, saturation 76, delay 890, reverb 120. Three draft presets: 38 to 76 |

## Review Focus

1. Rap, talk or a whisper, where no notes are found: the gate must not swallow words, and the beat still dips. (Task 1, Task 2)
2. A take with no pause at all, or one that starts or ends in the middle of a word: nothing is cut off, and the beat does not pump. (Task 1, Task 2)
3. Changing presets, or the ducking slider, during a loud passage: no click, no jump in loudness, and the song stays in place. (Task 1, Task 3, Task 9)
4. A project from before this step, and a take whose study was saved by the last version: opens, ducks by 3 dB, and studies the voice again without asking. (Task 1, Task 2)
5. The end of a song with long echoes or reverb: it rings out in the file and in the preview, and long silence does not slow anything down. (Task 3, Task 7, Task 8)

## File structure

```
packages/engine/src/core/
  level/ducking.ts              DuckCurve
  gate/gate-curve.ts            when the gate is open
  gate/gate-effect.ts
  sound/filter.ts               designFilter, FilterRun: used by EQ, saturation and tests
  sound/eq-effect.ts
  sound/compressor-effect.ts
  sound/de-esser-effect.ts
  sound/saturation-effect.ts
  sound/delay-effect.ts
  sound/reverb-effect.ts
  sound/limiter-effect.ts
  effects.ts                    gate, pitch, then the sound effects in the order above
```

Each effect file exports one `ModuleDefinition`. Values that glide do so over 480 frames unless a task says otherwise.

---

### Task 1: The beat makes room

**Files:** Create `core/level/ducking.ts` and its test. Modify `core/{renderer,index}.ts`, `core/{renderer,golden}.test.ts`, `web/protocol.ts`, `web/worker/open-session.ts`; in the app `features/projects/project.ts`, `features/studio/{studio-store,mix-controls}.ts(x)` and tests; `apps/web/e2e/level.spec.ts`. New golden file `ducked-mix.wav`.

**Interfaces — Produces:**

```ts
class DuckCurve {
  constructor(peaks: Float32Array, vocalDb: number);   // the asset's waveform peaks, and the gain that levels the take
  at(takeFrame: number): number;                       // 0: the beat is untouched, 1: fully dipped. Any frame, also before the take
}
interface MixSettings { /* as before */ readonly duckDb: number }                    // 0 is off
interface RendererOptions { /* as before */ readonly vocalPeaks: Float32Array | null } // null: the beat never dips
type TrackRef = AssetRef & Pick<AudioAsset, "loudness" | "peaks">;
// app
interface Project { /* as before */ readonly duckDb: number }   // new and older projects: 3
setDuck(decibels: number): void;                               // studio store; kept between 0 and MAX_DUCK_DB = 12
```

**Fixed values**

- There is a voice in a peak (1,024 frames) if it is above −24 dB after levelling. The beat goes down from 3 peaks (64 ms) before the first to 10 peaks (213 ms) after the last.
- Per peak the curve moves 45% of the way when it goes down, 8% when it comes back. Straight lines between peaks. It covers 3 peaks before the take and runs out after its end.
- The beat's gain is `−duckDb · curve` dB. When the vocal is nudged, the start of the curve glides to its new place.
- Only "mix" mode ducks. While recording, the beat plays at its full level.
- The slider sits under "Beat level", with the label "Duck beat", steps of 0.5, "3 dB" as its text and "Off" at 0. It is there only when there is a vocal.

**Steps**

- [ ] Failing tests, then the code:

```ts
// ducking
it("goes down just before a word and comes back after it")     // peaks 0, then 0.5 from peak 20 to 40: over 0.8 at peak 20, under 0.2 at peak 80, 0 at peak 0
it("bridges the gaps between words")                           // silent for 8 peaks: never under 0.95
it("follows the level the take is played at")                  // peaks of −40 dB: 0 without gain, 1 with +24
it("is not fooled by hiss")                                    // peaks of −30 dB: 0 throughout
it("starts early for a take that begins with a word")          // at(−2,048) > 0, at(−10 s) = 0, and under 0.001 again 3 s after the end
// renderer
it("turns the beat down while there is a voice, and not after") // duckDb 6: −6 dB within 0.1 while singing, 0 dB two seconds later
it("gives the same audio from the middle as from the start")   // the existing test, with ducking
it("does not click when the vocal is nudged or the slider moves")
it("leaves the beat alone at 0 dB, without a vocal, and while recording")
// app
it("ducks older projects by 3 dB"), it("keeps the slider within its range"), it("sends it to the player at once")
```

- [ ] Browser test: a 997 Hz tone with a 3 s pause as vocal, a 440 Hz tone as beat. In the export the beat is 3 dB weaker (within 0.3) under the voice than in the pause, and equal at "Off".
- [ ] Look at the mix controls at 1,280 and 360 pixels wide.
- [ ] All unit tests, lint and typecheck pass. Commit.

### Task 2: Gate

**Files:** Create `core/gate/gate-curve.ts`, `core/gate/gate-effect.ts` and tests. Modify `core/voice/{analysis,study}.ts`, `core/effects.ts`, `testing/module-contract.ts` (its steady voice gets a level) and every test that writes out a `VoiceAnalysis`. New golden file `gate.wav`.

**Interfaces — Produces:**

```ts
interface VoiceAnalysis { /* as before */ readonly level: Float32Array }   // RMS of the recording per hop in dB, −120 at least; as long as `pitch`
const FILE_VERSION = 2;                                                   // stored after the pulses; a file of version 1 is studied again
function gateCurve(voice: VoiceAnalysis, params: { sensitivityDb: number; depthDb: number }): Float32Array;  // gain per hop
const gateEffect: ModuleDefinition;   // type "gate", stage "voice", before "pitch"; no latency, no tail
```

**Fixed values**

- Parameters: sensitivity 6 to 24 dB (12), depth 0 to 30 dB (18).
- The take's noise is the 10th percentile of `level` over hops without a note and above −110 dB. The line is `min(noise + sensitivity, loud − 20)`, where `loud` is the 95th percentile of all hops. With fewer than 100 such hops the gate stays open.
- Open where a note is sung or the level is above the line, from 6 hops before to 30 hops after. It opens in 6 equal steps, closes by 5% of what is left per hop, and starts open if it opens within the first 6 hops. Gain is `−depth · (1 − openness)` dB, in straight lines between hops.
- New parameters fade in over 480 frames. An unknown voice passes unchanged.

**Steps**

- [ ] Failing tests, then the code. Voices come from `sing` with hiss added:

```ts
it("measures the level of every hop"), it("stores it, and asks for a new study of an older file")
it("turns down what is between the notes")              // hiss at −50 dB, one second of rest: −18 dB within 0.5 after 0.6 s
it("leaves held notes alone")                           // loses less than 0.01 dB
it("opens before a consonant and stays open after it")  // 60 ms of noise at −30 dB in a rest: untouched
it("does not swallow words when no notes are known")    // the same voice with `pitch` all 0: nothing within 19 dB of the loud parts loses 0.1 dB
it("stays open in a take without pauses, and in one that is silent")
it("starts open when the take starts with a word")
it("sounds the same after a seek")
describeModuleContract(gateEffect, [{ sensitivityDb: 6, depthDb: 30 }, { sensitivityDb: 24, depthDb: 0 }]);
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 3: Filters, EQ and two new rules for every effect

**Files:** Create `core/sound/{filter,eq-effect}.ts` and tests. Modify `core/effects.ts`, `testing/module-contract.ts`. New golden file `eq.wav`.

**Interfaces — Produces:**

```ts
type Shape = "lowCut" | "highCut" | "lowShelf" | "highShelf" | "bell";
interface FilterSettings { shape: Shape; hz: number; db?: number; q?: number }      // cuts and shelves: q is 0.7071
interface FilterCoefficients { b0: number; b1: number; b2: number; a1: number; a2: number }
function designFilter(settings: FilterSettings): FilterCoefficients;
class FilterRun {                                    // one channel, transposed direct form II, 64-bit state
  constructor(coefficients: FilterCoefficients);
  next(sample: number): number;
  reset(): void;
}
const eqEffect: ModuleDefinition;                    // type "eq"
```

**How a filter is designed.** Its poles are those of the analogue filter: for a pole pair of frequency `w` (radians per sample) and damping `z`, `a2 = e^(−2zw)` and `a1 = −2 · e^(−zw) · cos(w · √(1 − z²))`, or `cosh(w · √(z² − 1))` when `z > 1`. Its zeros make it as loud as the analogue filter at 0 Hz, at its own frequency and at 24 kHz, where `m(f)` is the squared gain of the analogue filter and `p1 = sin²(πf/fs)`, `p0 = 1 − p1`, `p2 = 4 · p0 · p1`:

```
A0 = (1 + a1 + a2)²    A1 = (1 − a1 + a2)²    A2 = −4 · a2
B0 = A0 · m(0)         B1 = A1 · m(24,000)    B2 = (m(f) · (A0·p0 + A1·p1 + A2·p2) − B0·p0 − B1·p1) / p2
W  = (√B0 + √B1) / 2   b0 = (W + √max(0, W² + B2)) / 2   b1 = (√B0 − √B1) / 2   b2 = −B2 / (4 · b0)
```

A bell or shelf that cuts is the exact inverse of the one that boosts: swap `a` and `b` and divide by `b0`. Analogue models are the usual ones, with `A = 10^(db/40)`: poles at `f` with `z = 1/(2AQ)` for a bell, at `f·√A` for a high shelf, at `f/√A` for a low shelf.

**Fixed values**

| Band | Frequency | Gain | Q |
| --- | --- | --- | --- |
| `lowCutHz` | 20 to 400 (20 is off) | | |
| `lowShelfHz`, `lowShelfDb` | 50 to 600 (150) | ±12 (0) | |
| `bell1Hz`, `bell1Db`, `bell1Q` | 100 to 6,000 (300) | ±12 (0) | 0.7 to 8 (1) |
| `bell2Hz`, `bell2Db`, `bell2Q` | 100 to 6,000 (3,000) | ±12 (0) | 0.7 to 8 (1) |
| `highShelfHz`, `highShelfDb` | 1,500 to 10,000 (8,000) | ±12 (0) | |

- A band at 0 dB is left out, so a flat EQ is bit-exact.
- New values: the old and the new set of filters run side by side and fade over 960 frames. Values that arrive meanwhile wait for the end of that fade.
- The tail lasts until the slowest band has faded by 80 dB: `ln(10⁴) / (z · w)` frames.

**Two new rules in `describeModuleContract`, for every effect including pitch**

```ts
it("does not click when its values change")
// 200 Hz at 0.25; after 0.5 s from the defaults to the case, after 1 s back. The largest |x[i] − 2x[i−1] + x[i−2]| of either change
// is at most twice the largest one while nothing changes
it("is as quick on silence as on sound")
// defaults, one channel: 1 s of noise and 30 s of silence take at most 4 times as long as 31 s of noise, best of three
```

**Steps**

- [ ] Failing tests, then the code:

```ts
it.each(bands)("%s follows the analogue curve within 0.5 dB up to 16 kHz")   // measured with the filter's response; each band at both ends of every range
it("undoes a boost with the same cut")                                     // +9 then −9 at 1 kHz: within 1e-6 of the input
it("passes audio through untouched when flat")
describeModuleContract(eqEffect, [everything up and wide, everything down and narrow, { lowCutHz: 400 }]);
```

- [ ] Watch both new rules fail on a planted fault: an effect that jumps to new values, and one that keeps its tiny numbers. Then see pitch and gate pass them.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 4: Compressor

**Files:** Create `core/sound/compressor-effect.ts` and its test. Modify `core/effects.ts`. New golden file `compressor.wav`.

**Interfaces — Produces:** `const compressorEffect: ModuleDefinition` (type "compressor", no latency, no tail).

**Fixed values**

- Parameters: `thresholdDb` −40 to 0 (−22), `ratio` 1 to 20 (3), `attackMs` 0.5 to 100 (10), `releaseMs` 20 to 1,000 (120), `amount` 0 to 100% (100).
- Curve for a level `o` dB over the threshold, with a soft knee 6 dB wide and `s = 1 − 1/ratio`: nothing below −3, `s · (o + 3)² / 12` up to +3, `s · o` above.
- The level is the louder channel's sample. The reduction is held at its peak and let go with the release time, then smoothed with the attack time, both in dB. All channels get the same gain.
- Make-up is what the curve takes off a level of −10.5 dB. `amount` blends with the untouched sound.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("follows its textbook curve within 0.5 dB")     // steady 997 Hz tone, −40 to 0 dB in steps of 5, ratios 2, 4 and 20
it("takes the attack and release time it is given") // 63% of the way after 10 and 120 ms, within 20%
it("keeps a voice about as loud as it was")         // the synthetic singer at −16 LUFS: within 1 LU at ratio 2, 4 and 8
it("treats both sides alike")                       // left loud, right quiet: the same gain on both
it("does nothing at an amount of 0")                // bit-exact
describeModuleContract(compressorEffect, [{ thresholdDb: -40, ratio: 20, attackMs: 0.5, releaseMs: 20 }, { ratio: 1 }, { amount: 50 }]);
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 5: De-esser

**Files:** Create `core/sound/de-esser-effect.ts` and its test. Modify `core/effects.ts`. New golden file `de-esser.wav`.

**Interfaces — Produces:** `const deEsserEffect: ModuleDefinition` (type "de-esser", no latency, tail 480 frames).

**Fixed values**

- Parameters: `amount` 0 to 100% (50), `hz` 4,000 to 9,000 (5,500).
- A state variable filter (trapezoidal, `k = √2`) splits each sample into low, band and high. The output is `low + k · √g · band + g · high`: untouched at `g = 1`, and a high shelf that can move with every sample below that.
- `g` is `−12 · amount · r` dB. `r` rises from 0 to 1 as the energy of `high` goes from 9 dB to 3 dB below that of the whole sound. Below −60 dB nothing happens. This compares the sound only with itself, so quiet and loud singers are treated alike.
- Energies rise in 1 ms and fall in 5. `r` rises in 1 ms and falls in 40. In stereo the louder side decides.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("tames an s")                                      // noise above 5 kHz at −25 dB: the band above 5.5 kHz loses 8 to 12 dB at 100%
it("leaves vowels alone")                             // the synthetic singer: within 0.1 dB in every 5 ms after the first 20
it("treats quiet and loud singers alike")             // the same s, 20 dB apart: the same loss within 0.2 dB
it("does nothing at an amount of 0")                  // within 1e-6
describeModuleContract(deEsserEffect, [{ amount: 100, hz: 4000 }, { amount: 100, hz: 9000 }, { amount: 0 }]);
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 6: Saturation

**Files:** Create `core/sound/saturation-effect.ts` and its test. Modify `core/effects.ts`. New golden file `saturation.wav`.

**Interfaces — Consumes:** `createSincFilter`, `designFilter`, `FilterRun`. **Produces:** `const saturationEffect: ModuleDefinition` (type "saturation", latency 16 frames, tail 480).

**Fixed values**

- Parameters: `drive` 0 to 24 dB (6), `toneHz` 2,000 to 16,000 (12,000), `mix` 0 to 100% (30).
- `tanh(drive · x)`, evened out so that a level of −14 dB stays what it was. In the prototype loudness then changed by less than 0.7 LU at the median up to 20 dB of drive, and by 1.8 at 24.
- Worked out at four points per frame. The points between frames come from `createSincFilter` with fractions 0, ¼, ½ and ¾, reach 8, cutoff 0.85 and beta 6; the way back uses the same filters.
- `toneHz` is a `highCut` on the driven sound only. The untouched sound is delayed by the same 16 frames, so the two line up.

**Steps**

- [ ] Failing tests, then the code:

```ts
it.each([1230, 3110, 5170, 7330])("adds no harshness to a tone of %i Hz")  // −6 dB, drive 18, mix 100: all that is not a harmonic, below 18 kHz, is under −75 dB
it("adds harmonics, more with more drive")                                // third harmonic of 500 Hz: −40 dB or more at drive 6, rising
it("lines up with the untouched sound")                                   // drive 0, mix 50, a tone of −40 dB at 1 kHz: within 0.1 dB
it("does nothing but delay at a mix of 0")
describeModuleContract(saturationEffect, [{ drive: 24, mix: 100, toneHz: 2000 }, { drive: 0, mix: 0 }]);
```

- [ ] If the contract's "is as late as it says" fails only because `toneHz` spreads the impulse, use `toneHz: 16000` in that case and note it.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 7: Delay

**Files:** Create `core/sound/delay-effect.ts` and its test. Modify `core/effects.ts`. New golden file `delay.wav`.

**Interfaces — Produces:** `const delayEffect: ModuleDefinition` (type "delay", output "stereo", no latency).

**Fixed values**

- Parameters: `timeMs` 20 to 1,000 (250), `feedback` 0 to 70% (30), `brightness` 0 to 100% (50), `mix` 0 to 100% (20), `pingPong` off.
- Echoes come on top of the voice, which stays as it is. At a mix of 100% the first echo is as loud as the voice, before brightness.
- Every round goes through a one-pole high cut at `800 · 15^brightness` Hz and a one-pole low cut at 200 Hz.
- Ping-pong: the first echo of both sides together is on the left, the second on the right, and so on, each `feedback` times the one before.
- A new time fades from the old echo to the new over 2,400 frames.
- The tail is `time · (1 + ⌈80 / (−20 · log10(feedback))⌉)`, or one `time` without feedback.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("repeats at the right time, each echo quieter")   // 250 ms, 50%, brightness 100: 12,000 frames apart; each 6 dB quieter within 1
it("bounces from left to right")
it("gets duller with every echo")                    // brightness 0: 5 kHz falls faster than 500 Hz
it("keeps the voice exactly as it is")               // the first 250 ms are bit-exact
describeModuleContract(delayEffect, [{ timeMs: 1000, feedback: 70, brightness: 100, mix: 100 }, { timeMs: 20, feedback: 0 }, { pingPong: true, feedback: 60 }]);
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 8: Reverb

**Files:** Create `core/sound/reverb-effect.ts` and its test. Modify `core/effects.ts`. New golden file `reverb.wav`.

**Interfaces — Produces:** `const reverbEffect: ModuleDefinition` (type "reverb", output "stereo", no latency).

**Fixed values**

- Parameters: `size` 0 to 100% (50), `seconds` 0.3 to 6 (1.5), `preDelayMs` 0 to 100 (20), `brightness` 0 to 100% (50), `mix` 0 to 100% (20). It comes on top of the voice, which stays as it is.
- On the way in: pre-delay, one-pole low cut at 150 Hz, then six all-pass diffusers in a row per side with a gain of 0.65: 142, 107, 379, 277, 601, 853 frames on the left and 151, 113, 389, 271, 617, 839 on the right, times `0.6 + 0.4 · scale`.
- Eight delay lines of 1,009, 1,193, 1,423, 1,657, 1,931, 2,269, 2,647 and 3,079 frames, times `scale = 0.5 · 4^size`. All lengths go up to the next prime. The lines feed each other through a Hadamard matrix over `√8`; even lines get the left input, odd ones the right, and lines 3, 4, 7 and 8 get it inverted.
- Each line loses `60 · length / seconds` dB per round, and more above: a one-pole filter makes 6 kHz fade in about `seconds · (0.2 + 0.7 · brightness)`.
- The first four lines swing by ±6 frames at 0.37, 0.48, 0.59 and 0.71 Hz, set every 32 frames, read with straight lines between frames.
- Out: left is `½ · diffused + l1 − l3 + l5 − l7`, right is `½ · diffused + l2 − l4 + l6 − l8`. The whole is scaled by `√(1 − mean(gain²))` of the lines, so that length and size hardly change how loud it is: at a mix of 100% the reverb is about as loud as the voice.
- `size` and `preDelayMs` fade the reverb out over 480 frames, clear it and fade it in again. The rest glides.
- The tail is `1.5 · seconds` plus the pre-delay.

**Steps**

- [ ] Failing tests, then the code:

```ts
it.each([0.5, 1.5, 3, 6])("fades in %s seconds")        // 60 dB at 500 Hz, within 12%
it("fades sooner in the highs, less so when bright")   // 6 kHz at brightness 0, 50 and 100
it("is smooth, not a row of echoes")                   // from 100 ms on, at sizes 0 and 50: every 20 ms has at least 85% of the samples beyond one deviation that noise has
it("does not ring on one note")                        // no peak over 14 dB above the average of its third of an octave, at 300 to 2,400 Hz
it("is wide")                                          // left and right correlate by less than 0.15
it("is about as loud at any size and length")          // from 1 to 6 s: within 3 dB
it("keeps the voice exactly as it is")                 // the first 20 ms at the default pre-delay are bit-exact
describeModuleContract(reverbEffect, [{ size: 100, seconds: 6, brightness: 100, mix: 100, preDelayMs: 100 }, { size: 0, seconds: 0.3, preDelayMs: 0 }]);
```

- [ ] Time it with a scratch script. Expected: over 100 times real time on the build machine.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 9: Limiter effect, trims and draft presets

**Files:** Create `core/sound/limiter-effect.ts` and its test. Modify `core/level/limiter.ts`, `core/{preset,renderer,effects}.ts` and tests, `packages/presets/src/index.ts` and its test, `features/projects/project.ts`. New golden files `limiter.wav` and `every-effect.wav`.

**Interfaces — Consumes:** every effect type above. **Produces:**

```ts
class Limiter { constructor(channels: number, ceilingDb?: number); setCeiling(decibels: number): void }  // −1 by default; aims 0.4 dB lower, as before
const limiterEffect: ModuleDefinition;                                       // type "limiter"; ceilingDb −18 to 0 (−1); latency LIMITER_LATENCY_FRAMES
interface Preset { /* as before */ readonly trimDb: number }                 // parsePreset: 0 if missing, kept within ±12
interface MixSettings { /* as before */ readonly vocalTrimDb: number }       // after the sound effects; glides
```

**Draft presets**, after Original, Soft Tune and Hard Tune in the plain list. Names are from the design; the founder judges the sound.

| Preset | Effects |
| --- | --- |
| Natural | Gate 12/12. EQ: low cut 80, 300 Hz −2, high shelf 9 kHz +2. Compressor −20, 2.5, 12 ms, 140 ms. De-esser 40. Reverb: size 35, 1 s, 15 ms, brightness 50, mix 20 |
| Trap Upfront | Gate 12/18. EQ: low cut 110, 350 Hz −3, 3.5 kHz +2.5 (Q 0.8), high shelf 9 kHz +4. Compressor −26, 5, 4 ms, 80 ms. De-esser 70. Saturation 9 dB, 12 kHz, 35. Delay 180 ms, 25, 50, mix 14, ping-pong. Reverb: size 15, 0.7 s, 10 ms, 60, mix 17 |
| Worship Hall | Gate 12/12. EQ: low cut 90, low shelf 200 Hz −1.5, 3 kHz +1.5 (Q 0.8), high shelf 10 kHz +3. Compressor −22, 3, 10 ms, 160 ms. De-esser 50. Delay 380 ms, 35, 40, mix 16. Reverb: size 85, 3 s, 35 ms, 45, mix 50 |
| Trap Snap | Pitch at speed 0, then Trap Upfront with a limiter at −4 at the end. This is the fullest preset: every effect is in it |

- Trims are set with a scratch script on the 35 song clips, so that the median change in loudness is 0 within 0.1 LU, and are written down to 0.1 dB. If a reverb or delay mix sounds or measures clearly wrong next to the prototype, correct the mix first, then the trim, and note it.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("holds a loud tone at the ceiling it is given")           // −12, −6 and 0: true peak 0 to 0.6 dB below; the existing limiter tests stay as they are
it("glides to a new ceiling")
it("reads a preset without a trim as 0, and keeps a trim within range")
it("applies the preset's trim after its effects")            // +6: twice as loud, reverb included; the beat unchanged
it("changes loudness smoothly when the preset changes")
it("can play every preset")                                  // the existing preset test; also: all effects are used by some preset
it("sends the trim of the chosen preset")                    // toRenderSession; also while the voice is not known yet
describeModuleContract(limiterEffect, [{ ceilingDb: -18 }, { ceilingDb: 0 }]);
```

- [ ] Look at the preset list with seven entries at 1,280 and 360 pixels wide.
- [ ] All unit tests, lint and typecheck pass. Commit.

### Task 10: Browser tests, real singing, speed and samples

**Files:** Create `apps/web/e2e/presets.spec.ts`. Modify `packages/engine/src/testing/real-singing.test.ts`, `docs/testing/phone-checklist.md`, the design (the three differences above).

- [ ] Browser tests, each watched failing against a planted fault:

```ts
test("every preset can be heard and exported")               // a sung-like tone: each export differs from the others and from Original, and has no sample over 0.892
test("a preset with reverb rings out in the file")           // Worship Hall: the file is longer than the take and ends in silence
test("switching presets while playing keeps the song in place") // the position goes on, playback does not stop
test("the gate quiets the room between words")               // a tone with hiss and a 2 s pause, Natural: late in the pause at least 3 dB quieter than with Original, although the compressor brings it up by 6
test("a take from the last version is studied again")        // replace the stored study by one of version 1, reopen, Hard Tune works
```

- [ ] `real-singing.test.ts`, for each clip: with the gate, no held note loses more than 0.5 dB; each preset within 2 LU of Original unless the boost hit 24 dB; true peak below −1 dB; a mix with 3 dB of ducking between −17 and −12 LUFS. Run the 71 clips in four parts side by side, and note how many are within 1 and 1.5 LU, songs and exercises apart. Expected: all 35 songs within 1.5.
- [ ] Speed: Trap Snap on a 3-minute take, one core. Expected: over 20 times real time. If not, the slowest effect moves to WebAssembly before step 3, as the design says.
- [ ] In the browser: a 3-minute mix with Trap Snap exports in under 10 s, and playback has no gaps with the engine slowed 5 times.
- [ ] Phone checklist: play the take with each preset, switch while it plays, and move **Duck beat**. No crackle, no gaps, and the song stays in place.
- [ ] Listening file for the founder, made with the real engine: two singers over a beat, first Original without ducking, then with 3 dB, then each draft preset. Say what to listen for.
- [ ] Everything passes, forced: `pnpm turbo run lint typecheck test build --force`, `pnpm format:check`, `pnpm test:e2e`. Commit and push; CI is green.
