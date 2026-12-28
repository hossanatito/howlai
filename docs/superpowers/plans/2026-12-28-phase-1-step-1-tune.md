# Phase 1, step 1: Tune Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Someone records or uploads a vocal, picks "Soft Tune" or "Hard Tune" and, if they know it, a key, and hears and exports the take in tune.

**Architecture:** The engine worker studies each vocal once, while it comes in, and stores its pitch and voice pulses beside the audio. Effects gain a stage: "voice" effects run first and are told where in the take they are. The first of them, `pitch`, picks a melody for the take and re-spaces the voice pulses to sing it. The studio gets a plain preset list and a key menu.

**Tech Stack:** as in Phase 0. No new dependencies.

**Spec:** [Phase 1 design](../specs/2026-12-28-phase-1-core-studio-design.md), step 1 of its build order

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer. Nothing in `process` allocates. Results never depend on block size.
- A recording is never at risk: whatever goes wrong while studying a vocal, the take is stored as before.
- Studying a finished 10-minute vocal takes at most 20 seconds on the build machine and shows progress.
- Exporting "Original" with no beat stays sample-exact.
- No network requests beyond the app's own files. No GPL or AGPL code. Never write "Auto-Tune".
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- Sung clips stay out of the repository.

**Left for later steps:** loudness and background noise in the study (steps 2 and 3, by raising the file's version), Level and the limiter (step 2), the other sections of the pitch effect (step 3), cards, compare and the drawer (step 4), final preset names (step 5).

## Measured before planning

A throwaway prototype ran on VocalSet clips from six singers. These numbers are why the values below are fixed.

| Question | Result |
| --- | --- |
| Pitch tracker against an independent one (librosa's pYIN), 42 clips | 2 octave disagreements in 85,861 points; about 40 times real time, not optimised |
| Peak height by parabola | Too low for high notes: heard one octave jump that was not there. Band-limited interpolation fixed it |
| Hard-tuned held notes, 16 clips, by our own tracker | Median 1 cent off the note, 95% within 6 cents, no octave jumps. pYIN confirmed an earlier version to within its 10-cent steps |
| Nearest note or whole phrase, 23 clips with vibrato | 4,331 changes of note with nearest note, 460 with the phrase method |
| Price of a note change | 9 keeps 60 ms notes two semitones apart, but needs over 100 ms for single semitones. 14 loses both; 6 lets vibrato flip twice as often |
| Tone after Hard Tune, 12 clips | Third-octave bands change by less than 0.5 dB on average |
| Resynthesis, one voice | 260 to 530 times real time |

## Review Focus

1. A vocal with nothing sung in it (rap, whisper, a noisy room) or a whole song uploaded as the vocal: tuning leaves unpitched sound exactly as it was, and nothing crashes. (Task 4, Task 8)
2. Recording again while the last vocal is still being studied, or keeping the old take after a failed one: the study makes way for the recording, and the vocal that stays ends up studied. (Task 5, Task 6)
3. Dragging the nudge while a tuned vocal plays over a beat: tuning stays on the right syllables, without clicks. (Task 3)
4. A project from Phase 0, or one whose study file the browser removed: it opens, is studied again, and can be tuned. (Task 5, Task 8)
5. Export pressed before the study is done: the export waits and is tuned, never silently untuned. (Task 5, Task 6)

## File structure

```
packages/engine/src/
  core/voice/analysis.ts       VoiceAnalysis, NO_VOICE, its file format
  core/voice/fft.ts            1,024-point transform
  core/voice/pitch-listener.ts likely pitches for every hop, fed in blocks
  core/voice/pitch-path.ts     the most plausible path through them
  core/voice/pulses.ts         where each voice pulse lies
  core/voice/study.ts          the three together
  core/pitch/melody.ts         song key, choice of notes
  core/pitch/tune-curve.ts     how far to shift at every hop
  core/pitch/pulse-shifter.ts  the resynthesis
  core/pitch/pitch-effect.ts   the "pitch" ModuleDefinition
  testing/singer.ts            synthetic singer whose pitch is known exactly
  testing/real-singing.test.ts opt-in check against clips on disk
  web/worker/voice-library.ts  studies vocals, keeps the results on disk
apps/web/src/features/studio/
  preset-picker.tsx, key-menu.tsx, voice-status.tsx
```

---

### Task 1: Test large shifts on real singing

Decides whether step 3 may use our shifter for Voice shift and Harmony. It does not hold up Tune.

**Files:** Create `docs/spikes/2026-12-28-large-shifts.md`. Scripts stay in the scratch folder.

- [ ] Compare the prototype shifter with Signalsmith Stretch 1.3.2 (default and 60 ms blocks, formants kept) on `row_straight` and `scales_straight_a` of all six singers, at −12, −7, +7 and +12 semitones.
- [ ] Measure for each: octave errors and median pitch error by pYIN, change of tone in third-octave bands from 200 Hz to 10 kHz with the overall level removed, change in loudness, speed.
- [ ] Rule: ours is used unless Signalsmith changes the tone by at least 1 dB less on average with no more octave errors. Write the report with that verdict, and make one listening file per direction for the founder.
- [ ] Commit the report.

### Task 2: Knowing the voice

**Files:** Create `core/voice/{analysis,fft,pitch-listener,pitch-path,pulses,study}.ts` with tests beside them, `testing/singer.ts`. Modify `core/index.ts` and `testing/index.ts`.

**Interfaces — Produces:**

```ts
// analysis.ts
const VOICE_HOP_FRAMES = 240;                       // 5 ms
const MAX_PULSE_GAP_FRAMES = 960;
interface VoiceAnalysis {
  readonly pitch: Float32Array;                     // Hz at every hop; 0 where nothing is sung
  readonly pulses: Int32Array;                      // rising frame positions, from -240 or earlier to past the end
}
const NO_VOICE: VoiceAnalysis;                      // both empty
function encodeVoice(voice: VoiceAnalysis): Uint8Array<ArrayBuffer>;
function decodeVoice(bytes: Uint8Array): VoiceAnalysis | null;  // null for another version or a cut-off file

// study.ts
class VoiceStudy {
  add(block: AudioBlock, frames: number): void;     // the next stretch of a mono vocal, any length
  finish(source: FrameSource): Generator<number, VoiceAnalysis, void>;  // yields progress, 0 to 1
}
function studyVoice(source: FrameSource): Generator<number, VoiceAnalysis, void>;  // add everything, then finish

// testing/singer.ts
function sing(pitch: Float32Array, options?: { breath?: number }): Float32Array;    // pitch in Hz per hop, 0 is a rest
function drain<T>(steps: Generator<unknown, T, void>): T;
```

**Fixed values**

- Listener: low-pass at 4.5 kHz (63-tap windowed sinc) and keep every 4th sample, giving 12 kHz. At each hop, compare a 300-sample window with itself at lags of 10 to 200 samples, window and stretch centred on the hop, mean removed, normalised by both energies. One 1,024-point transform holds both signals. Place and height of each peak come from band-limited interpolation over ±8 lags, not a parabola. Keep the 12 best peaks above 0.3 that lie between 60 and 1,100 Hz, and the window's level in dB.
- Path (Viterbi): a pitch `f` with fit `r` scores `r − 0.02 · log2(1100 / f)`. "Not sung" scores `0.5 + max(0, (loud − 40 − level) / 10)`, where `loud` is the level that 5% of hops exceed. Moving costs 1.0 per octave; starting or stopping costs 0.14. Runs under 8 hops count as not sung.
- Pulses: in a run, start at the loudest sample of its first 100 ms, follow back to the start of the run, then forward to its end. The next pulse is the best match, within ±12% of a period, of one period of sound around the last one: normalised likeness minus `0.1 · (distance / reach)²`. Elsewhere one pulse every 240 frames. Read the source front to back in pieces; never hold the whole take.

**Steps**

- [ ] `singer.ts`: harmonics up to 12 kHz under four vowel resonances (700, 1,220, 2,600, 3,400 Hz), as in the Phase 0 spike, peak 0.5, optional breath noise.
- [ ] Failing tests for the listener and path, then the code:

```ts
it("follows a voice from 80 to 1,000 Hz without octave errors")   // slide with 5.5 Hz vibrato and breath: every hop but the 8 at either end within 50 cents
it("is not fooled by hiss")                                       // the same with white noise 20 dB below: no hop more than 700 cents off
it("hears nothing sung in noise, silence or a single click")      // pitch is all zeros
it("does not depend on how the audio is cut into blocks")         // blocks of 128, 1,000 and 16,384 frames give equal pitch arrays
```

- [ ] Failing tests for the pulses, then the code:

```ts
it("finds one pulse per period")            // 220 Hz for 1 s: mean gap within 0.5 frames of 48000 / 220, no gap off by more than 2
it("covers the whole take without holes")   // song with rests: rising, first <= -240, last > frames, no gap over MAX_PULSE_GAP_FRAMES
```

- [ ] Failing tests for the file format, then the code: a round trip gives equal arrays; one byte missing, another version number, and an empty file each give `null`.
- [ ] `finish` yields at least once per 1,000 hops and once per second of audio, and its last value is 1. Test that progress only rises.
- [ ] Time a 10-minute synthetic vocal once with a scratch script. Expected: under 20 s in all, under 5 s of it in `finish`. If not, stop allocating in the hop loop before anything else.
- [ ] `pnpm --filter @howlsai/engine test`, lint and typecheck pass. Commit.

### Task 3: Voice effects first, and always in place

**Files:** Modify `core/{module,chain,preset,renderer}.ts` and their tests, `testing/{module-contract,test-modules}.ts`, `core/golden.test.ts`, `web/worker/open-session.ts`.

**Interfaces — Consumes:** `VoiceAnalysis`, `NO_VOICE`. **Produces:**

```ts
interface ModuleDefinition { /* as before */ readonly stage: "voice" | "sound" }
interface ProcessContext   { /* as before */ readonly voice: VoiceAnalysis }
interface ModuleProcessor  { /* as before */ reset(frame: number): void }  // the next input frame is `frame` of the take
interface ChainOptions     { /* as before */ readonly voice: VoiceAnalysis }
interface Chain            { /* as before */ reset(frame: number): void }
interface RendererOptions  { /* as before */ readonly voice: VoiceAnalysis }
// testing/test-modules.ts: a "voice" effect with a delay that outputs, for every sample, the take frame it believes it is at
const testPosition: ModuleDefinition;
```

- `frame` may be negative (silence before the take) or past its end.
- Each slot in a chain keeps count of its own position: the chain's frame minus the delay of the slots before it. A slot switched back on resets to that position.
- The renderer splits the modules by stage into a voice chain and a sound chain, one after the other. Delay and tail are the sums.
- Cueing the voice chain at a frame means: reset it 2,048 frames early, feed it from there, and throw away that run-up and its delay. Seeking cues the voice chain, then primes the sound chain.
- A nudge during playback cues the voice chain at its new place and crossfades its old and new output over one block. The sound chain runs on, so reverb and delay do not stop.
- `parsePreset` rejects a voice effect that comes after a sound effect, comes twice, or is out of order. The order is the order in the registry.

**Steps**

- [ ] Failing tests, then the code:

```ts
// chain
it("tells every effect where it is in the take")        // delay of 256, then testPosition: output counts up from the frame given to reset
it("puts an effect that is switched back on in the right place")
// renderer
it("keeps voice effects in place after a seek")         // with a vocal offset of 1,200 and of -1,200
it("keeps voice effects in place after a nudge")        // from the block after the crossfade on, the output equals a renderer built with the new offset
it("lets an echo ring on through a nudge")              // testEcho after testPosition: no block falls silent
// preset
it("rejects voice effects that are out of place")       // three cases, each with a readable message
```

- [ ] The shared effect rules pass `voice: NO_VOICE`. For voice effects they run a second time, all but the lateness rule, with a voice made up of a steady 200 Hz pitch and a pulse every 240 frames.
- [ ] Existing golden files still match without being rewritten. All engine tests, lint and typecheck pass. Commit.

### Task 4: The pitch effect

**Files:** Create `core/pitch/{melody,tune-curve,pulse-shifter,pitch-effect}.ts` with tests, golden file `hard-tune.wav`. Modify `core/effects.ts`, `core/golden.test.ts`, `core/index.ts`, `packages/presets/src/{index,index.test}.ts`.

**Interfaces — Produces:**

```ts
// melody.ts
interface SongKey { readonly root: number; readonly scale: "major" | "minor" }      // root: 0 is C, 11 is B; natural minor
const KEY_NAMES: readonly string[];                                                 // C, C♯, D, E♭, E, F, F♯, G, A♭, A, B♭, B
function chooseNotes(pitch: Float32Array, key: SongKey | null): Uint8Array;         // MIDI note per hop, 0 where nothing is sung
// tune-curve.ts
function tuneCurve(pitch: Float32Array, notes: Uint8Array, options: { speedMs: number; amount: number }): Float32Array;  // semitones per hop
// pitch-effect.ts
const pitchEffect: ModuleDefinition;                                                // type "pitch", stage "voice"
function withSongKey(modules: readonly PresetModule[], key: SongKey | null): readonly PresetModule[];
```

| Parameter | Kind | Range | Default |
| --- | --- | --- | --- |
| `speedMs`, "Speed" | number, ms | 0 to 400 | 80 |
| `amount`, "Amount" | number, % | 0 to 100 | 100 |
| `root`, "Key" | choice | `nearest` and the 12 names | `nearest` |
| `scale`, "Scale" | choice | `major`, `minor` | `major` |

**Fixed values**

- Notes: per sung run, the cheapest sequence of allowed notes, where a hop costs its distance from the note in semitones and a change of note costs 9. Computed only when the key changes. 10 minutes take under 100 ms.
- Curve: the wanted shift is `(note − pitch) · amount`. The curve follows it through a one-pole filter with time constant `speedMs`, and starts each run already there. Speed 0 follows it exactly.
- Shifter: each new pulse copies the sound around the nearest original pulse, from the pulse before it to the pulse after it, under a cosine window, scaled by `1 / √ratio`. The next one follows after `48000 / (pitch · ratio)` frames; where the shift is exactly 0, after the original gap. Unsung pulses always land where they were. In-between positions use an 8-tap windowed sinc.
- Delay: 2,048 frames, always. Tail: 0. With `NO_VOICE` the effect only delays.

**Steps**

- [ ] Failing tests for the melody, then the code:

```ts
it("snaps to the nearest semitone without a key")                 // 60.3 → 60
it("only uses notes of the key")                                  // C major: 61.2 → 62; A minor allows 57, 59, 60, 62, 64, 65, 67
it("does not flip between notes on wide vibrato")                 // 62.1 ± 0.9 semitones at 5.5 Hz: one note throughout
it("follows a fast run")                                          // 60 ms notes two semitones apart, all kept
```

- [ ] Failing tests for the curve: speed 0 lands on the note at every hop; speed 80 closes 63% of a step after 80 ms, within one hop; amount 0 is all zeros; a new run starts corrected.
- [ ] Failing tests for the effect, on `sing(...)` studied by `studyVoice`, then the code:

```ts
it("changes nothing when there is nothing to correct")            // amount 0: output equals input 2,048 frames later, exactly
it("leaves noise and silence exactly as they were")               // hard tune in C major on noise()
it("brings a scale that is up to 40 cents off into the key")      // study the output: median within 5 cents per note, no jump over 700 cents
it("arrives within 10 ms with speed 0")                           // sung step from A3 to B3: 10 ms after the change, within 5 cents of B3
it("keeps the brightness of the voice")                           // shift of 1 semitone: energy above 8 kHz changes by less than 1 dB
it("keeps the loudness")                                          // shift of 3 semitones either way: within 1 dB
it("glides without a click when settings change while singing")   // no sample-to-sample step above twice the largest in the input
```

- [ ] `describeModuleContract(pitchEffect, [{ speedMs: 0 }, { speedMs: 400, amount: 50, root: "A", scale: "minor" }])`.
- [ ] Register it: `effects = createRegistry([pitchEffect])`. Presets: `clean` keeps its id and is now called "Original"; add `soft-tune` "Soft Tune" (speed 80) and `hard-tune` "Hard Tune" (speed 0). The preset tests check against `effects`.
- [ ] Golden file: a four-note phrase, 30 cents flat, hard-tuned in C major. All tests, lint and typecheck pass. Commit.

### Task 5: Studying vocals in the worker

**Files:** Create `web/worker/voice-library.ts` with a test. Modify `web/worker/{asset-writer,capture-take,import-audio,open-session,engine.worker}.ts` with their tests, `web/{protocol,engine-client}.ts`.

**Interfaces — Consumes:** `VoiceStudy`, `studyVoice`, `encodeVoice`, `decodeVoice`. **Produces:**

```ts
type StoredListener = (block: AudioBlock, frames: number) => void;   // called with audio that is safely on disk

class VoiceLibrary {
  constructor(pool: AssetPool, files: AudioStore);                    // files: OpfsAudioStore("voices"), same ids as the audio
  listen(id: string): StoredListener;                                 // for a vocal that is coming in; ends any study under way
  /** Studies a vocal unless that is done. Calls for the same vocal share one study; another vocal ends it with "cancelled". */
  prepare(vocal: AssetRef, onProgress?: (progress: number) => void): Promise<VoiceAnalysis>;
  remove(ids: readonly string[]): Promise<void>;
}
// EngineApi and EngineClient
prepareVoice(vocal: AssetRef): void;                                  // reports progress
prepareVoice(vocal: AssetRef, options?: Pick<TaskOptions, "onProgress">): Promise<void>;
```

- `AssetWriter`, `writeAsset`, `captureTake`, `importFile` and `importPcm` take an optional `StoredListener`, called where the peaks are fed. Only vocals are listened to.
- The listener never throws. If it fails, the study is dropped and `prepare` starts again from the file.
- `prepare` looks in memory (the last vocal only), then on disk, then finishes what was heard, then studies the file from the start. It calls `yieldToEvents` between steps. If the result cannot be stored, it is still used.
- `openSession` calls `prepare` only if the session has a voice effect, bypassed or not, so that switching one on later works.
- `deleteAssets` and `sweepAssets` do the same to the voice files.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("gives the same result whether it listened or read the file")
it("studies a vocal from an older project")                           // audio on disk, no voice file
it("studies again when the stored result is damaged")
it("ends the study of an old vocal when a new one comes in")          // first call rejects with "cancelled"
it("shares one study between playback and the studio")
it("keeps the take when studying fails")                              // a listener that throws: captureTake still resolves with the whole take
it("still works when there is no room for the result")                // MemoryAudioStore with a small capacity
it("tunes an export that starts before the study is done")            // exportWav right after import, hard-tune
```

- [ ] `pnpm --filter @howlsai/engine test`, lint and typecheck pass. Commit.

### Task 6: Project and studio store

**Files:** Modify `features/projects/{project,project-repository}.ts`, `features/studio/{studio-store,fakes}.ts` and their tests.

**Interfaces — Consumes:** `SongKey`, `withSongKey`, `effects`, `EngineClient.prepareVoice`. **Produces:**

```ts
interface Project { /* as before */ readonly key: SongKey | null }                  // null: nearest note
function completeProject(stored: Project): Project;                                 // fills in fields an older version did not have
function toRenderSession(project: Project, isVoiceKnown: boolean): RenderSession;   // false leaves out voice effects
// StudioState
readonly voice: "none" | "studying" | "ready" | "failed";
readonly voiceProgress: number;
readonly setPreset: (id: string) => void;
readonly setKey: (key: SongKey | null) => void;
readonly studyVoice: () => Promise<void>;                                           // also behind "Try again"
```

- The studio studies the vocal in the background after opening a project, after a take or an upload is saved, and after a recording that left the old vocal in place. It does not block any button.
- Playing uses `voice === "ready"`. When the study ends, the running preview is updated and keeps its place. Exporting uses `voice !== "failed"`, so the engine waits for the study.
- Results for a vocal that has since been replaced are ignored, and so is "cancelled".

**Steps**

- [ ] Failing tests, then the code:

```ts
it("plays the original until the voice is known, then the preset, without losing its place")
it("ignores the study of a vocal that was replaced")
it("studies the old vocal again when a new recording fails")
it("exports with the preset while the study is still running")
it("says when a vocal could not be studied, and can try again")       // export then leaves the voice effects out
it("saves the preset and the key with the project")
it("opens a project from before keys existed")                        // through project-repository, stored without `key`
it("puts the key of the song into the preset")                        // toRenderSession: root "A", scale "minor"
```

- [ ] `pnpm --filter web test`, lint and typecheck pass. Commit.

### Task 7: Preset list and key menu

A plain version. Step 4 of the design replaces it with cards.

**Files:** Create `features/studio/{preset-picker,key-menu,voice-status}.tsx`, `components/ui/select.tsx` (a styled native select). Modify `features/studio/studio.tsx`, `e2e/studio.ts`.

- `PresetPicker`: a radio group named "Sound" with one button per preset. Shown when there is a vocal.
- `KeyMenu`: shown when the preset has the `pitch` effect. A select named "Key" with "Nearest note" and the 12 names; with a key, a second named "Scale" with "Major" and "Minor". Picking a key first time starts on major.
- `VoiceStatus`: a quiet line, announced politely. Studying: "Getting to know your voice" and a percentage. Failed: "We couldn't study this vocal, so only Original works." with a "Try again" button. Otherwise nothing.
- All of it works by keyboard and fits a 360-pixel-wide screen. Disabled while importing or exporting.

- [ ] Build it, then look at it at 1,280 and 360 pixels wide in every state, and run the accessibility check from Phase 0.
- [ ] Lint, typecheck and build pass. Commit.

### Task 8: Browser tests, real singing and samples

**Files:** Create `apps/web/e2e/tuning.spec.ts`, `packages/engine/src/testing/real-singing.test.ts`. Modify `apps/web/e2e/audio.ts` (`sungScale`, `pitchAt`, sharing no code with the engine), `docs/testing/phone-checklist.md`, `README.md`.

- [ ] Browser tests, each watched failing against a planted fault:

```ts
test("an off-key scale comes out in the chosen key")                  // C major, notes 35 cents off: every note within 10 cents
test("Original still comes out exactly as it went in after trying a preset")
test("a vocal without notes is not changed by Hard Tune")             // noise: the same bytes as Original
test("a whole song uploaded as the vocal can be tuned and exported") // song.mp3: finishes, right length
test("a recorded note is tuned")                                      // the 500 Hz fake microphone comes out at 493.9 Hz
test("changing the preset while playing keeps the place")
test("preset and key are still there after a reload")
test("a project from Phase 0 can be tuned")                           // delete `key` and the voices folder, then reopen
test("deleting a project deletes what was learned about its voice")
```

- [ ] `real-singing.test.ts` runs only when `VOCALS_DIR` is set, on 16-bit WAV clips there. For each clip: no jump over 700 cents between neighbouring sung hops; after Hard Tune, 95% of held hops within 10 cents of a note. Run it on the 71 clips. Then let pYIN check the exports of six, as in the prototype.
- [ ] Time studying and rendering a 3-minute and a 10-minute vocal in the browser, and look for gaps in playback while a study runs. Note the numbers in the ledger.
- [ ] Phone checklist: after a 3-minute take over a beat, no gaps in the take, and how long "Getting to know your voice" shows.
- [ ] Make a listening file for the founder with the real engine: three singers, each dry, Soft Tune and Hard Tune in the right key.
- [ ] Everything passes, forced: `pnpm turbo run lint typecheck test build --force`, `pnpm format:check`, `pnpm test:e2e`. Commit and push; CI is green.
