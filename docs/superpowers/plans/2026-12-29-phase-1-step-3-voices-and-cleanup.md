# Phase 1, step 3: Voices and Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap turns a take into a robot, a deep voice, a chipmunk or a small choir that sings in key, and the hiss of a bedroom recording goes away.

**Architecture:** The pitch effect becomes several singers that read the same take: a lead and up to two harmony voices, each with its own melody, tone and place. The study of the voice also learns what the room sounds like, and a new voice effect takes that away before anything else runs. Doubler and lo-fi are two more sound effects.

**Tech Stack:** as before. No new dependencies; every effect is our own code.

**Spec:** [Phase 1 design](../specs/2026-12-28-phase-1-core-studio-design.md), "Signal path", "Effects", "Presets" and step 3 of its build order

**Five differences from the design:**

1. **Cleanup treats a sung note more gently than a pause.** At full strength everywhere, a soft low note lost 0.7 dB. With a third of the strength while a note is sung, 0.4 dB.
2. **"No held note loses more than 0.5 dB" holds for rooms at least 30 dB below the voice.** In louder rooms a note can lose up to about 2 dB at full strength. Presets use half of that strength.
3. **Harmony without a key** turns every interval above into a fifth and every one below into an octave. Octaves stay octaves.
4. **Deep Voice and Helium move by a whole octave or not at all.** Anything between would leave the key of the beat.
5. **An effect may be mono or stereo depending on its settings.** Pitch is stereo only while it has a harmony, so all other presets stay as fast as they are.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer. Nothing in `process` allocates. Results never depend on block size.
- Whatever moves by itself (wobble, drift, hiss, scatter) is worked out from the frame of the take, never from a counter. Playing from the middle then sounds like playing from the start.
- What fades away ends at 0, through `settle`.
- Every effect passes `describeModuleContract` in mono and stereo, at its extremes too, and has a golden file. Golden files that exist now do not change, except `every-effect.wav`.
- Mixes of songs land between −16 and −12 LUFS; exercises may fall to −18. Every mix stays below −1 dB true peak. Presets keep songs within 1.5 LU of the untouched take and exercises within 2.
- The fullest preset renders at 20 times real time or better on one core of the build machine.
- Exporting "Original" by itself, with no beat in it, stays sample-exact.
- No network requests beyond the app's own files. No GPL or AGPL code. Never write "Auto-Tune".
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- Sung clips and recordings of rooms stay out of the repository. No preset ships before the founder has heard it.

**Left for later:** controls for single effects, cards, "hold to hear the original" (step 4); the other nine presets and the final tuning of all twenty (step 5); finding the key by itself (Phase 2).

## Measured before planning

A throwaway prototype of everything below ran on the VocalSet clips. For the cleanup, hiss, mains hum and one channel each of eight places from the DEMAND recordings (CC BY 4.0) were mixed in.

| Question | Result |
| --- | --- |
| Does stretching each copied pulse move the tone of a voice? | Yes. Third-octave bands land within 0.2 to 2.4 dB of where they should, over seven shifts and 12 clips |
| Does an "s" buzz when its tone is moved? | With even copies, yes: 33% pulsing. With copies that fade evenly in power and are read from scattered places: under 1% |
| Do harmonies hit their note? 35 songs | Within 50 cents of it for 99.6 to 100% of the time at the median, 96% in the worst clip |
| Do three copies of one "t" pile up? | Together +6 dB. Late by 15 and 25 ms and at 35% of the level: +0.4 dB at the median, 1.5 at worst |
| Lowest and highest singers, 80 to 1,000 Hz, moved by up to two octaves | False tones stay 59 dB or more below the voice. The highest cost most: 29 to 44 times real time per voice |
| Does the robot hold its note? | Within 1.5 cents at the median, 6.5 for 95% of the time, no jumps |
| How much cleanup takes off notes, at the full 18 dB | Untouched takes: 0.41 dB at worst, over any 0.2 s. Room 35 dB below the voice: 0.28. At 27 dB, 1 of 35 clips loses more than 0.5 (0.66). At 20 dB, 15 of 36 do, 2.1 at worst |
| How much quieter the pauses get | Hiss 14 dB, hum 18. Real places with bangs, voices and traffic: 2 to 13, because only the steady part goes |
| Does cleaned hiss warble? | Hardly: its peaks grow by 17% against plain hiss (measured as kurtosis) |
| Cleanup when no notes are recognised, like rap or a whisper | It took soft singing for noise and removed up to 11 dB. If the room must then be 30 dB below the loud parts: 0.8 dB at worst |
| A weak spot that stays | In two breathy clips, the breath between notes goes down by up to 17 dB at full strength |
| Doubler | +0.9 LU at half level. Drift: 9 cents at half, 17 at full |
| Lo-fi | Peaks come 1 to 12 frames early, because the filter smears them. Wobble: up to 31 cents at full |
| Speed, one core, not optimised | Each harmony voice 63 to 240 times real time, cleanup 186, doubler 99. Worship Harmony adds up to about 23 times real time; Trap Snap has 27 now |

