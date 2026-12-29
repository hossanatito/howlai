# Phase 1, step 5: Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** All twenty sounds are in the studio, each one approved by the founder's ear, and Phase 1 is done.

**Architecture:** The nine missing sounds are data: chains of the twelve effects that exist, in the presets package. No new effect and no new control. The engine changes in one place: a song now ends when its longest echo has faded, instead of after all of them one by one.

**Tech Stack:** as before. Nothing is added.

**Spec:** [Phase 1 design](../specs/2026-12-28-phase-1-core-studio-design.md), "Presets", "Testing", "Done when" and step 5 of its build order

**To listen to:** a private page with all twenty, made by this engine with the settings below, comes with this plan. What the founder writes there is built, not the draft.

**Five differences from the design:**

1. **Soft Tune and Hard Tune go.** They were stand-ins from step 1 and are not among the twenty. Afro Glide and Afro Snap do the same job and sound finished. Nothing has been released, so nothing is converted: a test project that used one opens with Original.
2. **The founder listens before the build as well as after it,** so the first round of changes costs numbers and not code.
3. **Songs end sooner.** Worship Hall adds 5.0 s to a song in place of 8.4. Nothing that can be heard is cut off.
4. **Echo times are fixed.** They suit the usual tempo of each style (Afrobeats about 104, Amapiano about 112 beats a minute) and do not follow the beat, because the studio does not know its tempo.
5. **Small findings from the review of step 4 are fixed here,** before anyone but the founder sees the studio.

## Global Constraints

- Audio is 48,000 Hz, 32-bit float; vocals are mono, beats stereo, up to 28,800,000 frames (10 minutes).
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- Preview and export share one renderer, and a song is as long in one as in the other. Nothing in `process` allocates. Results never depend on block size.
- No golden file changes.
- Every preset: within 1.5 LU of the untouched take on songs and 2 on exercises, true peak below −1 dB, 20 times real time or better on one core of the build machine, every value on a step of its control, every effect once at most.
- An `id` never changes once its preset has shipped. The eleven sounds that stay keep every value they have, unless the founder asks for a change.
- No preset ships before the founder has heard it.
- Hints start with a capital and have 21 characters at most. Never write "Auto-Tune".
- Pink (`--voice`) stands for the voice and nothing else may use it.
- Everything works with a keyboard, a screen reader, a 360 px phone and reduced motion. Touch targets are at least 44 px.
- No sung clips in the repository. Wherever VocalSet is heard, it is credited.
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- The build does not deploy anything.

**Left for later:** finding the tempo of a beat, and echoes that follow it (Phase 2, with finding the key); a sound demo on the landing page, which needs a vocal the founder owns; dry rap, Afrobeats and gospel takes to tune with, which VocalSet does not have; a list of every MIT notice and a content security policy (first deployment); real phones.

## Measured before planning

71 clips from VocalSet, 35 of them songs. "Off" is how far the loudness is from the untouched take after the trim.

| Sound | Trim | Songs off by up to | Exercises | True peak |
| --- | --- | --- | --- | --- |
| Afro Clean | −0.1 dB | 0.9 LU | 1.9 LU | −2.3 dB |
| Log Drum Ready | −1.7 dB | 1.0 LU | 1.9 LU | −1.4 dB |
| Pop Polish | −1.1 dB | 1.0 LU | 1.8 LU | −1.4 dB |
| Afro Glide | −0.2 dB | 0.9 LU | 1.4 LU | −2.0 dB |
| Afro Snap | −0.2 dB | 1.2 LU | 1.6 LU | −4.4 dB |
| Piano Drift | −2.6 dB | 1.1 LU | 1.8 LU | −1.4 dB |
| Melodic Rap | −1.8 dB | 1.1 LU | 1.5 LU | −4.4 dB |
| R&B Silk | −0.7 dB | 1.0 LU | 1.8 LU | −1.6 dB |
| Pop Gloss | −2.3 dB | 1.3 LU | 1.6 LU | −1.4 dB |

