# Phase 0: Foundations — design

Date: 2026-12-28 · Status: approved 2026-12-28

Source: the [HowlsAI product requirements](../../HowlsAI_product_requirements.md) (PRD). This document covers Phase 0 only. Phase 1 gets its
own design once Phase 0 works and its open questions are answered (listed at the end).

## Intent

HowlsAI is a browser vocal studio: open a link, record or upload a vocal, get a good-sounding file
out, with nothing leaving the device. Phase 0 builds what every later phase stands on: the audio
engine, recording, playback, saving and WAV export. It has no effects yet. Its job is to prove that
sound goes in and comes out intact, on ordinary phones, for takes up to 10 minutes.

## Goals

- Record from the microphone, or upload WAV, MP3 or M4A, up to 10 minutes.
- Add a beat and hear it in headphones while recording. The take lines up with the beat afterwards.
- Play back with a waveform; seek, pause, resume.
- Export a WAV that matches the input.
- Close the tab, come back, and find the project as it was.
- An effect interface that Phase 1 can build four tracks against in parallel.
- An engine core that the native apps can reuse unchanged.

## Non-goals

- Any effect, preset card, Advanced drawer, auto-ducking, or MP3/AAC export (Phase 1).
- Hearing your own processed voice while singing (Phase 5).
- Punch-in, multiple takes, trimming or editing.
- Accounts, analytics, deployment, or a finished landing page.

## Anti-goals

- Audio, or anything about the user, sent over the network.
- Preview and export sounding different.
- A long take crashing a mid-range phone.
- Losing a take because the tab closed.

## Decided by the founder

| Topic | Decision |
| --- | --- |
| Processing and export | Our own block-based TypeScript engine, streaming to disk. This replaces `OfflineAudioContext` and the browser's built-in effect nodes named in the PRD |
| Recording with a beat | The beat plays while recording, with automatic alignment and a nudge slider |
| Deployment | Not yet. Phase 0 is tested in desktop Chromium; the real-phone checks stay open |
| Repository | Public for now, private once the basic phases are complete |
| Everything else | As in the PRD: Next.js, TypeScript DSP, pnpm and Turborepo, Tailwind, shadcn/ui, Zustand |

## Approaches considered

1. **Own block-based engine (chosen).** Effects are plain TypeScript that processes small blocks of
   samples. One renderer feeds both the speakers and the export file. Memory stays flat whatever the
   length, tests run without a browser, and the core moves to native as is. Cost: we write the EQ,
   compressor and reverb ourselves in Phase 1.