## Review Focus

1. Rap, talk or a whisper, where few or no notes are found: Robot, Helium and the harmonies must not fail, go silent or stutter. (Task 1, 2, 3)
2. A take with no pause, a room that changes in the middle, or a take that is silent: cleanup must not eat the voice. (Task 4)
3. Switching between a preset with harmony and one without, or changing the key, during a loud passage: no click, no gap, the song stays in place. (Task 1, Task 2, Task 8)
4. A project and a study saved by the last version: opens, studies the voice again without asking, and sounds as before. (Task 4, Task 8)
5. Very high and very low singers in Helium and Deep Voice, with harmony on top: no harsh tones, no crackle, and still 10 times real time or better. (Task 1, Task 2)

## File structure

```
packages/engine/src/core/
  pitch/pulse-shifter.ts        TakeWindow (the last few thousand frames) and Singer (one voice reading it)
  pitch/stretched-reader.ts     reads a sound faster or slower, for tone changes
  pitch/harmony.ts              notes of a harmony
  pitch/robot.ts                the robot's note, and its buzz
  pitch/pitch-effect.ts         lead, harmonies, robot: puts the singers together
  voice/real-spectrum.ts        2,048 real samples to 1,025 bands and back
  voice/room-noise.ts           learns the noise of the room
  cleanup/cleanup-effect.ts
  sound/doubler-effect.ts
  sound/lo-fi-effect.ts
  effects.ts                    cleanup, gate, pitch, eq, compressor, de-esser, saturation, doubler, lo-fi, delay, reverb, limiter
```

Values that glide do so over 480 frames unless a task says otherwise.

---

### Task 1: Voice shift

**Files:** Create `core/pitch/stretched-reader.ts` and its test. Modify `core/pitch/{pulse-shifter,pitch-effect}.ts`, `core/{module,chain}.ts` and tests, every file in `core/sound` and `core/gate` that defines an effect, `testing/{module-contract,run-effect,test-modules}.ts`. New golden file `voice-shift.wav`.

**Interfaces — Produces:**

```ts
interface ModuleDefinition { /* as before */ output(values: ParamValues): "same" | "stereo" }   // was a fixed value
class TakeWindow {                                        // shared by all singers of one effect
  constructor(channels: number, maxFrames: number);
  add(input: AudioBlock, frames: number): void;
  reset(frame: number): void;
}
interface SingerSettings {
  curve: Float32Array;      // semitones per hop, as from tuneCurve
  formant: number;          // semitones, 0 leaves the tone alone
  lateFrames: number;       // 0 for the lead
  unsungGain: number;       // level of breaths and consonants, 1 for the lead
}
class Singer {              // replaces PulseShifter
  constructor(take: TakeWindow, voice: VoiceAnalysis);
  set(settings: SingerSettings): void;
  sing(output: AudioBlock, frames: number): void;         // after TakeWindow.add; as many channels as the take
  reset(frame: number): void;
}
class StretchedReader { setRatio(ratio: number): void; read(ring: Float32Array, mask: number, at: number): number }
```

**Fixed values**

