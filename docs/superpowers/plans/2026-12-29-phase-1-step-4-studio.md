# Phase 1, step 4: Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Someone lands on the page, records, taps a card, compares it with what they sang, changes what they like and leaves with an MP3, in under a minute.

**Architecture:** Every effect describes its own controls, so the Adjust panel is drawn from data and no effect needs its own screen. "Hear the original" lives inside the one renderer: the effects keep running and the untouched vocal is faded in at the same place and loudness, in the preview only. Exports go through one loop that writes to a WAV, MP3 or M4A writer.

**Tech Stack:** as before, plus `@mediabunny/mp3-encoder` ^1.66.8 (MPL-2.0; contains LAME 3.100, LGPL), always the same version as `mediabunny`. Both unmodified.

**Spec:** [Phase 1 design](../specs/2026-12-28-phase-1-core-studio-design.md), "The studio", "How it is built" and step 4 of its build order

**Look:** throwaway mockups, made with the app's own styles: [desktop](images/step-4-desktop.png), [phones](images/step-4-phones.png). Text and layout there are what to build; the waveforms are stand-ins.

**Seven differences from the design:**

1. **Every card has a picture:** the howl from the landing page, shaped by what that sound does. It is worked out from the effects, so it changes when they do and new presets need no artwork.
2. **All three voice effects (cleanup, gate, pitch) are always in the Adjust panel,** switched off where the preset does not use them. The design only shows those in the preset, which leaves no way to add one.
3. **Each sound effect can be in a chain once.** With all twelve on at once, a song still renders at 12 times real time.
4. **Effects move with "Earlier" and "Later" buttons,** not by dragging. They work the same with a finger, a mouse and a keyboard.
5. **The sample-exact Original is WAV only.** As MP3 or M4A it comes at the standard loudness, like every other card. With no beat, a song starts on MP3 too.
6. **The landing page lets visitors try sounds on the howl, silently.** The design asks for a finished look and no sound by itself.
7. **The MP3 encoder is 121 KB,** not 110. It still loads only on the first MP3.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer. Nothing in `process` allocates. Results never depend on block size.
- No golden file changes. What an export contains does not change by one sample, except that new formats exist.
- Formats: MP3 320 kbit/s, WAV 24-bit, M4A (AAC) 256 kbit/s only where the browser can make it. A mix starts on MP3, "Vocal only" on WAV; the last choice for each is remembered on the device.
- Comparing is fair: louder must not win by itself. What evens it out only ever touches the original.
- Changes are heard within about 200 ms, without a click or a gap.
- Pink (`--voice`) stands for the voice and nothing else may use it. The meter is pale (`--foreground`).
- The landing page plays nothing by itself. Nothing beyond the app itself loads on a first visit. No requests to other servers.
- Everything works with a keyboard, a screen reader, a 360 px phone and reduced motion. Touch targets are at least 44 px.
- No GPL or AGPL code. LAME and Mediabunny stay unmodified and are credited with links. Never write "Auto-Tune".
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- The build does not deploy anything.

**Left for later:** the other nine presets, final names, hints and tuning, and the silent end of Worship Hall exports (step 5); a sound demo on the landing page, which needs a vocal the founder owns (step 5); a list of every MIT notice and a content security policy, which must allow `blob:` workers and WebAssembly for the MP3 encoder (first deployment); real phones.

## Measured before planning

| Question | Result |
| --- | --- |
| MP3 inside the engine worker, in the built app | Works without any change to the build. Encoder: 121 KB compressed, in its own file, loaded in 57 ms on the first export |
| MP3 speed | 68 times real time in stereo. 68 s of Worship Hall, rendered and encoded, took 4.0 s |
| Silence that MP3 adds | None in players that read the file's header: length and start were right to within 47 frames. Others add about 23 ms |
| MP3 in unit tests | Works in Node as it is |
| M4A in the test browser | It has no AAC encoder. With a stand-in encoder registered in Mediabunny, the whole path runs and the file reads back with the right length. The real sound is checked by hand |
| How far presets are from the original's loudness, 35 songs | Whole song: 0.5 dB at the median, 1.5 for 95%. With treble pushed by 12 dB: 1.3 and 2.8 |
| What evens that out best | An average over all that was heard, starting as if 5 s had been even already: 0.4 and 1.2 dB for the pushed treble, and presets stay as good as they are (0.6 and 1.9). It drifts by 1.3 dB over a song. An average over the last 3 s moved the original up and down by 5 to 9 dB |
| Every effect on at once, with two harmonies | 12 times real time |
| Cost of moving one control, 3-minute take | Most: under 1 ms. Gate 4, pitch speed 5, tone 11, a new key or robot 28. On 10 minutes: 14, 15, 21 and about 100 |
| What a drag needs | 60 changes a second would pile up in the worker. One at a time, with only the latest waiting, fits in the 160 ms that are rendered ahead |

