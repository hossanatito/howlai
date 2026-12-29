# Phase 2, round 1, step 2: Vibrato and your pitch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tuning can leave vibrato alone, and a singer sees which notes were off, hears them, and sings the take again.

**Architecture:** One small function finds the slow movement of a voice under its vibrato. Tuning uses it to give the swing back, and the pitch view uses it to judge notes without counting vibrato. The engine turns the voice study that is there already into notes and misses, in the worker. The studio decides what the voice is compared with, draws the answer in the waveform's place, and plays single spots.

**Tech Stack:** as before. Nothing is added.

**Spec:** [Beat and tuning](../specs/2026-12-29-phase-2-round-1-beat-and-tuning-design.md), "Keeping vibrato", "Your pitch", "How it is built", "Testing", and step 2 of its build order

**A fault in step 1, fixed first:** 12 of 39 real loops with only drums make tuning go 11 to 49 cents beside concert pitch, as the study counts itself sure of a pitch too early when it hears no key. Task 1 mends it, for beats that are stored already as well.

**Six calls the design leaves open:**

1. **Without a beat, the singer's own pitch may wander.** Few people hold it over a whole song alone. The notes follow it slowly, so sinking by a semitone in a minute marks nothing.
2. **A held note that hits a semitone outside the key counts as meant,** such as a blue note. Somebody who misses by exactly a semitone is not told.
3. **A spot plays the untouched voice with the beat under it,** as loud as in the song. Flat is only flat against something.
4. **Harmonies keep the vibrato as well,** as they swing with the lead.
5. **The take before is only compared if "Your pitch" was open for it,** and if key and beat are the same.
6. **When in doubt, a note is not marked.** Some misses go unnoticed, so that a singer is seldom told off for nothing. The picture still shows the line beside its note.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer, and a song is as long in one as in the other. Nothing in `process` allocates. Results never depend on block size.
- No golden file changes. With "Keep vibrato" at 0 every sample is what it was. It is 0 in every preset, and the `id` of a preset never changes.
- Every preset stays within 1.5 LU of the untouched take on songs and 2 on exercises, true peak below −1 dB, 20 times real time or better on one core.
- Playback is rendered 160 ms ahead, so no single step of work in the worker takes longer than 50 ms on the build machine.
- Pink (`--voice`) stands for the voice and nothing else may use it. Colour is never the only sign. Never write "Auto-Tune". No score and no grade.
- Everything works with a keyboard, a screen reader, a 360 px phone and reduced motion. Touch targets are at least 44 px.
- No music and no sung clips in the repository. No GPL or AGPL code.
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- The build does not deploy anything.

**Left for later:** more vibrato in the approved sounds (step 4, by ear); moving notes by hand and singing one line into a take (never planned); a live needle (Phase 5); real rap, whispers and phones.

## Measured before planning

A throwaway version ran on made-up singers and on the 71 VocalSet clips (Wilkins, Seetharaman, Wahl and Pardo, CC BY 4.0), which are trained singers without a beat.

| Question | Result |
| --- | --- |
| Swing of 50 cents at 4, 5.5, 7 and 8 Hz, notes of 0.5, 1 and 2 s, kept in full | Size within 5 %, middle within 2.5 cents (asked: 10 % and 5) |
| 138 long notes of real vibrato, tuned at once | Sung 60 cents, kept 57. The middle is 2.6 cents off |
| The same at a speed of 60 and 140 ms, without keeping anything | 51 and 57 cents are left. **Slow sounds keep most vibrato already, so the control matters for the fast ones** |
| Notes marked as off, plain singing | 57 of 616 (9 %) |
| Notes marked as off, strong vibrato and loud scales | 88 of 656 (13 %) |
| Real notes moved by 40 cents, key and pitch known, as with a beat | 9 of 10 found (429 of 476). The rest are mostly long notes that then fall into two |
| The same without a key | 42 of 76 found, as the next semitone is just as near |
| The same, compared with the singer's own pitch | 3 of 4 found with a key (354 of 476) |
| Made-up singers: 40 cents off, also while sinking by a semitone a minute or with 60 cents of vibrato | All found, nothing else marked |
| Made-up singers: all notes 15 cents off, up and down in turn | Nothing marked |
| Share of held notes in the singing | 41 % at least in songs and scales |
| Speech-like gliding, made up | None to 17 %, and 40 % when drawn out like a song |
| How sure the beat study is of its pitch, 39 loops of drums | 0.003 to 0.295, where 0.05 counts as sure today |
| The same, music with a clear key | 0.08 to 0.92. Without one: 0.006 to 0.59 |
| Six minutes of singing, notes and misses, one core | About 0.1 s |