| Question | Result |
| --- | --- |
| Slowest sounds, alone on one core | Worship Harmony and Piano Drift 22 times real time, then Trap Upfront, Afro Snap and Trap Snap with 25 |
| On a phone's single speaker, where left and right are added up | The widest, Pop Gloss, gets 1.1 to 1.4 dB softer than in stereo. Every other one loses 1.2 dB at most |
| Do neighbours differ | Not enough at first: Pop Polish and Afro Clean were 0.3 dB apart in tone. In the version below no two in a pack are closer than 0.5 dB in tone together with 5 dB in how long they ring on, except Afro Snap and Trap Snap (0.5 dB, and 2 dB in width and ring). The founder is asked to compare those two. All twenty card pictures differ |
| What a song adds after the last word now | The tails of all effects, one after the other: Worship Hall 8.4 s, Piano Drift 10.1 s. They are 60 dB down after 2.7 and 3.0 s |
| What is left at the new end | 98 dB below the loudest moment or less, in every preset. With an echo a second late into a hall, at full mix: 94 dB below. The longest delay into the longest reverb: 87. Two equal fades, the worst case: 80 |
| Ending at 0.8 of that | Only 63 dB below in the worst case, which can be heard. Not done |
| Rendering past the end of a song | Gives the same samples up to the end, then silence. So golden files can keep their length |

## Review Focus

1. A take that stops in the middle of a loud note, with a far echo into a large hall: the end fades out and is not cut off, and the file is as long as the studio says. (Task 1)
2. Rap, whispers or a noisy take where no note is found, on a tuned sound: the tuning leaves the words alone, and every tuned sound still works. (Task 2)
3. A project that used Soft Tune or Hard Tune, with changes to it: it opens with Original, and its changes to other cards are still there. (Task 2)
4. Eight cards in one pack on a 360 px phone: the last one can be reached by finger and keyboard, and is in sight after a reload. (Task 2)
5. A beat is taken away while the Adjust panel is open: the panel, and the place in it, stay. (Task 3)

## File structure

```
packages/engine/src/core/
  module.ts                     + fadeFrames
  chain.ts                      the new end of a chain
  sound/{delay,reverb}-effect.ts  say how much of their tail is fading
packages/presets/src/
  index.ts                      types, helpers, the list
  clean-vocal.ts                Natural to Pop Polish, and the tones and rooms that tuned sounds share
  tuned.ts                      Afro Glide to Pop Gloss
  fun-voices.ts                 Robot to Octave Twins
  build.ts                      effect(), tune() and other helpers
apps/web/src/app/page.tsx       Afro Snap in place of Hard Tune
apps/web/e2e/studio.ts          + tuneOnly()
```

---

### Task 1: Songs end when the last echo has faded

**Files:** Modify `core/{module,chain}.ts`, `core/sound/{delay,reverb}-effect.ts`, `core/golden.test.ts`, `testing/module-contract.ts`. Tests in `core/chain.test.ts`, `core/renderer.test.ts`.

**Interfaces — Produces:**

```ts
interface ModuleDefinition {
  /* as before */
  /** The part of the tail in which the sound only fades. Effects in a row fade at the same time, so of these only the longest counts. */
  fadeFrames?(values: ParamValues, sampleRate: number): number;
}
```

**Fixed values**

- Delay: its fade is all repeats after the first echo, `framesOf(values) * repeats`. Reverb: `1.5 × seconds`, without the pre-delay. All others have none.
- A chain's tail: the sum of `tailFrames − fadeFrames`, plus the longest `fadeFrames`. Effects that are off count for neither.
- Voice effects and sound effects are two chains and still add up, as the voice effects have no fades.
- A golden test renders as many frames as its file has, and separately checks that the song is not longer than that. A new file gets `totalFrames`.

**Steps**

- [ ] Failing tests, then the code:

```ts
// module contract, for every effect
it("fades for no longer than its tail")                     // 0 ≤ fadeFrames ≤ tailFrames, at both ends of every control
// chain
it("adds up what comes late, and counts the longest fade once")   // delay 300 ms, feedback 50%, then reverb 2 s, pre-delay 20 ms: 14,400 + 480 + 960 + 201,600
it("is as long as before with one effect")
// renderer
it.each(["an echo a second late into a hall", "echoes and a hall that fade alike", "the longest delay into the longest reverb"])("does not cut off %s")
//   a loud note that stops at full level; the last 50 ms are more than 75 dB below the loudest moment
```

- [ ] Run: `cd packages/engine && npx vitest run src/core`. Expected: PASS, and `git status` shows no golden file.
- [ ] Browser test in `e2e/presets.spec.ts`: `test("a song ends soon after its last echo")`. Worship Hall on a 3 s take: the WAV is as long as the studio says to the second, and less than 5.5 s longer than the take.
- [ ] Commit: `fix(engine): songs end when their longest echo has faded`

---

### Task 2: The twenty

**Files:** Create `presets/src/{build,clean-vocal,tuned,fun-voices}.ts`. Modify `presets/src/{index,index.test,real-singing.test}.ts`, `apps/web/src/app/page.tsx`, `e2e/studio.ts`, `e2e/{tuning,adjust,cards,presets,landing}.spec.ts`, and the unit tests that use `hard-tune` or `soft-tune`.

**Interfaces — Consumes:** Task 1 only through the length of exports. **Produces:** `packs`, `presets`, `SoundCard`, `Pack` as before; `presets` has 21 entries. In e2e:

```ts
class Studio { tuneOnly(): Promise<void> }     // Afro Snap with the gate off and every sound effect removed, by way of the Adjust panel
```

**Fixed values**

- Order: Original · Natural, Afro Clean, Log Drum Ready, Trap Upfront, Worship Hall, Pop Polish · Afro Glide, Afro Snap, Piano Drift, Trap Snap, Melodic Rap, Worship Harmony, R&B Silk, Pop Gloss · Robot, Telephone, Lo-fi Tape, Deep Voice, Helium, Octave Twins.
- The new nine, before the founder's changes. Effects run in the order shown. "Cleanup 9" is its amount; gates have a sensitivity of 12 dB. Tuning is at 100% on the song's key.