## Review Focus

1. The finger slides off "Hold to hear the original", a call comes in, or the tab goes to the background: the effects must come back by themselves. (Task 6)
2. Dragging a control fast on a 10-minute take: no gap in the song, and the last value is the one that is heard, shown and saved. (Task 3, Task 7)
3. A project with changes from another version, with an effect, value or preset that no longer exists or is damaged: it opens and plays, at worst as the preset. (Task 4)
4. No connection when the first MP3 is made, or the device is full halfway: a message that says what to do, no half file left, WAV still works. (Task 8, Task 9)
5. Extreme settings: everything at its end, every effect removed, or a gate that silences the voice. No crash, and the original is neither silenced nor made painfully loud by the comparison. (Task 2, Task 7)

## File structure

```
packages/engine/src/core/
  params.ts                     + step, scale, group, option labels, "comes from the song"
  module.ts                     + the name of an effect
  edit-modules.ts               changes to a chain, as plain functions
  level/loudness-match.ts       how much louder the effects make a voice, as it is heard
  comparison.ts                 the untouched vocal beside the processed one
packages/engine/src/web/
  player.ts, playback-node.ts   latest change wins, compare, output level
  worker/export-song.ts         was export-wav.ts: renders, writes, reports, cleans up
  worker/song-writers.ts        WAV, MP3 and M4A
packages/presets/src/index.ts   + pack and hint
apps/web/src/
  lib/sound-shape.ts            the howl as a sound leaves it (replaces app/howl-path.ts)
  lib/control-scale.ts          slider position ↔ value ↔ text
  components/howl.tsx           draws it
  app/{page,howl-picker}.tsx, app/licences/page.tsx
  features/studio/
    sound-cards.tsx             tabs and cards (replaces preset-picker.tsx)
    compare-button.tsx, output-meter.tsx
    adjust-panel.tsx, effect-controls.tsx
    export-dialog.tsx           (replaces export-button.tsx)
```

---

### Task 1: Effects that describe themselves

**Files:** Modify `core/{params,module,index}.ts`, every file that defines an effect, `core/sound/{reverb-effect,room}.ts`, `testing/{module-contract,test-modules}.ts`. Create `core/edit-modules.ts` and its test.

**Interfaces — Produces:**

```ts
type ParamSpec =
  | { kind: "number"; label; min; max; default; unit?; step: number; scale?: "log"; group?: string }
  | { kind: "choice"; label; options; default; optionLabels?: Readonly<Record<string, string>>; group?: string;
      isFromSong?: true }                                  // set by the song, never shown as a control
  | { kind: "switch"; label; default; group?: string };
interface ModuleDefinition { /* as before */ readonly name: string }        // "Noise cleanup"
// edit-modules.ts. Each returns a new list, or the same one if nothing changes.
type Modules = readonly PresetModule[];
function withParam(modules: Modules, type: string, name: string, value: ParamValue): Modules;
function withSwitch(modules: Modules, type: string, isOn: boolean): Modules;   // puts in a missing voice effect at its place, with defaults
function withEffect(modules: Modules, type: string): Modules;                  // a sound effect, at the end, with defaults
function withoutEffect(modules: Modules, type: string): Modules;
function withEffectMoved(modules: Modules, type: string, by: -1 | 1): Modules; // never past the voice effects or the end
function sameSound(a: Modules, b: Modules): boolean;                           // what is left out counts as its default, and an absent voice effect as one that is off
```

**Fixed values**

- Names: Noise cleanup, Gate, Pitch, EQ, Compressor, De-esser, Saturation, Doubler, Lo-fi, Delay, Reverb, Limiter.
- Groups of pitch: "Tune" (speed, amount, key, scale), "Voice" (pitch, tone), "Harmony" (both voices), "Robot". Groups of EQ: "Low cut", "Low shelf", "Bell 1", "Bell 2", "High shelf"; inside a group the labels are "Frequency", "Gain" and "Width" (`Q`).
- `isFromSong`: pitch `root` and `scale`.
- `scale: "log"`: everything in Hz, and attack, release and delay time. Steps: 1 for %, ms, semitones and sides; 0.5 for dB and tone; 0.1 for seconds and ratios; 0.05 for Q. The app rounds `scale: "log"` values to three digits; their `step` is 1, or 0.1 for attack, and only says how fine a value can be.
- Option labels: intervals start with a capital ("Third above"); the robot's `key` reads "The song's key"; keys read like in the key menu ("C♯ / D♭").
- The reverb works out a new room (lengths, fades, level) in `setParams` and only copies it in `process`. Its golden file stays bit for bit.