Real rap was not measured, as there are no openly licensed clips at hand.

## Review Focus

1. The key, the beat or the vocal changes while the notes are being worked out: the old answer never shows, and never becomes "your last take". (Task 5)
2. A spot is interrupted by Play, a seek, another spot, a new key or closing the view: the chosen sound is back, and the song goes on past the spot. (Task 5)
3. A vocal that starts before or after the beat, or was nudged: picture, times and playback of a spot all fit the song. A spot in the first two seconds starts at 0. (Task 5)
4. A take of one short note, of silence, or over three octaves: no empty frame, no crash, and the picture can be read. (Tasks 3 and 6)
5. Projects and changed sounds from before this step: they open, sound the same, and are not called "Changed". (Tasks 2 and 5)

## File structure

```
packages/engine/src/core/
  beat/study-beat.ts            + isSureOfTuning()
  pitch/slow-movement.ts        the voice without its vibrato
  pitch/tune-curve.ts           + swing
  pitch/pitch-effect.ts         + keepVibrato
  pitch/own-pitch.ts            how far a singer is from the piano, all along the take
  pitch/singing.ts              notes, and where they were missed
packages/engine/src/web/        + studySinging; playback that ends at a frame
apps/web/src/features/projects/song-facts.ts   + pitchReference()
apps/web/src/features/projects/project.ts      + off notes of this take and the last
apps/web/src/features/studio/
  studio-store.ts               + open and close the view, play a spot
  singing-watcher.ts            asks for the notes whenever something they depend on changes
  position-slider.tsx           out of waveform-stage.tsx, for both pictures
  key-picker.tsx                out of key-menu.tsx, for both places
  record-button.tsx             out of take-controls.tsx, with its question
  pitch-view.tsx                the view
  pitch-picture.ts              what is drawn where, and drawing it
  miss-text.ts                  "A little flat", "Sharp at the end", counts
docs/spikes/2026-12-29-your-pitch.md           what was measured, with credits
```

---

### Task 1: Drums have no pitch

**Files:** Modify `core/beat/study-beat.ts`, `core/index.ts`, `projects/song-facts.ts`, and their tests.

**Interfaces — Produces:**

```ts
/** Whether the pitch of a beat is clear enough to tune a voice to. */
export function isSureOfTuning(study: Pick<BeatStudy, "key" | "sureness">): boolean;
```

**Rules**

- With a key: `sureness.tuning > 0.05`, as now. Without one: `sureness.tuning > 0.3`.
- `studyBeat` uses it for `tuningCents`. `songTuning` counts a stored study that does not pass as 0, so projects made since step 1 are mended too.

**Steps**

- [ ] Failing tests:

```ts
// study-beat
it("does not take the ring of drums for a pitch")       // key null, tuning 0.295 → false; key null, 0.31 → true; a key, 0.06 → true; a key, 0.05 → false
// song-facts
it("stays at concert pitch with a stored study of drums") // { key: null, tuningCents: 41, sureness.tuning: 0.295 } → songTuning().tuningCents 0
```

