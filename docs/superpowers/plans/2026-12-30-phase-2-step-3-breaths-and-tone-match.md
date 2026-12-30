# Phase 2, round 1, step 3: Breaths and tone match Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Breaths can be made quieter without touching a word, and a voice can take on the tone of a recording of another one.

**Architecture:** The voice study also finds breaths, and a small voice effect turns them down. The tone of a voice is 21 numbers, measured in the worker while somebody sings. The difference between two of them becomes a curve in the song's mix, after the effects of the card, so that every card can use it. The studio keeps the other voice's numbers with the project and measures the singer's own once for each card.

**Tech Stack:** as before. Nothing is added.

**Spec:** [Beat and tuning](../specs/2026-12-29-phase-2-round-1-beat-and-tuning-design.md), "Breaths", "Tone match", "How it is built", "Testing", and step 3 of its build order

**Seven calls the design leaves open:**

1. **More than one breath-like sound between two notes, and none is touched.** People breathe once. Whispered lines have many, and this keeps nearly all of them safe.
2. **The curve is part of the mix, not of the list of effects.** It is heard after everything the card does, whatever the card is. In Adjust it looks and works like any other effect.
3. **It is measured on the card as we made it, not on the user's changes,** so the match never takes a change back.
4. **The song stays as loud as it was,** whatever the curve and the amount are.
5. **About half a minute of singing is measured,** spread over the take. That is enough, and quick on a phone.
6. **While the tone of a card is not known yet, the song plays without the match,** then glides into it. An export waits for it.
7. **A recording with two singers at once usually counts as a whole song.** It is not a voice on its own, and it can be used anyway.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer, and a song is as long in one as in the other. Nothing in `process` allocates. Results never depend on block size.
- No golden file changes. Breaths are off and tone match is unused in every approved sound. The `id` of a preset never changes.
- Every preset stays within 1.5 LU of the untouched take on songs and 2 on exercises, true peak below −1 dB, 20 times real time or better on one core, tone match included.
- Playback is rendered 160 ms ahead, so no single step of work in the worker takes longer than 50 ms on the build machine.
- "Turn down" goes from 0 to 24 dB, 12 when switched on. "Amount" goes from 0 to 100 %, 70 to begin with. The curve covers third octaves from 100 Hz to 10 kHz and never exceeds ±9 dB.
- On real singing no sung note and no consonant loses more than 1 dB. A known tone is brought back to within 2 dB in every band.
- The recording that is matched is not kept: only its name and numbers.
- Pink (`--voice`) stands for the voice and nothing else may use it. Colour is never the only sign. Never write "Auto-Tune".
- Everything works with a keyboard, a screen reader, a 360 px phone and reduced motion. Touch targets are at least 44 px.
- No music and no sung clips in the repository. No GPL or AGPL code.
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+. The build does not deploy anything.

**Left for later:** either of them in an approved sound (step 4, by ear); tone match with finished songs (round 3); real rap and real whispers.

## Measured before planning

A throwaway version ran on 133 VocalSet clips (Wilkins, Seetharaman, Wahl and Pardo, CC BY 4.0) of 20 trained singers, in which 155 breaths and 163 consonants were marked by eye in spectrograms.

| Question | Result |
| --- | --- |
| How loud breaths are, below the loud notes | 26 to 60 dB, half of them more than 40 |
| Breaths found | 132 of 155. Another 28 that were not marked look like breaths too |
| Most any sung note loses | Nothing, 1,333 notes, at 12 and at 24 dB |
| Most any consonant loses | 0.7 dB at 12 dB, 0.9 dB at 24 dB |
| What marked breaths lose at 12 dB | 9.3 dB in the middle |
| Whispered phrases made from speech, 18 to 36 dB below the singing | 0.2 % of their time is touched. Without call 1 it was up to 41 % |
| Single whispered words with a rest on both sides | Up to 1 in 4 is touched. **From sound alone, a short whisper and a breath are the same** |
| Hiss at −38 dB; a reverberant room | 23 and 38 of 75 breaths are still found: it does less, as it should |
| The same singer in another song: how far the two tones are apart | 2.6 dB on average, against 3.6 dB between two singers |
| Eight known tones (dull, thin, boxed in, as on a phone …), what smoothing takes off them | 1 dB at most, and 2.3 dB for a narrow bump |
| Curve drawn with 14 bells | Within 0.8 dB in the middle, 1.5 in 95 % of made-up curves |
| Cost of 14 bells in stereo, both channels in one loop | 2.4 ms for a second of audio. One sample at a time it is 6.2 ms, too slow for the slowest card |
| Whole songs and beats, with and without a voice, told from voices alone | 113 of 120 noticed; 1 of 224 voices taken for a song. Real beats: FSL10K, GiantSteps+ |
| Two singers at once | 15 of 24 count as a song |