- New parameters of pitch: `shift` −12 to 12 semitones (0), "Pitch"; `formant` −12 to 12 (0), "Tone".
- The lead's curve is `tuneCurve(…) + shift` wherever something is sung.
- With `r = 2^(formant/12)`, a copy of a pulse is read `r` times as fast, so it is `1/r` as long, but never more than 960 frames to either side. Its gain is `√(r / pitch ratio)`. At `r = 1` the code of today runs, bit for bit.
- Reading between frames: 16 taps, windowed sinc, cutoff `min(1, 0.95/r)`, a table of 512 steps, made in `setRatio`.
- What is not sung is moved in tone only when `formant` is not 0: copies on a grid of `240 / r` frames counted from the start of the take, 240 frames to either side before stretching, read around their own place plus a scatter of up to ±120 frames from a hash of the copy's number. Their fades are the square roots of the usual ones, so that power stays even.
- Latency stays 2,400 frames, the tail 480 plus the lateness of the latest singer.
- `ChainSlot.accepts` also asks that `output` stays the same. If not, the chain is built anew, and the player changes over as it does between presets.

**Steps**

- [ ] Failing tests, then the code:

```ts
// chain
it("asks to be rebuilt when an effect goes from mono to stereo")
// stretched reader
it.each([0.5, 0.8, 1.5, 2])("reads a tone %s times as fast")      // 997 Hz: within 0.1 dB and 1 Hz
it("adds no false tones when reading fast")                       // 15 kHz at ratio 2: below −60 dB
// pitch effect
it.each([-12, -5, 7, 12])("moves the pitch by %i semitones and keeps the tone")   // synthetic singer: within 5 cents; brightness as in the shifter's test of today
it.each([-6, -3, 4, 6])("moves the tone by %i semitones and keeps the pitch")     // third-octave bands within 2.5 dB of the singer with moved resonances
it("moves the tone of an s without a buzz")                       // white noise, formant 6: no lag from 60 to 480 frames is more than 5% like itself
it("adds a shift on top of tuning")
it("stays clean for the lowest and highest singers")               // 80 Hz at −12, 1,000 Hz at +12, formants 0 and ±6: all that is not a harmonic is under −50 dB
it("moves only the tone when no note is known")                   // pitch all 0, shift 12, formant 6: as loud as before within 1 dB, no gap over 5 ms
it("sounds the same from the middle as from the start")           // in unsung parts bit-exact, with formant 6
describeModuleContract(pitchEffect, [/* as before */ { shift: 12, formant: 12 }, { shift: -12, formant: -12 }, { amount: 0, formant: 6 }]);
```

- [ ] `hard-tune.wav` and all other golden files are unchanged.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 2: Harmony

**Files:** Create `core/pitch/harmony.ts` and its test. Modify `core/pitch/pitch-effect.ts`, `core/index.ts` and tests. New golden file `harmony.wav`.

**Interfaces — Consumes:** `Singer`, `tuneCurve`, `chooseNotes`. **Produces:**

```ts
const INTERVALS = ["off", "octave below", "sixth below", "fourth below", "third below", "third above", "fifth above", "sixth above", "octave above"] as const;
function harmonyNotes(notes: Uint8Array, interval: Interval, key: SongKey | null): Uint8Array;   // 0 where nothing is sung
```

**Fixed values**