- [ ] Run `npx vitest run src/core/beat` in `packages/engine` and `npx vitest run src/features/projects` in `apps/web`. Expected: fail, then the code, then PASS.
- [ ] `BEATS_DIR` checks: no loop of the group "drums" has a `tuningCents` other than 0, and nothing changes where a key is sure. The first is a new test in `core/beat/real-beats.test.ts`.
- [ ] Commit: `fix(engine): do not tune a voice to drums`

---

### Task 2: Keep vibrato

**Files:** Create `core/pitch/slow-movement.ts` with a test. Modify `core/pitch/{tune-curve,pitch-effect}.ts` and their tests.

**Interfaces — Produces:**

```ts
// slow-movement.ts
/** The voice without its vibrato, at every hop, in semitones above the note it is on. 0 where nobody sings. */
export function slowMovement(pitch: Float32Array, notes: Uint8Array): Float32Array;

// tune-curve.ts, in TuneOptions
/** Movement to leave in the voice, in semitones at every hop. */
readonly swing?: Float32Array;
```

`pitchEffect.params.keepVibrato = { ...percent("Keep vibrato", 0, "Tune"), idleWhen: { robot: true } }`, after `amount`.

**Fixed values**

- Slow movement: for each stretch on one note without a rest, `toNote(pitch) − note`, averaged twice over 51 hops (25 before, 25 after). At the ends of the stretch only over what is there. With running sums, so that its cost does not depend on the length of the average.
- Swing: `toNote(pitch) − note − slowMovement`, times `keepVibrato / 100`. In `tuneCurve`: `wanted = (note − (toNote(pitch) − swing)) × amount`.
- The lead and both harmonies get it. A robot does not. At 0 no swing is passed, so the sum is the old one.
- `slowMovement` is worked out once per melody and only when it is needed, not for every step of the slider.

**Steps**

- [ ] Failing tests:

```ts
// slow-movement
it.each([4, 5.5, 7, 8])("leaves out a swing of 50 cents at %d times a second") // over whole swings in the middle of a 1 s note: rest below 3 cents
it("follows a voice that glides")                       // 0 to 60 cents over 1 s: within 3 cents, away from the ends
it("starts anew on every note and after every rest")
// tune-curve
it.each([4, 5.5, 7, 8])("keeps a vibrato of 50 cents at %d times a second")    // notes of 0.5, 1 and 2 s sung 30 cents off, speed 0: size within 10 %, middle within 5 cents
it("gives back half of it at half")                     // 25 cents ± 10 %
// pitch-effect
it("does what it did with nothing kept")                // no keepVibrato and 0: every sample equal; the golden files do not change
it("lets a sung vibrato through a hard tune")           // a made-up singer, speed 0, 100 %: the pitch found in the output swings 50 cents ± 10 %, middle within 5
it("keeps the vibrato of the harmonies as well")
it("changes while it plays without a restart")          // setParams with a new keepVibrato only: slowMovement is not worked out again
it("does not call an older change of a sound new")      // sameSound(stored without keepVibrato, preset) → true
```

- [ ] Run `npx vitest run src/core/pitch src/core/golden.test.ts`. Expected: fail, then the code, then PASS with no golden file touched.
- [ ] Adjust shows the slider by itself. Check it at 360 px, with the keyboard, and that it rests while Robot is on.
- [ ] Commit: `feat(engine): tuning can keep vibrato`

---

### Task 3: The notes that were sung, and missed

**Files:** Create `core/pitch/{own-pitch,singing}.ts` with tests. Modify `core/index.ts`.

**Interfaces — Consumes:** `slowMovement` (Task 2), `chooseNotes`, `sungRuns`, `toNote`.

**Interfaces — Produces:**