## Review Focus

1. The vocal, the card or the match changes while a tone is being measured: the answer goes to the vocal and card it belongs to, or nowhere, and the new question is asked by itself. (Task 6)
2. The recording to match is no voice, silence, a second long, broken, or called off halfway: the old match stays, the panel says why, and nothing of it is left on the device. (Tasks 5 and 6)
3. A take without digital silence between lines, with the pauses cut out, shorter than a breath, or with hardly a note: nothing is turned down that is not a breath, and nothing crashes. (Task 1)
4. The match comes on, changes or goes while the song plays, also with "Hold for original": no click, no jump in loudness, and the last word is not cut off. (Tasks 3 and 4)
5. Projects and changed sounds from before this step: they open, sound the same, and are not called "Changed". (Tasks 2 and 6)

## File structure

```
packages/engine/src/core/
  voice/breaths.ts              finds breaths, from spectra of what is not sung
  voice/band-powers.ts          the power of a short stretch of audio in third octaves
  voice/analysis.ts             + breaths, file version 5
  breaths/breath-curve.ts       the gain at every hop
  breaths/breaths-effect.ts     the effect
  voice/hop-gains.ts            a gain curve at work, out of gate-effect.ts, for both effects
  sound/fading-filters.ts       + process(), many samples at once
  tone/voice-tone.ts            measures the tone of a voice
  tone/tone-curve.ts            from two tones and an amount to a curve that keeps the loudness
  tone/tone-filters.ts          draws a curve with bells
  tone/whole-song.ts            whether a recording is more than a voice
  renderer.ts                   + the curve, in the mix
packages/engine/src/web/        + learnVoice, measureSound
apps/web/src/features/projects/project.ts      + the match, and the tone of the vocal under each card
apps/web/src/features/projects/song-tone.ts    which curve a song gets, and what is still to be measured
apps/web/src/features/studio/tone-match.tsx    the part of Adjust above the effects
docs/spikes/2026-12-30-breaths-and-tone-match.md   what was measured, with credits
```

---

### Task 1: Finding breaths

**Files:** Create `voice/{breaths,band-powers}.ts` with tests, `testing/marked-breaths.ts`. Modify `voice/{analysis,study}.ts` and their tests, `testing/{module-contract,real-singing.test}.ts`.

**Interfaces**

- Produces: `VoiceAnalysis.breaths: Uint32Array`, pairs of hops `[from, to, from, to, …]` that rise and never overlap; empty in `NO_VOICE`.
- Produces: `findBreaths(source: FrameSource, study: Pick<VoiceAnalysis, "pitch" | "level">): Generator<number, Uint32Array, void>`.
- Produces: `class BandPowers { constructor(firstHz: number, count: number); readonly powers: Float64Array; read(samples: Float32Array): void }`: the power in `count` third octaves of a stretch, whose length is at most `SPECTRUM_FRAMES`, faded in and out. A band gets its share of a bin that reaches over its edge.

**The rule.** With `room` the level that 10 % of what is not sung stays below (digital silence apart) and `loud` the level that 5 % of the take is above, a hop is breath-like if it is more than 6 dB above `room` and 28 dB below `loud`, brighter bands (5–13 kHz) are at least 2 dB below the middle (700–4,100 Hz), and the low ones (120–550 Hz) at most 1 dB above it. All values are averaged over 9 hops. Pitches found for up to 40 hops in a row count as mistakes. Gaps of 4 hops are closed. A breath lasts at least 30 hops, 18 of them without a pitch, its tone moves by less than 2.2 dB (600 Hz–9 kHz), and it does not run straight into a sound (one 8 dB louder within 9 hops, without a dip of 8 dB). Two in one gap between notes: neither counts. Fewer than 10 % of all hops sung: none at all.

- [ ] Failing tests with made-up singers (`sing` with rests filled by noise):

```ts
it("finds a breath between two phrases")               // 300 ms of noise, -40 dB, below 5 kHz: one pair, each end within 5 hops
it("finds it again when the take is played louder or softer") // same pairs at -20 and +12 dB
it("leaves an s alone")                                // the same noise, only above 5 kHz: none
it("leaves a sound alone that runs into a note")       // an h, without a dip: none
it("leaves whispered words alone")                     // three stretches 120 ms apart in one rest: none
it("finds nothing in a take without notes, in silence, or in 100 ms")
it("finds nothing where the pauses were cut out or never quiet")
it("never does more than 50 ms of work at once")       // a stretch of 10 minutes of breath: steps between yields are counted in spectra, 200 at most
it("keeps breaths in the file, and asks for a new study of older files") // version 4: null
```