**Steps**

- [ ] Failing tests, then the code:

```ts
// module contract, for every effect
it("has a name and a label for every control")
it("has steps that its default and both ends can be reached with")
// presets
it("only use values that the controls can show")            // every preset value lies on a step
it("use every effect once at most")
// edit-modules
it("changes one value and nothing else")
it("puts a voice effect that is switched on in its place")  // [eq] → [pitch, eq]; [cleanup, pitch, eq] + gate → between
it("adds an effect once, at the end")                       // adding "eq" twice: unchanged
it("moves an effect, but not before the voice effects or past the end")
it("knows when a change was undone")                        // sameSound(withSwitch(withSwitch(m, "gate", true), "gate", false), m)
it("makes chains that parsePreset accepts")                 // 200 random edits from every preset
// reverb
it("allocates nothing while it moves to another room")      // Float32Array and Float64Array constructors counted during process
```

- [ ] Run: `pnpm --filter @howlsai/engine test` and `pnpm typecheck`. Expected: PASS, no golden file changed (`git status` shows none).
- [ ] Commit: `feat(engine): effects that describe their controls`

---

### Task 2: Hear the original

**Files:** Create `core/level/loudness-match.ts`, `core/comparison.ts` and tests. Modify `core/{renderer,index}.ts`, `core/level/loudness.ts` (share its ear filter), `web/protocol.ts`, `web/worker/{open-session,preview-stream}.ts` and tests.

**Interfaces — Consumes:** nothing new. **Produces:**

```ts
class LoudnessMatch {
  add(before: AudioBlock, after: AudioBlock, frames: number): void;
  settingsChanged(): void;                 // what was learned counts as 5 s from here on
  readonly gain: number;                   // for `before`, to be as loud as `after`
}
class Comparison {                         // owned by the renderer
  constructor(take: FrameSource, maxFrames: number);
  mix(processed: AudioBlock, takeFrame: number, frames: number): void;   // `processed` after the trim; replaced by the original as far as it is wanted
  hearOriginal(isOn: boolean): void;
  settingsChanged(): void;
  reset(): void;
}
interface RendererOptions { /* as before */ readonly canCompare?: boolean }   // only previews ask for it
interface Renderer { /* as before */ hearOriginal(isOn: boolean): void }      // does nothing without canCompare
interface PreviewSettings { mix; modules; readonly hearsOriginal: boolean }
interface StartPreviewParams { /* as before */ readonly hearsOriginal: boolean }   // the recorder always sends false, the player until Task 3
```

**Fixed values**

- Fade between the two: 480 frames. The effects keep running underneath, so they are where they should be when they come back.
- Loudness is K-weighted, in steps of 100 ms. A step counts if the original is above −50 LUFS and no more than 13 dB below its recent loudest step, which itself falls by 0.5 dB per second.
- Both averages start as if 5 s at −16 LUFS had been heard, before and after alike, and weigh every step the same from there on. The gain stays within ±12 dB and glides over 2,400 frames.
- The original is the levelled take, before the trim, with the beat, ducking and limiter as they are. A nudge fades over one block, as in `VocalTrack`.
- Without `canCompare` the renderer does no extra work and its output is the same bit for bit.

**Steps**

- [ ] Failing tests, then the code:

```ts
// loudness match
it("finds that a voice came back 6 dB louder")                    // after 20 s of a sung melody at −16 LUFS: 4.5 to 6 dB
it("does not follow single words")                                // +3 and −3 dB every other second: after 10 s it moves by less than 1 dB
it("ignores pauses, and stays within 12 dB when an effect silences the voice")
it("starts over from what it knows when settings change")
// renderer
it("plays the untouched vocal in place of the effects, at the same spot")   // testDelay + testGain: equals the levelled take times the gain
it("fades both ways without a click")
it("brings back exactly what would have been heard without comparing")      // after the fade, sample for sample
it("keeps the beat, its ducking and the ceiling while comparing")
it("follows a nudge while the original is heard")
it("changes nothing for an export")                                          // no canCompare, hearOriginal(true): same bits
it("gives the same audio whatever the block size while comparing")
// preview stream
it("starts with the original when asked to")
```