```ts
// singing.ts
/** What a voice is compared with. */
export interface PitchReference {
  readonly key: SongKey | null;
  /** How far its notes are from concert pitch. */
  readonly cents: number;
  /** Whether that is only where the singer begins, as nothing else sets the pitch. */
  readonly isOwn: boolean;
}
export interface Miss {
  readonly startFrame: number;      // in the vocal, as everywhere here
  readonly endFrame: number;
  readonly cents: number;           // below 0 is flat
  readonly where: "all" | "start" | "end";
}
export interface SungNote {
  readonly startFrame: number;
  readonly endFrame: number;
  readonly note: number;            // MIDI
  readonly miss: Miss | null;
}
export interface Singing {
  /** The voice at every hop, as a MIDI note with a fraction, seen from the reference. 0 is a rest. */
  readonly line: Float32Array;
  readonly notes: readonly SungNote[];
  readonly hasHeldNotes: boolean;
}
/** Yields progress from 0 to 1. */
export function* studySinging(pitch: Float32Array, reference: PitchReference): Generator<number, Singing, void>;
/** The notes furthest off for longest, in the order of the song. */
export function worstNotes(notes: readonly SungNote[], count: number): readonly SungNote[];

// own-pitch.ts
/** How far a singer is from concert pitch at every hop, in semitones, starting near `start`. */
export function* ownPitch(pitch: Float32Array, start: number): Generator<number, Float32Array, void>;
```

**Fixed values**

- **Own pitch:** the pitch of every sung stretch, averaged as in Task 2 but across notes. Only hops where that average moves less than 20 cents in 100 ms count (measured over 10 hops either way). Their distance from the nearest semitone goes into 20 bins of 5 cents for each second. For every second, the seconds around it count with weights falling in a straight line to 0 at 11 seconds. The offset is the one with the lowest mean distance, the short way round, plus 0.2 for each semitone it is away from the second before. With less than half a second of held voice around it, the last offset stays. Between seconds in a straight line.
- **Notes:** `chooseNotes` on the pitch moved by the reference. A note is a stretch on one of them without a rest. Shorter than 100 ms it is left out.
- **Held:** hops where the slow movement changes by less than 40 cents in 100 ms. A note is judged if at least 300 ms of it are held.
- **Miss:** the mean of the slow movement over all held hops is more than 28 cents off: `where: "all"`. Otherwise, if at least 600 ms are held, the first or last third of them (at least 300 ms), whichever is worse, if it is more than 40 cents off: `"start"` or `"end"`. Start and end frame are those of these hops.
- **Meant outside the key:** a mean of 75 cents or more moves `note` by a semitone that way before it is judged.
- **Held notes at all:** held hops in judged notes are at least a fifth of all sung hops.
- **Worst:** by `|cents| × length` of the miss.
- One `yield` at least for every 2,000 hops of averaging and after each part.

**Steps**

- [ ] Failing tests, with a melody in C major of 0.6 s notes and 50 ms rests, as pitch curves:

```ts
// own-pitch
it("hears that somebody sings 30 cents low")            // within 5 cents all along
it("follows a singer who sinks by 150 cents in a minute") // within 10 cents
it("is not fooled by a vibrato of 60 cents")            // within 5 cents of 0
it("stays where it was while nobody sings")
// singing
it("finds every note that is 40 cents off for half a second")   // up and down; with a beat, alone, 30 cents low, sinking, and with vibrato
it("finds none that is within 15 cents")                        // up and down in turn, both kinds of reference
it("does not count short notes, slides into a note or vibrato") // 200 ms notes 40 off; slides of 2 semitones in 200 ms; 60 cents of swing
it("hears that only the end was flat")                          // 1 s note, last third at −45: "end", within 5 cents
it("marks a singer who is 35 cents flat to the beat, but not alone")
it("takes a held note outside the key for meant")               // C sharp in C major: note 61, no miss
it("names the five worst in the order of the song")
it("has nothing to say about silence, one short note or an empty take") // no notes or no misses, hasHeldNotes false
it("hears no held notes in speech")                             // glides of 100 to 250 ms with a fixed seed
it("stays readable over three octaves")                         // notes 48 to 84 all there
it("never works for long at a time")                            // 10 minutes: the longest step under 50 ms, lower of two runs
```