- New parameters: `harmony1` and `harmony2`, one of `INTERVALS` ("off"); `harmony1Db`, `harmony2Db` −24 to 0 (−6); `harmony1Side`, `harmony2Side` −100 to 100 (−60 and 60).
- With a key, intervals count notes of the key from the tuned note: third 2, fourth 3, fifth 4, sixth 5, octave 7. Without one: octaves are 12 semitones, all others above are 7 up, all others below are 12 down. A note outside the key, which only a robot can have, counts as the note of the key just below it.
- A harmony always sings its note fully (`amount: 1`), at the lead's speed. `shift` and `formant` move it with the lead.
- The first voice is 720 frames late, the second 1,200. Their breaths and consonants are at 0.35.
- Sides use equal power: at 0 both sides get 0.707 of the voice times √2, so a centred harmony is as loud as it is in mono. The lead stays in the centre, untouched.
- `output` is "stereo" as soon as one harmony is on. A stereo take keeps its sides, and `side` becomes a balance.
- A harmony that is switched on or off, or gets another interval, fades over 480 frames.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("sings thirds and sixths that belong to the key")       // C major: C, D, E, G → E, F, G, B above; A minor below
it("sings a fifth above and an octave below without a key")
it("counts from the tuned note")                           // sung 40 cents flat: the harmony is within 5 cents
it("places each voice on its side")                        // side −100: nothing on the right but the lead
it("does not pile up consonants")                          // a click of 5 ms: under 2 dB louder than the lead alone
it("leaves the lead as it is")                             // harmonies at −24: the sum of the sides differs from the lead by what they add, no more
it("changes the key without a click")
it("stays in the background when no note is known")        // under 1 dB louder than the lead alone
it("stays clean two octaves up")                          // 1,000 Hz, shift 12, octave above: as in Task 1
describeModuleContract(pitchEffect, [/* as before */ { harmony1: "third above", harmony2: "sixth below" }, { shift: 12, harmony1: "octave above", harmony1Side: 100, harmony1Db: 0 }]);
```

- [ ] Time three voices with a scratch script. Expected: 60 times real time or better at 200 Hz, 10 or better for a singer who holds 1,000 Hz.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 3: Robot

**Files:** Create `core/pitch/robot.ts` and its test. Modify `core/pitch/pitch-effect.ts` and its test. New golden file `robot.wav`.

**Interfaces — Produces:**

```ts
function robotNote(pitch: Float32Array, name: "key" | string, key: SongKey | null): number;   // a MIDI note
class Buzz { constructor(channels: number); set(hz: number, amount: number): void; process(audio: AudioBlock, frames: number): void; reset(): void }
```

**Fixed values**

- New parameters: `robot`, a switch (off); `robotNote`, "key" or one of `KEY_NAMES` ("key"); `buzz` 0 to 100% (60).
- "key" is the root of the song's key. Without a key it is the note sung most, whatever its octave; with nothing sung, C. Of all octaves of it, the one nearest to the median of what is sung, but not below 55 Hz.
- A robot ignores speed and amount: its curve is `note − sung note` at every hop. `shift`, `formant` and harmonies count from the robot's note, so harmonies make a chord.
- Buzz is a feedback comb on the lead, one period of the final note long, read with straight lines between frames: `y[i] = x[i] + g · y[i − T]`, with `g = 0.85 · buzz`, and the result times `1 − g`. Breaths and consonants go in `√((1 + g) / (1 − g))` louder, so they stay as loud as they were.
- Tail: as before plus `ln(10⁴) / −ln(g) · 48,000 / 55` frames.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("holds one note, whatever is sung")                      // a scale with vibrato: within 5 cents everywhere after 20 ms of a note
it("takes the root of the key, or the note sung most"), it("stays in the singer's octave")
it("gives an s the note of the robot")                      // white noise, buzz 100: over 80% of the energy within 10 Hz of the note and its multiples up to 4 kHz
it("is about as loud as the take")                          // synthetic singer with breath: within 1.5 LU at buzz 0, 60 and 100
it("sings a chord with harmonies"), it("buzzes on the root when no note is known")
describeModuleContract(pitchEffect, [/* as before */ { robot: true, buzz: 100 }, { robot: true, buzz: 0, harmony1: "third above" }]);
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 4: Noise cleanup

**Files:** Create `core/voice/{real-spectrum,room-noise}.ts`, `core/cleanup/cleanup-effect.ts` and tests. Modify `core/voice/{analysis,study}.ts`, `core/{effects,renderer,vocal-track}.ts`, `testing/module-contract.ts`, every test that writes out a `VoiceAnalysis`, `apps/web/e2e/presets.spec.ts` (expects version 3, cuts the noise off the older file). New golden file `cleanup.wav`.

**Interfaces — Produces:**

```ts
class RealSpectrum {                                  // 2,048 samples; packs them into the 1,024-point transform there is
  readonly real: Float64Array; readonly imaginary: Float64Array;          // 1,025 bands
  analyse(samples: Float64Array): void;
  synthesise(samples: Float64Array): void;
}
interface VoiceAnalysis { /* as before */ readonly noise: Float32Array }   // power per band of the recording; empty if the room is silent or unknown
const FILE_VERSION = 3;                                                    // stored last, with its length in the header
function* learnRoomNoise(source: FrameSource, study: Pick<VoiceAnalysis, "pitch" | "level">): Generator<number, Float32Array, void>;
function atLevel(voice: VoiceAnalysis, gain: number): VoiceAnalysis;       // used where the renderer levels the take
const cleanupEffect: ModuleDefinition;                                     // type "cleanup", stage "voice", first; latency and tail 2,048 frames
```

**Fixed values**

- **Learning.** A quiet stretch is 9 hops in a row without a note and above −110 dB, looked for at every second hop. The room's level is the 10th percentile of all such stretches, and the noise is the average spectrum of those up to 6 dB above it, at most 400 of them, spread evenly over the take.
- The noise stays unknown with fewer than 25 such stretches, or fewer than 10 up to that line, or if the room's level is less than 20 dB below the 95th percentile of `level`. If under 10% of the hops are sung, less than 30 dB.
- **Taking it away.** Parameter: `amount` 0 to 18 dB (9). Frames of 2,048 at every multiple of 512 of the take's frames, with a sine window on the way in and out.
- Per band: `q = max(power, average)`, where the average keeps 60% of itself per frame. Gain is `√max(0, 1 − w · noise / q)`, at least `−amount` dB, with `w = 3`, or 1 if a note is sung within 3 hops of the middle of the frame. The noise and the gains are each averaged over three neighbouring bands. A gain rises at once and falls by 30% of the way per frame.
- Without known noise, or at 0 dB, the take passes bit-exact, only later.
- Broken samples: a frame that holds one is passed as silence, and the averages start afresh after it.
- `RUN_UP_FRAMES` of the vocal track goes from 2,048 to 8,192, so that averages and the robot's buzz are under way after a jump.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("gives back what it analysed")                             // noise: within 1e-9
it("learns the noise of the room")                            // singer with rests and hiss at −50 dB: every band within 3 dB
it("knows no noise in a take without pauses, in silence, and where soft singing is all there is")
it("asks for a new study of an older file")
it("turns down the hiss in a pause")                          // amount 18: 12 dB or more, after 0.3 s
it("leaves held notes alone")                                 // under 0.3 dB over any 0.2 s, hiss 35 dB below
it("cleans a take the same at any level")                     // levelled by +18 dB: the same within 0.01 dB
it("does not eat the voice when the room gets louder half way")  // hiss 20 dB up after half: notes there lose under 0.5 dB
it("sounds the same from the middle as from the start")       // within −40 dB after a jump
describeModuleContract(cleanupEffect, [{ amount: 18 }, { amount: 0 }]);   // its steady voice gets a noise
```

