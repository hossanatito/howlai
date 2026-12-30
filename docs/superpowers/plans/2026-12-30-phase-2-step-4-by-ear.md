# Phase 2, round 1, step 4: By ear Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The founder hears echoes in time, kept vibrato, quieter breaths and matched voices, decides how much of each the sounds get, and the round is done.

**Architecture:** First two loose ends of step 3, because this step may change sounds: a measured tone remembers the effects it was measured through, and a recording that was left behind by a closed tab goes at the next start. Then the private listening page, which runs the engine itself, so that the founder's own voice, beat and recordings can be used. The verdict is numbers in the presets.

**Tech Stack:** as before. The listening page is one HTML page with the bundled engine. It is not part of the repository.

**Spec:** [Beat and tuning](../specs/2026-12-29-phase-2-round-1-beat-and-tuning-design.md), step 4 of its build order, "Keeping vibrato", "Breaths", "Tone match" and "Done when"

**Four calls the design leaves open:**

1. **Vibrato is judged in Pop Gloss, Melodic Rap and Afro Glide.** The softer ones tune so slowly that they keep
   nine tenths of it anyway, as measuring showed, and the two Snap sounds are meant to sound tuned.
2. **Breaths are judged in Melodic Rap, Trap Upfront, Trap Snap and Natural,** where they are heard most. In
   sounds with a large hall it covers them, and turning them down changes less than 1 dB. What is right for
   these is used for others only if the founder says so.
3. **A sound with a new setting is a new sound for everybody.** Projects that use it untouched get it. Ones that changed it by hand keep what they have.
4. **A left recording goes at the next start of the app,** once nothing has written to it for ten seconds. A tab that is still working on one has it open, and an open file cannot be removed.

## Global Constraints

- Everything in the constraints of [step 3](2026-12-30-phase-2-step-3-breaths-and-tone-match.md) still holds.
- The `id` of a preset never changes. Golden files change only for a sound the founder changes.
- Every preset stays within 1.5 LU of the untouched take on songs and 2 on exercises, true peak below −1 dB, 20 times real time or better on one core.
- VocalSet is credited wherever its clips are heard: Wilkins, Seetharaman, Wahl and Pardo, CC BY 4.0, doi 10.5281/zenodo.1442513. No clips in the repository.
- The listening page is private, and files opened in it never leave the device.
- The build does not deploy anything.

## Review Focus

1. **A sound changes after a voice was measured through it:** the voice is measured again by itself, the old curve is not used, and nobody has to do anything.
2. **A project from step 3 with tones stored the old way:** it opens, and its voice is measured again.
3. **Two tabs, one of them learning a recording while the other starts:** the first one finishes.
4. **A project that is open somewhere, or unsaved, when the app starts:** none of its own audio is removed.
5. **Own files on the listening page that are silent, broken or an hour long:** it says so and goes on working.

---

### Task 1: A measured tone belongs to the sound as it was

**Files:**
- Modify: `apps/web/src/features/projects/project.ts`, `apps/web/src/features/projects/song-tone.ts`, `apps/web/src/features/studio/song-listener.ts` only if types require it
- Test: `apps/web/src/features/projects/song-tone.test.ts`, `apps/web/src/features/studio/studio-store.test.ts`, `apps/web/e2e/tone-match.spec.ts`

**Interfaces:**
- Produces: `interface SoundTone { readonly modules: Modules; readonly tone: VoiceTone | null }`, `Vocal.soundTones?: Readonly<Partial<Record<string, SoundTone>>>` in place of `Vocal.tones`; `withVocalTone(project, { vocal, presetId, modules }: MissingTone, tone)`; `MissingTone` gains `modules: Modules`, the effects the preset had when the question was asked.

- [ ] **Step 1: Write the failing tests** in `song-tone.test.ts`: "measures again once the sound itself has changed" (a stored tone with other modules: `missingTone` gives the vocal and preset, `vocalTone` is null); "keeps a tone whose sound is the same" (same data in another object: nothing missing); "measures again what an older version stored" (a vocal with `tones: { natural: own }` and no `soundTones`: missing).
- [ ] **Step 2: Run them.** `cd apps/web && npx vitest run src/features/projects` Expected: the new ones fail.
- [ ] **Step 3: Implement.** The field gets a new name, so whatever step 3 stored counts as not measured. Compare with `sameSound` from the engine, which knows about voice effects that were added later.
- [ ] **Step 4: Run** `npx vitest run src` and the browser file `tone-match`. Expected: all pass.
- [ ] **Step 5: Commit** `fix(web): measure a voice again when its sound changes`