- [ ] Run `npx vitest run src/core/pitch`. Expected: fail, then the code, then PASS.
- [ ] Real singing, behind `VOCALS_DIR` in a file of its own: at most 15 % of held notes marked, over all clips; in clips with a clear key, notes moved by 40 cents with a known reference are found for at least 85 %; every song and scale has held notes. Expected: near the numbers above.
- [ ] Commit: `feat(engine): hear which notes were off`

---

### Task 4: Through the worker, and a stretch of the song

**Files:** Modify `web/{protocol,engine-client,player,index}.ts`, `web/worker/{engine.worker,preview-stream}.ts` and tests.

**Interfaces — Produces:**

```ts
// EngineApi and EngineClient
studySinging(vocal: AssetRef, reference: PitchReference, options?: Pick<TaskOptions, "signal">): Promise<Singing>;  // as one object { vocal, reference } in the protocol
// Player
play(session: RenderSession, fromFrame: number, toFrame?: number): Promise<void>;
// StartPreviewParams
/** Where to stop, or null to play to the end. */
readonly toFrame: number | null;
```

**Rules**

- `studySinging` prepares the voice as `hearKey` does, then `runSteps`. `line` is transferred, not copied.
- The last 20 ms before `toFrame` fade out. Then it ends like a song: `onStopped` with that position. Without `toFrame`, or past the end of the song, nothing changes.
- A change while it plays that needs a new start keeps `toFrame`.

**Steps**

- [ ] Failing tests:

```ts
// preview-stream
it("ends where it was asked to, without a click")      // frames sent = toFrame − fromFrame; the last sample is 0; before the fade every sample as without it
it("plays to the end of the song if that comes first")
// player
it("still ends there after a change that starts it anew")
```

- [ ] Run `npx vitest run src/web`. Expected: fail, then the code, then PASS.
- [ ] Commit: `feat(engine): play a stretch of a song, and study the singing in the worker`

---

### Task 5: What the studio knows

**Files:** Create `studio/{singing-watcher,miss-text}.ts` with tests. Modify `projects/{song-facts,project}.ts`, `studio/{studio-store,fakes}.ts` and tests.

**Interfaces — Consumes:** Tasks 1, 3 and 4.

**Interfaces — Produces:**

```ts
// song-facts.ts
/** What the pitch view compares the voice with. */
export function pitchReference(project: Project): PitchReference;

// project.ts
export interface OffNotes { readonly count: number; readonly key: SongKey | null; readonly beatId: string | null }
interface Vocal { readonly offNotes?: OffNotes }
interface Project { readonly lastOffNotes: OffNotes | null }          // null in older projects
export function withOffNotes(project: Project, vocalId: string, offNotes: OffNotes): Project;
/** How many notes were off in the take before, if the two compare. */
export function lastCount(project: Project): number | null;

// StudioState
readonly isPitchOpen: boolean;
/** Null until it is worked out. */
readonly singing: Singing | null;
/** Whether the notes could not be worked out. */
readonly hasNoSinging: boolean;
readonly openPitch: () => void;
readonly closePitch: () => void;
/** The note whose spot is playing. */
readonly playingSpot: SungNote | null;
readonly playSpot: (note: SungNote) => void;

// miss-text.ts
export function missText(miss: Miss): string;
export function countText(count: number, last: number | null): string;
```

**Rules**