- [ ] Time it. Expected: 150 times real time or better. Time a nudge of the vocal while playing: one block with the longer run-up stays under 10 ms on the build machine.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 5: Doubler

**Files:** Create `core/sound/doubler-effect.ts` and its test. Modify `core/effects.ts`. New golden file `doubler.wav`.

**Interfaces — Produces:** `const doublerEffect: ModuleDefinition` (type "doubler", output "stereo", no latency).

**Fixed values**

- Parameters: `width` 0 to 100% (100), `drift` 0 to 100% (50), `level` 0 to 100% (50).
- Two copies come on top of the voice, which stays as it is, at `level` each. One is 17 ms late, on the left, the other 26 ms, on the right. At a width of 0 both sit in the centre; in between with equal power.
- Each copy's lateness moves by `drift · (130 · sin(2π·a·t + p) + 45 · sin(2π·b·t + 2p))` frames, with `t` in seconds of the take: `a, b, p` are 0.31, 0.83, 0 on the left and 0.23, 0.71, 2 on the right. Set every 32 frames, straight lines between, read with a cubic through four frames.
- A stereo input is doubled side by side: the left copy from the left. Tail: 1,430 frames.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("keeps the voice exactly as it is")            // the first 17 ms are bit-exact
it("puts one copy on each side"), it("sits in the centre at a width of 0")
it("drifts by at most 18 cents")                  // drift 100, 1 kHz tone, level 100, the copy alone
it("still sounds full in mono")                   // sum of the sides of the synthetic singer: no third-octave band loses over 6 dB
it("sounds the same from the middle as from the start")
describeModuleContract(doublerEffect, [{ width: 100, drift: 100, level: 100 }, { width: 0, drift: 0 }]);
```

- [ ] Time it. Expected: 200 times real time or better.
- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 6: Lo-fi

**Files:** Create `core/sound/lo-fi-effect.ts` and its test. Modify `core/effects.ts`, `testing/module-contract.ts`. New golden file `lo-fi.wav`.

**Interfaces — Produces:** `const loFiEffect: ModuleDefinition` (type "lo-fi", output "same", latency 240 frames, tail 48,000). `describeModuleContract(definition, cases, { peakWithinFrames = 0 } = {})`: how early the peak may be.

**Fixed values**

- Parameters: `rateHz` 4,000 to 48,000 (16,000), "Sample rate"; `wobble` 0 to 100% (30); `noise` 0 to 100% (20).
- Two `highCut` filters at `0.45 · rateHz`, then every sample is held until the next one is due: frame `i` of the take gets sample `⌊i · rateHz / 48,000⌋`. At 48,000 neither runs. New rates fade in through `FadingFilters`.
- Wobble comes first: the take is read `240 − c + wobble · (150 · sin(2π·0.7·t) + 5 · sin(2π·6.3·t))` frames late, where `c` makes up for the filters and the holding: `2 · 0.225 · 48,000 / (0.45 · rateHz) + 24,000 / rateHz`.
- Noise is hiss from a hash of the take's frame through a one-pole high cut at 6 kHz, at `0.063 · noise²` of the voice's level, which is −24 dB at full. It follows the level of the voice, up in 5 ms and down with a time constant of 100 ms, so it dies away with it. The prototype did not have it: its level is set by ear.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("cuts off above half the sample rate")          // 8,000 Hz: a tone of 6 kHz loses 15 dB or more
it("adds only the mirror tones of holding")        // 8,000 Hz, a tone of 1 kHz: 15 dB or more below it
it("wobbles by at most 31 cents")                  // wobble 100
it("hisses with the voice and dies away after it") // below 1e-4 one second after the end
it("is only late when everything is off")          // 48,000 Hz, 0, 0: bit-exact, 240 frames later
it("sounds the same from the middle as from the start")
describeModuleContract(loFiEffect, [{ rateHz: 4000, wobble: 100, noise: 100 }, { rateHz: 48000, wobble: 0, noise: 0 }], { peakWithinFrames: 16 });
```