| Sound | Hint | Trim | Effects |
| --- | --- | --- | --- |
| Afro Clean | Warm, with an echo | −0.1 | cleanup 9 → gate 12 dB → EQ low cut 70 Hz, low shelf 200 Hz 1.5 dB, bell 1 at 450 Hz −2.5 dB, bell 2 at 5000 Hz 3 dB (Q 0.7), high shelf 10000 Hz 2 dB → compressor −23 dB, 3.5:1, 8/110 ms → de-esser 50 → delay 290 ms, feedback 30, brightness 45, mix 24, ping-pong → reverb size 35, 1.1 s, pre-delay 20 ms, brightness 45, mix 14 |
| Log Drum Ready | Leaves the bass room | −1.7 | cleanup 9 → gate 12 dB → EQ low cut 140 Hz, low shelf 300 Hz −4 dB, bell 1 at 600 Hz 1.5 dB (Q 0.8), bell 2 at 2500 Hz 3 dB (Q 0.7), high shelf 9000 Hz 1 dB → compressor −22 dB, 3:1, 8/120 ms → de-esser 50 → delay 400 ms, feedback 35, brightness 40, mix 18, ping-pong → reverb size 65, 2.2 s, pre-delay 30 ms, brightness 50, mix 36 |
| Pop Polish | Shiny and wide | −1.1 | cleanup 9 → gate 12 dB → EQ low cut 100 Hz, bell 1 at 350 Hz −2 dB (Q 0.7), bell 2 at 4500 Hz 2.5 dB (Q 0.7), high shelf 9000 Hz 5 dB → compressor −25 dB, 4:1, 6/100 ms → de-esser 65 → doubler level 45, drift 30, width 100 → reverb size 30, 1.3 s, pre-delay 25 ms, brightness 75, mix 20 |
| Afro Glide | Soft tune, warm echo | −0.2 | cleanup 9 → gate 12 dB → tune at 60 ms → EQ low cut 70 Hz, low shelf 200 Hz 1.5 dB, bell 1 at 450 Hz −2.5 dB, bell 2 at 5000 Hz 3 dB (Q 0.7), high shelf 10000 Hz 2 dB → compressor −23 dB, 3.5:1, 8/110 ms → de-esser 50 → delay 290 ms, feedback 30, brightness 45, mix 24, ping-pong → reverb size 40, 1.3 s, pre-delay 20 ms, brightness 45, mix 18 |
| Afro Snap | Hard tune with bounce | −0.2 | gate 18 dB → tune at 0 ms → EQ low cut 100 Hz, bell 1 at 350 Hz −3 dB, bell 2 at 4500 Hz 4 dB (Q 0.7), high shelf 9000 Hz 4 dB → compressor −25 dB, 4.5:1, 5/90 ms → de-esser 65 → saturation 6 dB, 12000 Hz, mix 30 → delay 145 ms, feedback 45, brightness 55, mix 30, ping-pong → reverb size 20, 0.8 s, pre-delay 10 ms, brightness 60, mix 14 → limiter −4 dB |
| Piano Drift | Soft and floating | −2.6 | cleanup 9 → gate 12 dB → tune at 110 ms → EQ low cut 140 Hz, low shelf 300 Hz −4 dB, bell 1 at 600 Hz 1.5 dB (Q 0.8), bell 2 at 2500 Hz 3 dB (Q 0.7), high shelf 9000 Hz 1 dB → compressor −22 dB, 3:1, 8/120 ms → de-esser 50 → delay 400 ms, feedback 45, brightness 40, mix 26, ping-pong → reverb size 80, 3.2 s, pre-delay 40 ms, brightness 45, mix 50 |
| Melodic Rap | Tuned, close, thick | −1.8 | gate 18 dB → tune at 20 ms → EQ low cut 80 Hz, low shelf 180 Hz 2.5 dB, bell 1 at 450 Hz −2 dB, bell 2 at 2000 Hz 2.5 dB (Q 0.8) → compressor −27 dB, 5:1, 4/80 ms → de-esser 50 → saturation 11 dB, 9000 Hz, mix 50 → doubler level 60, drift 40, width 100 → reverb size 10, 0.4 s, pre-delay 0 ms, brightness 45, mix 10 → limiter −4 dB |
| R&B Silk | Warm and silky | −0.7 | cleanup 9 → gate 12 dB → tune at 140 ms → EQ low cut 60 Hz, low shelf 200 Hz 0.5 dB, bell 1 at 500 Hz −1.5 dB, bell 2 at 2800 Hz −1.5 dB (Q 0.7), high shelf 10000 Hz 3 dB → compressor −24 dB, 3:1, 15/180 ms → de-esser 55 → doubler level 35, drift 40, width 100 → reverb size 55, 2 s, pre-delay 30 ms, brightness 30, mix 30 |
| Pop Gloss | Tuned, wide and shiny | −2.3 | gate 12 dB → tune at 25 ms → EQ low cut 100 Hz, bell 1 at 350 Hz −2 dB (Q 0.7), bell 2 at 4500 Hz 2.5 dB (Q 0.7), high shelf 9000 Hz 5 dB → compressor −25 dB, 4:1, 6/100 ms → de-esser 65 → doubler level 70, drift 35, width 100 → reverb size 40, 1.6 s, pre-delay 25 ms, brightness 80, mix 26 |