- **Reference:** the key is the picked one ("nearest" is none), or else `heardKey`, also while a robot is on. If the beat has a study that counts and `isSureOfTuning`, its pitch decides, worked out like `songTuning`. Otherwise `isOwn`, beginning at `sungKey.cents` seen from that key, or 0.
- **When:** while the view is open, the voice is `ready` and nothing is left to hear about the song. Again when the vocal or the reference changes; the last question counts, and older answers are dropped. Until then `singing` is null.
- **Off notes** of the answer go to the vocal with the key and beat they belong to, and are saved. `withTake` moves them to `lastOffNotes`, or null. `withUploadedVocal` sets null. `lastCount` needs the same root, scale and beat.
- **A spot** plays from 2 s before the miss to 1 s after it, in the song's time (`vocalStart` added), never before 0, with `hearOriginal(true)`. When it ends or is stopped by anything, the original goes off unless it was on before. If it ended by itself or by a tap on the same spot, the position is where the spot began. Play and seek then go on to the end of the song. Anything that changes the sound stops it.
- **The view closes** when a recording begins and when the vocal is replaced or the studio is left.
- **Text:** below 50 cents "A little flat" and "A little sharp", from there on "Flat" and "Sharp"; "Flat at the start", "Sharp at the end". Counts: "14 notes to work on.", "1 note to work on.", with "Your last take had 20." after it; "Right on the notes. Nothing to fix." for none.

**Steps**

- [ ] Failing tests:

```ts
// song-facts
it("compares with the beat when its pitch is clear")   // key of the beat, cents of the beat, isOwn false
it("compares with the singer's own pitch without a beat, and with drums")
it("compares with the picked key")                     // also with a robot on; "nearest" → null
// project
it("moves the count to the take before")               // withTake; an upload forgets it
it("does not compare counts of another key or beat")
it("opens a project from before")                      // lastOffNotes null, export unchanged
// studio-store
it("works out the notes only while the view is open")
it("never shows the answer to an old question")        // key changed while pending: the first result neither shows nor is stored
it("waits for the key of the song")
it("plays a spot from two seconds before to one after") // with a vocal 1.5 s after the beat and a nudge of −40 ms; and from 0 for a miss at 0.8 s
it("brings the sound back after a spot")               // it ended; pause; seek; play; another spot; a new key; closing
it("keeps the original on if it was on before")
it("closes for a recording, and knows the count of the take before")
it("says so when the notes cannot be worked out")      // hasNoSinging; opening again tries again
// miss-text
it.each([[-29, "all", "A little flat"], [-50, "all", "Flat"], [44, "end", "Sharp at the end"], [-60, "start", "Flat at the start"]])("…")
```

- [ ] Run `pnpm --filter web test`. Expected: fail, then the code, then PASS.
- [ ] Commit: `feat(web): know which notes were off, and play them`

---

### Task 6: The view

**Files:** Create `studio/{pitch-view,position-slider,key-picker,record-button}.tsx`, `studio/pitch-picture.ts` with a test. Modify `studio/{studio,transport,waveform-stage,key-menu,take-controls}.tsx`, `lib/tube.ts`.

**Interfaces — Produces:**

```ts
// pitch-picture.ts
/** The frames in view. */
export function viewAround(position: number, length: number, isPaged: boolean): { from: number; to: number };
/** The notes in view from low to high, and which of them get a name. */
export function rowsFor(singing: Singing, key: SongKey | null, height: number): { low: number; high: number; named: readonly number[] };
export function drawPitch(canvas: HTMLCanvasElement, view: PitchPictureProps): void;
```

**Behaviour and look**

- **Opening:** the button "See your pitch" in the row with Play, for everyone with a vocal, disabled while the studio is busy. The view takes the place of the waveform and its height, and the focus goes to its title. ✕ is named "Close your pitch" and gives the focus back to the button.
- **Picture:** ten seconds. The playhead stands at 3 s and the song moves under it, except at both ends of the song. With reduced motion it turns pages of ten seconds instead. Rows from the lowest to the highest note of the take, one more on each side and at least an octave. Names only where they have 14 px, the root of the key first. Rows of the key are faint lines. Notes are blocks in a quiet grey, the voice is the tube's pink line without its fill, and rests are gaps. A triangle of 10 px under a flat note points down, above a sharp one up, in the text colour. The beat is not drawn.
- **Moving through the song:** as in the waveform: tap, drag, arrows, Home and End. While a finger drags, the picture stands still.
- **Below it:** "Compared with the notes of A minor", or "Compared with the nearest notes", with the key picker beside it. If the reference is the singer's own pitch: "Your own pitch counts here, not a piano's." Then the count in a status region, "Start here:", and at most five buttons in a list, "▶ 0:42 A little flat", named "Play 0:42, a little flat". The one that plays shows ■ and stops with another tap. Then "Record again", with the question that Record asks.
- **Instead of the count:** "Getting to know your voice" and "Listening to your song" while they last; "There are no held notes in this take."; if it fails, "We couldn't work out your notes." with "Try again".
- The key picker is always there, whatever the sound uses, and is the same as the one by the sounds: a key picked in one shows in the other.
- At 360 px the title, ✕ and all buttons fit without sideways scrolling, and a spot button may take a whole line.