- [ ] Engine tests, lint and typecheck pass. Commit.

### Task 7: Draft presets and the key

**Files:** Modify `packages/presets/src/index.ts` and tests, `core/pitch/pitch-effect.ts`, `core/index.ts`, `core/golden.test.ts` (`every-effect` gets cleanup, a harmony, doubler and lo-fi), `apps/web/src/features/projects/project.ts`, `apps/web/src/features/studio/key-menu.tsx` and tests.

**Interfaces — Produces:**

```ts
type KeyUse = "none" | "notes" | "harmony";                       // engine
function songKeyUse(modules: readonly PresetModule[]): KeyUse;     // "harmony": an interval other than an octave is on; "notes": tuning with an amount over 0, or a robot on "key"
function keyUse(project: Project): KeyUse;                         // app; replaces usesKey
```

- The key menu shows unless the use is "none". With "harmony" and no key it adds: "Pick a key and the harmonies sing thirds and sixths. Until then they sing a fifth above and an octave below."

**Draft presets.** Cleanup at 9 dB goes first in Natural, Trap Upfront and Worship Hall. Seven more follow Trap Snap in the plain list:

| Preset | Effects |
| --- | --- |
| Worship Harmony | Cleanup 9. Gate 12/12. Pitch at speed 80, third above and sixth below, −6 dB, sides −60 and 60. EQ, compressor, de-esser and reverb of Worship Hall, without its delay |
| Robot | Gate 12/18. Pitch: robot, note "key", buzz 60. EQ: low cut 120, 3 kHz +3. Compressor −24, 4, 5 ms, 100 ms |
| Telephone | EQ: low cut 400, 1.5 kHz +6 (Q 0.7), high shelf 3.5 kHz −12. Saturation 12 dB, 3 kHz, mix 100 |
| Lo-fi Tape | EQ: low cut 100, high shelf 6 kHz −4. Saturation 8 dB, 8 kHz, 60. Lo-fi: 16,000 Hz, wobble 40, noise 30 |
| Deep Voice | Pitch at amount 0, an octave down, tone −3. EQ: low cut 40. Compressor −22, 3, 10 ms, 120 ms |
| Helium | Pitch at amount 0, an octave up, tone +6. Compressor −22, 3, 10 ms, 120 ms. De-esser 50 |
| Octave Twins | Gate 12/12. Pitch at speed 80, octave below at −3 dB, side 0. Doubler: width 100, drift 50, level 45. Compressor −22, 3, 10 ms, 120 ms |