- The founder also picks Deep Voice: A as it is now, an octave lower (shift −12, tone −3, trim 2.4), or B with the same notes and a bigger body (shift 0, tone −5, trim 0). Without an answer it stays A.
- Trims are measured again after the founder's changes: the median of the 35 songs, to 0.1 dB.
- `songKeyUse`: "notes" for Afro Glide, Afro Snap, Piano Drift, Melodic Rap, R&B Silk and Pop Gloss; "none" for the three clean ones.
- The landing page shows Original, Afro Snap, Worship Harmony, Worship Hall, Robot and Deep Voice.
- The browser tests that measure notes used Hard Tune, which had tuning and nothing else. They use `tuneOnly()` and keep every limit they have. The others pick Afro Snap for Hard Tune and Afro Glide for Soft Tune.

**Steps**

- [ ] Failing tests, then the code:

```ts
// presets
it("are the twenty of the design, in its order")            // names and packs, written out
it("tune nothing in a take without notes")                  // each tuned sound on hiss is like the same chain with the pitch effect off: likeness > 0.999, and > 0.95 for Worship Harmony, whose room gets the voice in stereo
it("keep their body on a single speaker")                   // left and right added up: at most 2 dB softer than in stereo, on the synthetic singer
// project
it("opens with Original when its sound is gone, and keeps the changes to others")   // presetId "hard-tune", edits for "hard-tune" and "natural"
// e2e/cards.spec.ts
test("the last card of a full pack can be reached on a small phone")   // 360 px: End key and swipe to Pop Gloss; in sight after a reload
```

- [ ] Run: `pnpm --filter @howlsai/presets test && pnpm --filter web test`, then build and `pnpm --filter web test:e2e --trace off`. Expected: PASS.
- [ ] Run the real-singing tests of the presets on all 71 clips, in four parts. Expected: PASS for all twenty.
- [ ] Commit: `feat(presets): the twenty sounds`

---

### Task 3: Small findings from step 4

**Files:** Modify `studio.tsx`, `studio-header.tsx`, `compare-button.tsx`, `browser-deps.ts`, `engine-client.ts`. Tests in `e2e/{adjust,compare}.spec.ts` and `browser-deps.test.ts`.

**Fixed values**

- The Adjust panel also stays open in the phase "saving" while there is a vocal, so taking the beat away leaves it alone. A recording still closes it.
- Escape in the project name puts the old name back and goes no further. Escape anywhere else still closes the panel.
- While the compare button is held, other pointers on it do nothing: only the one that pressed can let go.
- If the browser does not allow `localStorage`, the studio opens with the usual nudge and formats and does not remember them.
- The comment in `engine-client.ts` that calls every export a WAV is put right.

**Steps**

- [ ] Failing tests, then the code:

```ts
// e2e/adjust.spec.ts
test("the panel stays open when the beat is taken away")
test("Escape in the project name does not close the panel")
// e2e/compare.spec.ts
test("a second finger does not leave the song playing")      // paused, two touches, both lifted: paused, at the same place
// browser-deps
it("works without localStorage")                             // reading and writing throw
```

- [ ] Run: `pnpm --filter web test`, then build and the browser tests. Expected: PASS.
- [ ] Commit: `fix(web): small things found in the review of the studio`

---

### Task 4: The founder's ear, and the end of Phase 1

**Files:** Modify `packages/presets/src/*.ts`, `docs/testing/phone-checklist.md`, `docs/superpowers/specs/2026-12-28-phase-1-core-studio-design.md`, `README.md`.

- [ ] Put the finished sounds on the listening page, at the same address, with what changed since the last round.
- [ ] The founder marks every sound "Keep" or "Change". Each change: new values, trims and tests as in Task 2, one commit for a round: `feat(presets): changes from the founder's round <n>`. This goes on until all twenty are "Keep". **This step waits for the founder.**
- [ ] Phone checklist: Afro Snap and Afro Glide in rows 11 and 12. New row 20: "Play a take through all twenty on the phone's own speaker, then on headphones": "The voice stays clear and full on both."
- [ ] Design: the hints and names as approved, step 5 as built, and what is left until the first deployment under "Done when".
- [ ] Everything once more: unit tests, browser tests, the real-singing checks on 71 clips, speed of all twenty alone on one core. Expected: PASS, and 20 times real time or better.
- [ ] Commit: `docs: phase 1 is done`