### Task 2: Nothing is left of a recording that was matched

**Files:**
- Modify: `packages/engine/src/web/engine-client.ts`, `packages/engine/src/web/worker/sweep.ts`, `packages/engine/src/web/worker/engine.worker.ts`
- Create: `packages/engine/src/web/borrowed.ts`
- Test: `packages/engine/src/web/worker/sweep.test.ts`, `packages/engine/src/web/engine-client.test.ts`, `apps/web/e2e/tone-match.spec.ts`

**Interfaces:**
- Produces: `newBorrowedId(): string` and `isBorrowed(id: string): boolean` in `borrowed.ts`; `SweepOptions.only?: (id: string) => boolean`.

- [ ] **Step 1: Write the failing tests:** "removes only what it is asked about" (sweep with `only` leaves other old files); "marks a recording that is only listened to" (the id `learnVoice` imports with satisfies `isBorrowed`, the id of an ordinary import does not); browser: "a recording left behind by a closed tab is gone at the next start" (put a file with a borrowed id, a normal one next to it, both older than ten seconds, reload: the first is gone, the second is there).
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.** On start the worker sweeps audio and voice studies with `only: isBorrowed, olderThanMs: 10_000`, next to the sweep of the exports, and ignores failures.
- [ ] **Step 4: Run** `npx vitest run src/web` in `packages/engine` and the browser file `tone-match`. Expected: all pass.
- [ ] **Step 5: Commit** `fix(engine): remove a recording that a closed tab left behind`

### Task 3: The listening page

**Files:** none in the repository. The page keeps its address, so the founder finds it where the last round was.

What it has, in this order. Each card has a row of settings; a tap changes over at the same place in the song. "This one" under it keeps the setting that is heard as the verdict, with room for a note. All notes can be copied as text.

1. **Echoes in time:** Afro Clean, Afro Snap, Log Drum Ready, Piano Drift, Trap Upfront and Worship Hall, each over a beat in its style at a slow, a middle and a fast tempo. Settings: "In time" and "As before".
2. **Keep vibrato:** the three sounds above with 0, 25, 50, 75 and 100 %, with a singer who has a lot of it.
3. **Breaths:** the four sounds above with "Off", 6, 12 and 24 dB, with singers whose breaths are easy to hear. Then the sounds in real songs that may be a breath or the end of a word, each with "Breath" and "Part of a word".
4. **Match a voice:** two singers who sound different, each brought to the other, through Natural and Afro Glide, with 0, 40, 70 and 100 %. The other voice can be heard by itself.

A singer's own voice, own beat and own recording to match can be opened. The beat can be switched off.

- [ ] **Step 1: Choose the clips by measuring,** not by name: most vibrato, loudest breaths, tones furthest apart. Write down which and why.
- [ ] **Step 2: Build the page** from the engine at the head of this branch.
- [ ] **Step 3: Measure what the page plays,** as it plays it. Expected: an echo in time lands within 5 ms of a straight or dotted note at all three tempos; at 100 % the swing keeps 90 % of its size, at 0 less than at 100; breaths go down with the setting and the loudest note does not; at 100 % the voice is nearer in tone to the other one than at 0; all settings of a card are within 1 LU of each other.
- [ ] **Step 4: Open it** at 360 and 1,280 px, press everything once, with own files too (also a silent and a broken one). Expected: no error, nothing wider than the screen.
- [ ] **Step 5: Publish it,** private, and give the founder the link. **Here the build waits for the verdict.**

### Task 4: The verdict

**Files:** `packages/presets/src/*.ts`, golden files and trims of the changed sounds, `docs/spikes/2026-12-30-by-ear.md` with the verdict and what was heard

- [ ] **Step 1: Put the settings into the sounds,** test first: `index.test.ts` states which sounds keep how much vibrato and turn breaths down by how much.
- [ ] **Step 2: Measure their trims again** with the 35 sung songs, and run the real singing checks. Expected: within the limits above.
- [ ] **Step 3: Commit** `feat(presets): the settings chosen by ear`

## Closing

- [ ] All unit and browser tests, real singing in four parts, and GitHub are green.
- [ ] One independent review of the branch with the Review Focus above, one pass of fixes.
- [ ] The design says that the round is built and approved by ear.