- [ ] Run: `pnpm --filter @howlsai/engine test`. Expected: PASS, golden files untouched.
- [ ] Check on real clips (only runs where they are downloaded): over the 35 songs, for Natural, Worship Hall and Trap Snap, each also with `highShelfDb` 12, the original is within 2 dB of the effects over the whole song after its first 3 s for 95% of them.
- [ ] Commit: `feat(engine): hear the original at a matching loudness`

---

### Task 3: A player that keeps up

**Files:** Modify `web/{player,playback-node,player-protocol,index}.ts`, `web/worklets/player.worklet.js`, tests of the player and the worklet.

**Interfaces — Consumes:** `PreviewSettings.hearsOriginal`. **Produces:**

```ts
interface Player {
  /* as before */
  hearOriginal(isOn: boolean): Promise<void>;                  // also while stopped: then the next playback starts that way
  onLevel(listener: (peak: number) => void): () => void;       // the loudest sample played, about 47 times a second; 0 after stopping
}
type PlayerEvent = /* as before */ | { type: "level"; id: number; peak: number };
```

**Fixed values**

- While one change is on its way to the engine, only the newest one waits. `update` resolves when a change at least as new as its own is in place.
- The worklet reports a level every 1,024 frames, taken from what it writes to its output, all channels and streams together.
- If the worklet cannot be loaded, the next `play` tries again.

**Steps**

- [ ] Failing tests, then the code:

```ts
it("sends one change at a time and skips those that were overtaken")   // 50 updates while the first is on its way: 2 calls, the last with the 50th
it("starts anew once when several changes in a row need that")
it("asks for the original, and still does after a restart")
it("tries again after the audio could not be set up")
// worklet
it("reports the loudest sample of what is played, and nothing while silent")
it("reports what is heard during a fade from one stream to the next")
```

- [ ] Run: `pnpm --filter @howlsai/engine test`. Expected: PASS.
- [ ] Commit: `feat(engine): player that keeps up with fast changes and reports its level`

---

### Task 4: Changes that stay with the project

**Files:** Modify `packages/presets/src/index.ts` and test; `apps/web/src/features/projects/project.ts`, `features/studio/{studio-store,fakes}.ts` and tests.

**Interfaces — Consumes:** Task 1's edit functions, Task 3's player. **Produces:**

```ts
// presets
type Pack = "Clean vocal" | "Tuned" | "Fun voices";
interface SoundCard extends Preset { readonly pack: Pack | null; readonly hint: string }   // null: Original, shown in every pack
const packs: readonly Pack[];
const presets: readonly SoundCard[];
// project
interface Project { /* as before */ readonly edits: Readonly<Record<string, readonly PresetModule[]>> }   // by preset id
function soundOf(project: Project): SoundCard;                          // the chosen card, with its changes in `modules`
function isChanged(project: Project, presetId: string): boolean;
function withEdit(project: Project, change: (modules: Modules) => Modules): Project;   // drops the entry once nothing differs
function withoutEdit(project: Project): Project;
// store
readonly hearsOriginal: boolean;
readonly editSound: (change: (modules: Modules) => Modules) => void;
readonly resetSound: () => void;
readonly hearOriginal: (isOn: boolean) => void;
readonly live: { /* as before */ onOutputLevel(listener: (peak: number) => void): () => void };
```

**Fixed values**

- Packs and hints. Clean vocal: Natural "Clean and warm", Trap Upfront "Bright and dense", Worship Hall "Wide and far away". Tuned: Soft Tune "Gently pulled in tune", Hard Tune "Snaps to each note", Trap Snap "Hard tune, up front", Worship Harmony "Two singers join in". Fun voices: Robot "One note, all metal", Telephone "Down a bad line", Lo-fi Tape "Worn and warm", Deep Voice "An octave down", Helium "An octave up", Octave Twins "Two of you". Original: "Just as you sang it".
- `completeProject` runs every entry of `edits` through `parsePreset`. Entries that fail, or whose preset is gone, are left out. Values out of range are brought into range.
- Original cannot be changed: `withEdit` returns the project as it is.
- `toRenderSession`, `usesVoiceEffects` and `keyUse` use `soundOf`. The trim stays that of the preset.
- Choosing a card, a new take, a recording and an export all end `hearsOriginal`.