**Steps**

- [ ] Failing tests:

```ts
it("keeps the playhead at three seconds")              // position 20 s of 60: 17 to 27; 1 s: 0 to 10; 59 s: 50 to 60; a song of 4 s: 0 to 10
it("turns pages with reduced motion")                  // 9.9 s: 0 to 10; 10 s: 10 to 20
it("shows at least an octave, and all of three")       // one note: 12 rows; notes 48 to 84: 47 to 85
it("names the root first where there is little room")  // 208 px over 38 rows, A minor: only A; 320 px over 14 rows: every note of the key
```

- [ ] Take `PositionSlider`, `KeyPicker` and `RecordButton` out of the files they are in now, without a change in behaviour. All unit tests and `keyboard.spec.ts`, `recording.spec.ts` and `tuning.spec.ts` pass before anything else is built.
- [ ] The view. Screenshots at 360 and 1,280 px of: spots with marks; nothing to fix; no held notes; still listening; three octaves; the end of a song. Look at them before going on.
- [ ] Run `pnpm lint && pnpm typecheck && pnpm --filter web test`. Expected: PASS.
- [ ] Commit: `feat(web): see your pitch`

---

### Task 7: The whole way through

**Files:** Create `apps/web/e2e/pitch.spec.ts`, `docs/spikes/2026-12-29-your-pitch.md`. Modify `e2e/{audio,studio,adjust.spec,keyboard.spec}.ts`, `README.md`, the design's status and `docs/testing/phone-checklist.md`.

**Steps**

- [ ] `sungNotes` takes notes with a fraction already; it gets an option for vibrato (`{ cents, hertz }`). Browser tests:

```ts
test("the notes that were off are listed and marked")   // a scale in C with three notes 45 cents off: three spots with their times and words
test("a spot plays the untouched voice, then the sound is back") // the level meter moves, it stops by itself, Play goes on with the effects
test("with a beat, the beat decides")                   // sung 35 cents low: marked with the beat, not without it
test("from the pitch view to a new take")               // Record again, its question, the take; open again: "Your last take had 3."
test("picking another key changes the spots, and the count before is left out")
test("singing on the notes has nothing to fix")
test("a take without held notes says so")
test("the view works with the keyboard and at 360 px")  // open, move, play a spot, close, focus back; no sideways scrolling; 44 px
test("keep vibrato is heard in the export")             // Trap Snap at 0 and 100: the swing in the file below 10 cents and 50 ± 10
test("a project from before sounds the same")           // stored without the new fields: its export is equal, sample by sample
```

- [ ] The whole browser suite on the built app, the engine in two shards, and real singing in four parts, each at the same time as the others where they do not measure speed. Expected: PASS. Speed of all presets with "Keep vibrato" at 100: 20 times real time or better.
- [ ] The spike document holds the table above, how to repeat it, and the credit for VocalSet. The README names both features. The phone checklist gets "open Your pitch on a 5-minute take, note the time" and "move Keep vibrato while it plays".
- [ ] Commit: `test(web): vibrato and your pitch, the whole way through`, then check that GitHub is green.