- [ ] Implement. `study.finish` gives breaths 5 % of its progress. Run `npx vitest run src/core/voice`. Expected: PASS.
- [ ] `testing/marked-breaths.ts` holds the names of clips and the hops of the marked breaths and consonants, with the credit. With `VOCALS_DIR`: at least 80 % of the marked breaths in the clips that are there are found. Expected: PASS on all 133.
- [ ] Commit: `feat(engine): find breaths`

---

### Task 2: Turning breaths down

**Files:** Create `voice/hop-gains.ts`, `breaths/{breath-curve,breaths-effect}.ts` with tests. Modify `gate/gate-effect.ts`, `effects.ts`, `golden.test.ts`, `testing/real-singing.test.ts`.

**Interfaces**

- Consumes: `VoiceAnalysis.breaths`.
- Produces: `class HopGains { set(gains: Float32Array): void; process(input, output, frames): void; reset(frame: number): void }`, taken out of `Gate` with its glide of 480 frames.
- Produces: effect `{ type: "breaths", name: "Breaths", stage: "voice", params: { turnDownDb } }` with the label "Turn down", 0 to 24, 12, step 0.5, registered between `gate` and `pitch`.
- Produces: `breathCurve(voice: VoiceAnalysis, turnDownDb: number): Float32Array`: 2 hops of care at each end of a breath, then 8 hops down in a straight line of dB.

- [ ] Failing tests:

```ts
it("turns a breath down by as much as it says, and nothing else") // the middle: -12 ± 0.1 dB; outside: equal samples
it("never cuts a breath off")                          // 24 dB: still -24, no gain of 0
it("changes nothing at 0 dB")                          // equal samples
it("glides when the control moves")                    // module contract
it("comes switched off in every approved sound, and in sounds changed before it existed") // presets package, edit-modules
```

- [ ] Take `HopGains` out of the gate first; its tests and golden file stay as they are. Then the effect. "every-effect" gets it at 0 dB, so its golden file stays.
- [ ] With `VOCALS_DIR`: no note (16 hops or more, median level within 28 dB of loud) and no marked consonant loses more than 1 dB at 12 and at 24 dB. Expected: PASS on all 133.
- [ ] Run `pnpm test`. Expected: PASS. Commit: `feat(engine): turn breaths down`

---

### Task 3: The tone of a voice, and a curve between two

**Files:** Create `tone/{voice-tone,tone-curve,tone-filters,whole-song}.ts` with tests. Modify `sound/{fading-filters,eq-effect}.ts`, `core/index.ts`.

**Interfaces**

- Consumes: `BandPowers`.
- Produces: `TONE_HZ: readonly number[]`, 100 · 2^(i/3) for i from 0 to 20.
- Produces: `interface VoiceTone { readonly db: readonly number[]; readonly evidence: readonly number[] }`, plain data for the project: mean power of each band in dB, over the time in which the note reaches down to it, and the share of that time.
- Produces: `measureTone(source: FrameSource, study: Pick<VoiceAnalysis, "pitch" | "level">): Generator<number, VoiceTone | null, void>`. Reads up to 8 stretches of 4 s, one in each eighth of the take, where there is most singing, from front to back and without gaps in a stretch. Null with less than half a second of singing.
- Produces: `interface ToneCurve { readonly db: readonly number[]; readonly gainDb: number }` and `toneCurve(own: VoiceTone, other: VoiceTone, amount: number): ToneCurve`, `amount` from 0 to 1: difference, less its mean, smoothed over 1.25 bands with the evidence as weight, no more than ±9 dB, times the amount. Bands with less than 10 % evidence follow their neighbours. `gainDb` keeps the loudness of `own`, weighed like ears do.
- Produces: `toneFilters(db: readonly number[]): readonly FilterCoefficients[]`: bells of Q 2 at 14 even steps, gains solved by least squares in four rounds; none for a flat curve.
- Produces: `soundsLikeWholeSong(study: Pick<VoiceAnalysis, "pitch" | "level">): boolean`: of what is within 60 dB of loud, less than half is sung, or less than 97 % is and the rest is less than 12 dB below the notes in the middle.
- Produces: `FadingFilters.process(block: AudioBlock, frames: number): void`, in place, the same samples as `advance` and `next`.

- [ ] Failing tests:

```ts
it("filters many samples as it filters one")           // equal samples, also over a change in the middle, for blocks of 1, 7 and 512
it("measures the same tone louder, and in two channels") // within 0.01 dB after the difference in level
it("does not ask a high voice about low bands")        // a singer at 400 Hz: no evidence at 100 to 250 Hz
it("is null without singing")
it("undoes a known tone")                              // eight tones on a made-up singer: every band within 2 dB
it("changes nothing between a voice and itself, or at 0 %")
it("stays within 9 dB, and keeps the loudness")        // a dull against a shrill one: within 0.5 LU
it("draws a curve")                                    // 200 made-up ones: 95 % within 1.7 dB
it("tells a voice from a song")                        // singer; singer over made-beat; made-beat alone; drums
```

- [ ] Implement. The EQ uses `process` too; every golden file stays. Run `npx vitest run src/core`. Expected: PASS.
- [ ] With `BEATS_DIR` and `VOCALS_DIR`: at least 90 % of beats alone and beats with a voice (equally loud, and 6 dB below it) count as songs, at most 2 % of voices alone do.
- [ ] Commit: `feat(engine): the tone of a voice`

---

### Task 4: The curve in the mix

**Files:** Modify `renderer.ts`, `renderer.test.ts`, `testing/{render-song,real-singing.test}.ts`, every place that builds `MixSettings`.

**Interfaces**

- Consumes: `ToneCurve`, `toneFilters`, `FadingFilters.process`.
- Produces: `MixSettings.vocalTone: ToneCurve | null`. It is heard after all effects and before the trim, in "mix" and in "vocal". `updateMix` glides to a new one. A song is longer by what the filters ring on.

- [ ] Failing tests:

```ts
it("gives the voice a tone after its effects")         // a sine at 1 kHz with +6 dB there: +6 + gainDb ± 0.3
it("leaves the beat alone")
it("glides to another tone while it plays")            // no step larger than the sine's own times 1.1
it("does the same after a seek as without one")        // 0.2 s later: within -60 dB
it("does not cut off what rings on")                   // the last block is below -80 dB, preview and export equally long
it("keeps the original as loud while it is compared")  // within 0.5 LU
it("changes no sample without a tone")
```

- [ ] With `VOCALS_DIR`: a dull and a thin tone put on real songs come back to within 2 dB in every band, through no card and through Natural. Expected: PASS.
- [ ] Speed of every preset with a curve, bundled: 20 times real time or better.
- [ ] Commit: `feat(engine): a tone in the mix`

---

### Task 5: In the worker

**Files:** Create `web/worker/measure-tone.ts` with a test. Modify `web/{protocol,engine-client,index}.ts`, `web/worker/{engine.worker,open-session}.ts`.

**Interfaces**

- Produces: `EngineClient.learnVoice(file: File, options?: ImportOptions): Promise<HeardVoice>`, `HeardVoice = { tone: VoiceTone | null; isWholeSong: boolean }`. Imports the file as a vocal, studies and measures it, and deletes it again whatever happens. Progress: import 60 %, study and tone the rest.
- Produces: `EngineClient.measureSound(session: RenderSession, options?): Promise<VoiceTone | null>`: the tone of the session's voice as its effects make it, levelled, without the beat and without `vocalTone`.
- Produces: `renderedSource(renderer: Renderer): FrameSource`, which only seeks when it has to.

- [ ] Failing tests:

```ts
it("hears a voice through its effects as an export would have it") // tone of measureSound against tone of the exported voice: within 0.2 dB
it("does not study a vocal that needs no voice effect twice")
it("can be called off between two steps")
it("deletes the recording when it is done, when it fails and when it is called off") // client with a fake worker
```

- [ ] Implement; run `npx vitest run src/web`. Expected: PASS. Commit: `feat(engine): learn the tone of another voice`

---

### Task 6: What the studio knows

**Files:** Create `projects/song-tone.ts` with a test. Modify `projects/{project,song-facts}.ts`, `studio/{studio-store,song-listener,fakes,error-messages}.ts` and tests.

**Interfaces**

- Consumes: `learnVoice`, `measureSound`, `toneCurve`.
- Produces in `project.ts`: `ToneMatch = { name: string; tone: VoiceTone; amount: number; isOn: boolean }`, `Project.toneMatch: ToneMatch | null`, `Vocal.tones?: Partial<Record<string, VoiceTone | null>>` by preset; `withToneMatch`, `withVocalTone(project, vocalId, presetId, tone)`.
- Produces in `song-tone.ts`: `takesToneMatch(card: SoundCard): boolean` (Clean vocal and Tuned), `vocalTone(project): ToneCurve | null`, `missingTone(project): { vocal, presetId, session: RenderSession } | null`.
- Produces in the store: phase `"matching"`; `matchVoice(file)`, `answerWholeSong(isWanted: boolean)`, `setToneMatch(change: Partial<Pick<ToneMatch, "amount" | "isOn">>)`, `removeToneMatch()`; `wholeSong: Pick<ToneMatch, "name" | "tone"> | null`, `matchProblem: string | null`.
- Produces in the listener: `newTone()`, `hearTones(signal)`, which goes on until no tone is missing. An edit that makes one missing starts it.