**Steps**

- [ ] Failing tests, then the code:

```ts
// project
it("keeps the changes of each card apart")
it("counts as unchanged once every control is back")
it("opens a project from before there were changes")
it.each(["an unknown effect", "voice effects out of order", "a text for a number", "a preset that is gone", "not a list"])("opens a project whose changes have %s")
it("sings along with a harmony that was switched on by hand")      // keyUse: "harmony"
// store
it("plays and saves a change to the sound")                         // player.update gets it at once, projects.save after the pause
it("brings the preset back")
it("goes back to the effects when another card is chosen, and before a recording")
```

- [ ] Run: `pnpm --filter web test && pnpm --filter @howlsai/presets test`. Expected: PASS.
- [ ] Commit: `feat(web): changes to a sound stay with the project`

---

### Task 5: Cards

**Files:** Create `lib/sound-shape.ts` and test, `components/howl.tsx`, `features/studio/sound-cards.tsx`. Modify `sound-controls.tsx`, `voice-status.tsx`, `studio.tsx`, `e2e/studio.ts`, e2e specs that pick sounds. Delete `preset-picker.tsx`.

**Interfaces — Consumes:** `soundOf`, `isChanged`, `packs`, `presets`. **Produces:**

```ts
function soundShape(modules: readonly PresetModule[], size: { width: number; height: number }): string[];  // one closed SVG path per voice
function Howl(props: { modules: readonly PresetModule[]; isOn: boolean; className?: string }): JSX.Element;
class Studio { /* e2e */ pickSound(name: string): Promise<void> }        // opens its pack, then taps the card
```

**Fixed values**

- The shape starts from the howl of `howl-path.ts` and is changed by: tuning (waves turn into steps, sharper with a faster speed), pitch shift (larger and slower down, smaller and faster up), harmonies (a slimmer strand above or below, where they sing), robot (blocks), a low cut above 250 Hz (thin), compressor (fuller), delay and reverb (a tail), saturation and lo-fi (a rough edge). Effects that are off do nothing. Same settings, same picture; 220 points a strand.
- Order on the page: waveform, transport, message, cards, mix, actions, with Export last. Without a vocal there are no cards, so Record is right below the waveform.
- Cards sit in a row that scrolls sideways and snaps. The page opens on the pack of the chosen card, scrolled to it. A pack that holds the chosen card but is not open has a dot, read out as "has the sound that is on".
- The cards of a pack are one radio group; the name is the card's accessible name, the hint its description. The chosen card has a pale border and its howl glows pink; the others are drawn in the muted colour.
- A changed card says "Changed" in place of its hint. The Key menus stand beside the packs and keep their text about harmonies.
- Voice status after a failure: "We couldn't study this vocal, so tuning, cleanup and voices are off." "Try again" keeps the focus while it works. The page gets a main heading for screen readers.

**Steps**

- [ ] Failing tests, then the code:

```ts
// sound-shape
it("draws the howl for no effects")                       // one strand, mirrored, inside the box
it("draws every preset differently, inside its box")
it("draws a strand for every singer")                     // Worship Harmony 3, Octave Twins 2
it("ignores effects that are off")
it("draws any chain without a hole or a NaN")             // every control at both ends
```

```ts
// e2e/cards.spec.ts
test("a card is heard at once and keeps the place")                       // while playing: time goes on, export differs
test("the pack of the chosen sound is open after a reload")
test("cards can be reached and chosen with the keyboard")
```

- [ ] Change the existing browser tests to `pickSound`. None is removed or loosened.
- [ ] Run: `pnpm --filter web test`, then `NEXT_TELEMETRY_DISABLED=1 pnpm --filter web build` and `pnpm --filter web test:e2e --trace off`. Expected: PASS.
- [ ] Commit: `feat(web): sound cards in three packs`

---

### Task 6: Compare and meter

**Files:** Create `features/studio/{compare-button,output-meter}.tsx`, `lib/meter.ts` and test. Modify `transport.tsx`.

**Interfaces — Consumes:** `hearsOriginal`, `hearOriginal`, `live.onOutputLevel`. **Produces:** `CompareButton`, `OutputMeter`, and:

```ts
class MeterFall { constructor(); hit(peak: number, ms: number): void; at(ms: number): { level: number; top: number } }  // both 0 to 1
```

**Fixed values**