2. **Browser audio nodes with `OfflineAudioContext`** (the PRD's original choice). Quicker to start,
   but the browser holds the whole render in memory: about 575 MB for a 10-minute take plus a beat.
   Built-in effects also differ slightly between browsers and do not exist on native.
3. **Browser nodes with a 3 to 4 minute cap on phones.** Avoids the crash by giving up the 10-minute
   decision.

## What the user sees

```
 HowlsAI   ‹ Projects            Untitled take ✎              Saved
 ┌────────────────────────────────────────────────────────────────┐
 │ VOCAL  ▁▃▅▇▅▃▁▂▅▇▅▃▁▁▃▅▇▅▃▁                                     │
 │ BEAT   ▅▅▇▅▅▇▅▅▇▅▅▇▅▅▅▇▅▅▇▅▅▇▅▅▇▅     Level ▬▬▬●▬▬  Mute        │
 └────────────────────────────────────────────────────────────────┘
        ⏮   ▶   0:42 / 3:10            Nudge vocal ▬▬●▬▬ −12 ms
   [ ● Record ]  [ Upload vocal ]  [ Add beat ]      [ Export WAV ]
```

- **Projects** lists saved projects: name, date, length, open, delete (with a confirm).
- **Record** asks for the microphone, shows an input level meter, counts 3-2-1, then records from the
  start of the beat. With a beat loaded it first asks the user to put headphones on. Recording stops
  by itself at 10:00.
- **Recording again** replaces the take after a confirm. The old take is deleted only once the new
  one is safely saved. If the tab dies during a retake, the project reopens with both and asks which
  to keep.
- **Nudge** moves the vocal against the beat by up to 500 ms either way. New takes start from the last
  nudge used on that device, so someone on the same Bluetooth headphones sets it once.
- **Export** offers "Vocal + beat" or "Vocal only" when there is a beat, with progress and cancel. The
  mix runs to the end of the longer track, plus any effect tail. "Vocal only" starts where the beat
  starts, so it drops into other music software in time; with no beat it is the take as recorded. If
  the mix clips, the user is told to lower the beat.
- **When something fails**, the message says what happened and what to do: microphone blocked, no
  microphone, unsupported file, over 10 minutes, storage full, private browsing without storage, or
  an in-app browser (Instagram, TikTok) that blocks the microphone.

The look is dark with a neon accent, kept plain here. Phase 1 Track D designs it properly.

## How it is built

### Packages

| Package | Holds | May import |
| --- | --- | --- |
| `packages/engine` (`@howlsai/engine`) | `core`: effect interface, chain, renderer, mixer, WAV writer, resampler, waveform peaks. No browser APIs | Nothing |
| same package, `@howlsai/engine/web` | Worker, audio worklets, microphone capture, file decoding, on-disk audio | `core`, Mediabunny |
| `packages/presets` (`@howlsai/presets`) | Preset data, one "Clean" empty-chain preset for now | `engine` core |
| `apps/web` | Next.js app, UI, project list, state | All of the above |

Lint rules and compiler settings enforce the boundaries: `core` is compiled without browser types,
and nothing in `engine` may import React or Next.js.

### Audio path

```
 mic ─► capture worklet ─► engine worker ─► disk (vocal)
 file ─► decoder ────────► engine worker ─► disk (vocal or beat)

 disk ─► renderer: vocal ─► effect chain ─┐
                   beat  ─► level ────────┴─► mix ─► player worklet ─► speakers   (preview)
                                                └─► WAV writer ─► disk ─► download  (export)
```

- Everything runs at 48 kHz in 32-bit float. Anything else is resampled on the way in. Vocals are
  stored in mono, as the PRD asks; a stereo vocal is averaged to one channel. Beats stay in stereo.
- The renderer runs in a worker for both preview and export, so they share one code path. Preview
  renders a fraction of a second ahead of playback. A slider change is heard within about 200 ms, and
  a slow phone gets a cushion against dropouts.
- Audio moves between worker and worklet as messages, not shared memory. The cross-origin isolation
  headers the PRD asks for are on from the start, but nothing in Phase 0 stops working without them,
  because in-app browsers often do not support them.
- Recording writes to disk as it goes. If the tab dies mid-take, the project opens with what was
  captured.
- Files are decoded as a stream where the browser supports it (WebCodecs through Mediabunny), and in
  one go with `decodeAudioData` where it does not.
- The one-go route holds the whole decoded file in memory: about 70 MB for a 3-minute stereo beat and
  230 MB for 10 minutes. It covers iPhones below iOS 26. The file's length is checked before decoding
  and long files get a warning.
- The renderer writes to a replaceable output: speakers, a WAV file, or later a loudness meter. Phase
  1's loudness normalise measures a take this way, so it needs no change to the effect interface.
- WAV export is 24-bit, 48 kHz.

### Alignment

The beat player and the microphone capture run on one audio clock, so the gap between "beat started"
and "first recorded sample" is known exactly. From that the engine subtracts the output and input
delay the browser reports, or a typical value where it reports none. The result is stored with the
take, separate from the user's nudge.

The arithmetic is tested to within 1 ms. Real accuracy depends on what each device reports, and older
iPhones report little, so the nudge is part of the design rather than a fallback. A calibration step
is added only if phone tests show it is needed.

### Effect interface

```ts
interface ModuleDefinition {
  readonly type: string;                       // "eq", "compressor", ...
  readonly params: ParamSchema;                // number, choice or switch, with range and default
  readonly output: "same" | "stereo";          // whether it turns mono into stereo
  latencyFrames(values: ParamValues, sampleRate: number): number;
  tailFrames(values: ParamValues, sampleRate: number): number;   // reverb and delay ring-out
  create(context: ProcessContext): ModuleProcessor | Promise<ModuleProcessor>;
}

interface ModuleProcessor {
  setParams(values: ParamValues): void;
  process(input: AudioBlock, output: AudioBlock, frames: number): void;
  reset(): void;
}
```

- A preset is `{ version, id, name, modules: [{ type, bypass, params }] }`. Order in the list is order
  in the chain. Presets are checked against each effect's schema: unknown effects are rejected,
  out-of-range values are clamped, missing values take the default.
- The chain adds up reported delays and trims them, so effects never shift the vocal off the beat.
- Bypass and parameter changes are smoothed, so they do not click.
- Test-only effects (a gain, a pure delay, and an echo with a tail) prove the interface, since Phase 0
  ships none.

### Storage

Audio lives in the browser's private file system; project details (name, dates, lengths, alignment,
nudge, beat level, preset) live in IndexedDB. The app asks the browser to keep the data permanently
and checks free space before recording, importing or exporting.