- If the founder prefers the other Deep Voice, it is shift 0 and tone −5; nothing else changes.
- Trims are set as in step 2b: median change on the 35 songs 0 within 0.1 LU, written down to 0.1 dB, also anew for the three presets that get cleanup.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("says what a preset uses the key for")          // Original, Deep Voice, Telephone: none. Hard Tune, Robot, Octave Twins: notes. Worship Harmony: harmony
it("shows the key menu only when the sound uses the key"), it("tells what a key does for harmonies until one is picked")
it("make use of every effect")                     // the existing test, now with 12 effects
it("does not begin with a burst with $name")       // the existing test, over all 14 presets
```

- [ ] Look at the preset list with 14 entries and the key hint at 1,280 and 360 pixels wide.
- [ ] All unit tests, lint and typecheck pass. Commit.

### Task 8: Browser tests, real singing, speed and samples

**Files:** Modify `apps/web/e2e/presets.spec.ts`, `packages/engine/src/testing/real-singing.test.ts`, `packages/presets/src/real-singing.test.ts`, `docs/testing/phone-checklist.md`, `README.md` (what `VOCALS_DIR` checks), the design (the five differences above).

- [ ] Browser tests, each watched failing against a planted fault:

```ts
test("Helium sings an octave higher and Deep Voice an octave lower, as long as before")   // measured in the export
test("a key turns the harmonies of Worship Harmony into thirds")                          // the export has the third in C major, and the fifth without a key
test("switching to a preset with harmonies while playing does not interrupt the beat")
test("cleanup quiets the room between words in Natural")
test("a take that the last version studied is studied again")                             // from version 2 to 3
```

- [ ] Run both "does not interrupt the beat" tests ten times each on two cores (`taskset -c 0,1`, two workers), like the machine at GitHub. Expected: no gap. The new presets take longer to get ready than those of today.
- [ ] Real singing, on all 71 clips, a part per core: with cleanup at 18 dB no 0.2 s of a held note loses more than 0.5 dB; the thirds and sixths of songs in their key are within 50 cents for 95% of held notes; the robot is within 10 cents for 95%; every preset keeps its loudness and stays below −1 dB true peak.
- [ ] Speed of every preset on one core. Expected: 20 times real time or better for each. If Worship Harmony misses it, find the slowest effect in a profile and make that faster first; if it still misses, stop and tell the founder before starting on WebAssembly.
- [ ] Phone checklist: switch through the 14 presets on a 3-minute take while it plays; a take recorded next to a fan, played with Natural.
- [ ] Listening files for the founder: Original, Natural with and without cleanup on a noisy take, then each new preset over the beat, on two singers. They go to the founder, not into the repository.
- [ ] Everything passes: unit, browser and real-singing tests, lint, types, format, build. Commit and push.