- Label "Hold to hear the original". With a pointer: on while it is held, off when it is let go, leaves the button, is cancelled, or the window loses focus or is hidden. A press from a keyboard or screen reader (`event.detail === 0`) switches it on or off; `aria-pressed` says which. No text selection and no long-press menu on phones.
- Not shown on Original, or without a vocal.
- Meter: −48 dB to 0, falls by 24 dB per second, a mark stays on the loudest point for 1 s. Pale, with a glow; still when nothing plays. It is hidden from screen readers. With reduced motion there is no glow or slide, only the bar.
- Phones: transport, compare button at full width, meter at full width.

**Steps**

- [ ] Failing tests, then the code:

```ts
// meter
it("jumps up at once and falls by 24 dB a second")
it("holds the top for a second")
```

```ts
// e2e/compare.spec.ts
test("holding the button plays the original at the same place")           // Helium: the page's output an octave lower while held, song in time
test("the effects come back when the pointer slides off, or the window loses focus")
test("the keyboard switches the original on and off")
test("an export after comparing has the effects")
test("the meter moves with the music and rests after it")
```

- [ ] Run as in Task 5. Expected: PASS.
- [ ] Commit: `feat(web): compare with the original, output meter`

---

### Task 7: Adjust

**Files:** Create `lib/control-scale.ts` and test, `features/studio/{adjust-panel,effect-controls}.tsx`. Modify `studio.tsx`, `sound-cards.tsx`, `components/ui/dialog.tsx` or a new `components/ui/panel.tsx`.

**Interfaces — Consumes:** `ParamSpec`, edit functions, `editSound`, `resetSound`, `CompareButton`. **Produces:**

```ts
interface SliderRange { readonly min: number; readonly max: number; readonly step: number }
function sliderRange(spec: NumberSpec): SliderRange;                // the values themselves, or 0 to 100 for log
function toPosition(spec: NumberSpec, value: number): number;       // for log this can lie between two steps
function toValue(spec: NumberSpec, position: number): number;       // on a step, or three digits for log
function toText(spec: ParamSpec, value: ParamValue): string;        // "−2 dB", "5.5 kHz", "35%", "3 s", "Third above"
```

**Fixed values**

- "Adjust Worship Hall" below the cards opens it. Desktop: a panel 400 px wide on the right that pushes the studio aside. Phones: a sheet over the lower two thirds, with Play and "Hold for original" at its top. The rest of the page stays usable, so another card can be tapped while it is open and the panel then shows that one.
- Header: the card's name, "Reset" (only when changed; asks "Put Worship Hall back to how it was?" first) and Close. Escape closes it and the focus goes back to the button. It closes for Original, a recording and an import.
- "Your voice": Noise cleanup, Gate, Pitch, always all three. "Sound, from first to last": the sound effects in order, then "Add an effect" with those not in the chain.
- An effect is a row with a switch and its name; tapping the name unfolds its controls, by group. One is open at a time. Sound effects also have "Earlier", "Later" and "Remove". Controls of an effect that is off can still be set.
- Controls that do nothing right now are dimmed, not hidden: harmony level and side while it is off, robot note and buzz without the robot, speed and amount with it.
- Sliders whose middle is 0 are not filled. All use the arrow keys by one step, Page Up and Down by ten.
- After "Earlier", "Later" and "Add", the focus stays with that effect; after "Remove" it goes to the next one, or to "Add an effect". Screen readers hear "Reverb is now 5 of 6".

**Steps**

- [ ] Failing tests, then the code:

```ts
// control-scale
it("goes there and back for every control of every effect")          // toValue(toPosition(v)) equals v for every step and preset value
it("moves with every press of an arrow key, all the way to both ends")   // every number control, up and down
it("gives low frequencies as much room as high ones")                // 20 to 400 Hz: the middle is about 89
it("writes values the way people read them")
```

```ts
// e2e/adjust.spec.ts
test("a change is heard, marks the card, survives a reload and is in the file")
test("each card keeps its own changes, and Reset only undoes one")
test("effects can be switched off, moved, added and removed while playing")          // the beat goes on without a gap
test("dragging a control back and forth for three seconds does not interrupt the beat, and the last value is kept")
test("a chain with everything removed, and one with everything at its end, still play and export")
test("the panel works with the keyboard alone, and gives the focus back")
test("on a 360 px phone the panel leaves the waveform in view and nothing is cut off")
```

- [ ] Run as in Task 5. Expected: PASS.
- [ ] Commit: `feat(web): adjust every effect`