**Copy:** no voice: "We couldn't hear a voice in “{name}”. Try a recording of one person singing." Too little singing in the vocal: "There isn't enough singing in your take to match."

- [ ] Failing tests:

```ts
it("matches a voice at 70 %, on")                      // project, session has the curve once the tone is measured
it("keeps the amount for another recording")
it("asks before it uses a whole song")                 // nothing changes until answered; yes: used; no: the old one stays
it("keeps the old match when the recording has no voice, is broken or is called off")
it("measures each card once, and a new take afresh")
it("measures the next card when it is chosen while another is measured") // both answers go where they belong
it("does not measure for Original, Fun voices, or while the match is off")
it("measures the card as we made it")                  // with an edit: measureSound gets the untouched modules
it("waits for the tone before an export")
it("plays without the match while the tone is not known")
it("tries a tone that could not be measured again on the next visit only")
it("opens a project from before with no match, sounding the same")
```

- [ ] Implement; run `pnpm --filter web test`. Expected: PASS. Commit: `feat(web): match the tone of a voice`

---

### Task 7: What the user sees

**Files:** Create `studio/tone-match.tsx`, take the row out of `adjust-panel.tsx` into `studio/effect-row.tsx`. Modify `adjust-panel.tsx`, `studio.tsx`, `task-progress.tsx`, `take-controls.tsx` (its `FileButton` moves to `studio/file-button.tsx`).

**What it is.** The first section in Adjust, titled "Match a voice".

- Without a match: "Give your voice the tone of another recording. Use one voice on its own, without a beat." and the button "Choose a recording".
- With one: a row like every effect, "Tone match", with its switch, unfolded at first, "Amount", the name of the recording, and the buttons "Change" and "Remove". Below it, while the tone is measured: "Matching your voice…".
- While a recording is learned: its progress and "Cancel", in the panel. The page behind it shows no second bar.
- Fun voices: "Tone match works with Clean vocal and Tuned sounds." and no button.
- The question about whole songs in a dialog: title "This sounds like a whole song", text "Tone match needs a voice on its own.", buttons "Cancel" and "Use it anyway".

- [ ] Take the row and the file button out without a change in behaviour; `adjust.spec.ts` and `import-export.spec.ts` pass before anything else is built.
- [ ] Build it. After "Remove" the focus goes to "Choose a recording", after a match to the row. Problems are said in the panel, in a `role="status"`.
- [ ] Screenshots at 360 and 1,280 px of: nothing yet; learning; a match; the question; a problem; Fun voices; Breaths unfolded. Look at them before going on.
- [ ] Run `pnpm lint && pnpm typecheck && pnpm --filter web test`. Expected: PASS. Commit: `feat(web): match a voice in Adjust`

---

### Task 8: The whole way through

**Files:** Create `apps/web/e2e/{breaths,tone-match}.spec.ts`, `docs/spikes/2026-12-30-breaths-and-tone-match.md`. Modify `e2e/{audio,studio}.ts`, `README.md`, the design's status, `docs/testing/phone-checklist.md`.

- [ ] Browser tests:

```ts
test("breaths are quieter in the export, and the notes are not") // -12 ± 1 dB in the breath, 0 ± 0.2 on the notes
test("a dull voice takes on a bright one")             // the export's highs against its lows: more than 3 dB brighter; amount 0: as before
test("the match stays with the song from card to card, and Fun voices leave it out")
test("a match is still there after a reload, and the recording is not") // no file left in storage
test("a whole song is only used when asked for")
test("a recording without a voice says so, and the old match stays")
test("the match can be used with the keyboard alone, and fits 360 px")
test("a project from before opens and sounds the same") // sample by sample
```

- [ ] The whole browser suite on the built app, the engine in two shards, and real singing in four parts, each at the same time as the others where they do not measure speed. Expected: PASS.
- [ ] The spike document holds the table above, how to repeat it, and the credits. The README names both features. The phone checklist gets "match a voice, note the time" and "move Amount while it plays".
- [ ] Commit: `test(web): breaths and tone match, the whole way through`, then check that GitHub is green.