### Supported browsers

Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+. Older browsers get a clear message.

## The two spikes

1. **Pitch shifting inside our engine.** Signalsmith Stretch's official build only exposes a finished
   browser audio node, so it needs an adapter to run in our worker. Its default 120 ms window may also
   soften the instant snap that Hard Tune needs. The spike runs it in our engine beside a small
   in-house pitch-synchronous shifter (the PRD already plans one for Phase 5) and compares snap speed,
   render speed and artefacts. It uses the founder's dry vocals if supplied, and synthesised sung
   notes otherwise. The builder recommends one with numbers and WAV samples; the founder confirms by
   ear before Phase 1. Spike code is thrown away.
2. **Microphone capture on real phones.** Needs an HTTPS link and real devices. The recorder and a
   short test checklist will be ready; the check stays open until the app is deployed.

## Testing

- **Unit tests (Vitest):** WAV round trip is sample-exact; resampler accuracy; chain ordering, bypass
  and delay trimming; preset checking; alignment arithmetic; the same render whatever the block size.
- **Golden files:** fixed inputs and expected outputs for the renderer, the pattern Phase 1 reuses.
- **Browser tests (Playwright, Chromium):** upload, play, export and compare with the input; record
  from a fake microphone; record over a beat and check the alignment; reload and reopen; recover an
  interrupted take; a 10-minute export with flat memory.
- **CI (GitHub Actions):** formatting, lint, types, unit tests, build and browser tests on every push.

## Done when

- A recorded or uploaded take plays through an empty chain and exports as a matching WAV: identical
  samples for a mono 48 kHz WAV of up to 24 bits, and within resampling or codec tolerance otherwise.
- All tests above pass in CI on desktop Chromium.
- The pitch-shifting spike has a recommendation with numbers and samples, ready for the founder to
  confirm.
- **Open until deployed:** the same check on Android Chrome and iOS Safari.

## Left to the builder

File layout inside packages, worker message format, buffer sizes, resampler design, component
structure, colours and copy within the rules above, and exact dependency versions (TypeScript stays
on 6.0 because the lint tools do not support 7 yet).

## Calls made while writing this up

Not discussed with the founder, open to change: vocals averaged to mono; "Vocal only" export aligned
to the beat; both takes kept after a crash mid-retake; the last nudge reused for new takes; recording
always starts from the beginning of the beat; the supported browser versions; adding a beat moved
forward from Phase 1, because recording to it depends on it.

## Open questions for Phase 1

1. Tune needs a key, and auto-detect only arrives in Phase 2. What does a first-time user get?
2. Which analytics counts exports? Vercel custom events are not available on the Hobby plan.
3. Can the founder listen to presets as they are tuned?