---

### Task 8: MP3 and M4A

**Files:** Create `web/worker/song-writers.ts` and test. Rename `web/worker/export-wav.ts` to `export-song.ts`, with its test. Modify `web/{protocol,engine-client,errors,index}.ts`, `web/worker/engine.worker.ts`, `packages/engine/package.json`.

**Interfaces — Produces:**

```ts
type ExportFormat = "mp3" | "wav" | "m4a";
interface SongWriter { add(block: AudioBlock, frames: number): Promise<void>; finish(): Promise<void>; cancel(): Promise<void> }
interface SongShape { readonly channels: number; readonly frames: number }
function bytesFor(format: ExportFormat, shape: SongShape): number;                      // never too low
function createSongWriter(format: ExportFormat, file: AudioFile, shape: SongShape): Promise<SongWriter>;
interface EngineApi {
  exportSong(params: { session: RenderSession; mode: ExportMode; format: ExportFormat }): File;   // was exportWav
  exportFormats(): readonly ExportFormat[];                                             // what this browser can make: always mp3 and wav
}
interface EngineClient { exportSong(session, mode, format, options?): Promise<File>; exportFormats(): Promise<readonly ExportFormat[]> }
type EngineErrorCode = /* as before */ | "encoder-missing";
```

**Fixed values**

- MP3 320,000 bit/s; M4A `aac` 256,000 bit/s in an MP4 with `fastStart: false`. Both 48 kHz, mono or stereo as rendered.
- `@mediabunny/mp3-encoder` is imported on the first MP3 and registered once. If that import fails: `encoder-missing`, and the next export tries again.
- Files are written straight to the export store, in pieces. Any end but a good one closes and removes the file.
- `isLevelled` is false only for Original alone as WAV.

**Steps**

- [ ] Failing tests, then the code. All of the existing WAV tests run against `exportSong(…, "wav")` with the same expected bytes.

```ts
it("makes an MP3 of the right length and rate")                    // read back with Mediabunny: mp3, 48 kHz, within 1,152 frames × 3, 320 kbit/s
it("makes a mono MP3 of a mono song")
it("makes an M4A where the browser has an encoder")                // stand-in encoder: aac, 2 channels, right length
it("offers M4A only where it can be made")
it("levels Original for MP3, and leaves it alone for WAV")
it("removes the file when an MP3 is cancelled, or space runs out halfway")
it("says when the encoder cannot be loaded, and works the next time")
it("asks for enough space")                                        // bytesFor is at least the size of the finished file, for 1 s and 60 s
```

- [ ] Run: `pnpm --filter @howlsai/engine test`. Expected: PASS.
- [ ] Commit: `feat(engine): export as MP3 and M4A`

---

### Task 9: The export dialog

**Files:** Create `features/studio/export-dialog.tsx`. Modify `studio-store.ts`, `browser-deps.ts`, `error-messages.ts`, `task-progress.tsx`, `fakes.ts`, `take-controls.tsx`, tests, `e2e/{studio,audio}.ts`, `e2e/import-export.spec.ts`. Delete `export-button.tsx`.

**Interfaces — Consumes:** `exportSong`, `exportFormats`. **Produces:**

```ts
// store
readonly exportFormats: readonly ExportFormat[];                              // ["mp3", "wav"] until the engine has answered
readonly exportSong: (mode: ExportMode, format: ExportFormat) => Promise<void>;
// StudioDeps.deviceSettings
{ lastNudgeMs: number; lastFormats: Readonly<Record<ExportMode, ExportFormat>> }    // { mix: "mp3", vocal: "wav" } at first
// e2e
export(options?: { include?: "Vocal + beat" | "Vocal only"; format?: "MP3" | "WAV" }): Promise<{ name: string; file: Buffer }>;
```

**Fixed values**

- One dialog for every project. "What goes in the file": "Vocal + beat" ("The finished song"), "Vocal only" ("For other music software"); only with a beat and a vocal. "Format": MP3 "Plays anywhere", M4A "Smaller file", WAV "Full quality". The button says "Export MP3".
- Switching what goes in shows the format last used for that. A remembered format the browser cannot make becomes the first choice again.
- Progress: "Making your MP3". After it: "Your MP3 is saved. Look in your downloads."
- `encoder-missing`: "We couldn't load the MP3 maker. Check your connection and try again, or choose WAV, which works offline."
- File names end in `.mp3`, `.m4a` or `.wav`.

**Steps**

- [ ] Failing tests, then the code:

```ts
// store
it("remembers the format for songs and for vocals apart")
it("says what to do when the MP3 maker cannot be loaded")
```

```ts
// e2e/import-export.spec.ts
test("an MP3 sounds like the WAV of the same song")          // decoded in the page: likeness above 0.99, lengths within 3,456 frames, nothing above full scale
test("the MP3 maker is loaded with the first MP3, not before")
test("without a connection, the first MP3 fails politely and WAV works")
test("the last format for each is remembered after a reload")
```

- [ ] Run as in Task 5. Expected: PASS.
- [ ] Commit: `feat(web): export dialog with MP3, M4A and WAV`

---

### Task 10: Landing page and licences

**Files:** Modify `app/page.tsx`, `app/globals.css`, `app/layout.tsx` (page description). Create `app/howl-picker.tsx`, `app/licences/page.tsx`, `public/licences/{lame,mediabunny,anybody,instrument-sans}.txt`. Delete `app/howl-path.ts`.

**Interfaces — Consumes:** `soundShape`, `presets`. **Produces:** `HowlPicker({ sounds }: { sounds: readonly { id: string; name: string; paths: readonly string[] }[] })`. The page works out the paths while it is built, so visitors do not load the engine.

**Fixed values**

- "Sing it before you lose it" and the howl stay. Below it a radio group, "See what a sound does": Original, Hard Tune, Worship Harmony, Worship Hall, Robot, Deep Voice. A tap turns the howl into that sound's shape over 300 ms; at once with reduced motion or in browsers that cannot animate it. On phones it is one row that scrolls sideways, so that "Open the studio" is in view on 360 × 780.
- "Record a vocal, tap a sound, download the song. No account, and your voice never leaves this device."
- Three columns. **Bring your voice**: "Sing over your beat or on its own. Already recorded? Upload the file." **Tap a sound**: "Tuned, polished, a hall, a robot, a choir of you. You hear it at once, and you can change every part of it." **Take the song**: "Save an MP3 to share, or a WAV to go on in other music software."
- Footer: "Best with headphones." and a link to Licences. No numbers, quotes or claims we cannot back.
- Licences names LAME 3.100 (LGPL, link to its site and source), Mediabunny (MPL-2.0, link to its source), Anybody and Instrument Sans (OFL), says that all four are used unmodified, and links to each full text.

**Steps**

- [ ] Failing tests, then the code:

```ts
// e2e/landing.spec.ts
test("the page is silent, asks nobody else for anything and does not load the engine")   // no AudioContext, no worker, no engine chunk
test("tapping a sound changes the howl")
test("the way to the studio is in view on a small phone")
test("licences link to their full texts")
```

- [ ] Run as in Task 5. Expected: PASS.
- [ ] Look at the page at 360, 768, 1,280 and 1,920 px and with reduced motion. Fix what looks wrong.
- [ ] Commit: `feat(web): finished landing page and licences`

---

### Task 11: The whole way through

**Files:** Create `e2e/journey.spec.ts`. Modify `docs/` where it describes the studio, the design where the seven differences apply, `README.md` if commands changed.

**Steps**

- [ ] The journey as a browser test:

```ts
test("from the landing page to an MP3 in under a minute")
// open "/", open the studio, record 5 s, tap Trap Upfront, hold compare for 1 s, export MP3; the file has 5 s or more of sound; all within 60 s on the clock
test("a project from the last version opens, plays and exports as before")   // without `edits`
```

- [ ] Accessibility: go through studio, panel, dialog and landing page with the keyboard only and read their accessibility trees. Every control has a name, a role and a state; the focus is never lost.
- [ ] Phone: the same at 360 × 780, touch, with screenshots.
- [ ] Real clips: the checks of steps 1 to 3 and Task 2's on all 71 clips. Expected: PASS.
- [ ] Speed, measured on the build machine: preview with compare costs no more than 5% over one without; the slowest preset stays at 20 times real time or better; first visit to `/` and `/studio` loads no more than 10 KB beyond today's, not counting the studio's new screens.
- [ ] Everything: `pnpm lint && pnpm typecheck && pnpm test && NEXT_TELEMETRY_DISABLED=1 pnpm --filter web build && pnpm --filter web test:e2e --trace off`. Expected: PASS.
- [ ] Send the founder: screenshots of the real thing and a short list to try by hand, including an M4A export in Chrome or Safari.
- [ ] Commit: `test(web): the whole way from the landing page to a file`
