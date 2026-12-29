# Phase 1: Core studio — design

Date: 2026-12-28 · Status: approved 2026-12-28

Source: the [HowlsAI product requirements](../../HowlsAI_product_requirements.md) (PRD), on top of the
[Phase 0 design](2026-12-28-phase-0-foundations-design.md).

## Intent

Phase 0 gets a vocal in and out intact. Phase 1 makes it sound good. Someone records or uploads a
vocal, taps a card such as "Trap Snap", hears it at once over the beat, and downloads a file they
would post. Producers can open the same card and change everything inside it. This is the version the
public will see first.

## Goals

- One tap on a preset card gives a good result, whatever the microphone level and without typing.
- Tune snaps a sung take to a key, softly or hard, with no octave jumps.
- Every effect can be adjusted and switched off in the Adjust panel, and the sound effects reordered.
- The original is one press away for comparison.
- Export as WAV, MP3 or, where the browser can make it, M4A.
- From landing page to exported file in under a minute.

## Non-goals

- Detecting the key or tempo (Phase 2). Phase 1 has a key menu.
- Counting exports or any other analytics, deployment, and real-phone tests: postponed by the founder.
- Choir, vocoder, whisper, glitch, natural tuning that protects vibrato, pitch display, breath removal,
  tone match (Phase 2).
- Saving your own presets by name, or sharing them (Phase 3). Changes are kept with the project.
- Hearing effects while singing (Phase 5).

## Anti-goals

- An effect that eats notes, adds clicks, or turns quiet takes into silence.
- Export sounding different from what was heard.
- Louder passing for better: comparing must be fair.
- Anything downloaded on a first visit beyond the app itself.
- The word "Auto-Tune" anywhere.

## Decided by the founder

| Topic            | Decision                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Key for Tune     | No auto-detect in Phase 1. The proposed key menu, starting on "nearest note", stands in for it                               |
| Counting exports | Left out until the app is deployed                                                                                           |
| Pitch shifter    | "The better option": our own pitch-synchronous shifter, as the [spike](../../spikes/2026-12-28-pitch-shifting.md) recommends |
| Test vocals      | The builder finds openly licensed dry vocals                                                                                 |
| Phone tests      | Later                                                                                                                        |

## Changes to the PRD that need the founder's yes

1. **Our own noise cleanup instead of RNNoise.** In a [test](../../spikes/2026-12-28-noise-cleanup.md),
   RNNoise cut pieces out of 8 of 36 real recordings of scales and held notes when there was hiss behind
   them, all by women. Song excerpts came through whole. Ours lost nothing anywhere. It cleans less,
   though: gaps get about 13 dB quieter, where RNNoise makes them silent.
2. **M4A only where the browser can encode it; MP3 everywhere.** Shipping our own AAC encoder may need
   a patent licence, because the AAC pool asks for one from anyone who distributes an encoder. The
   browser's own encoder avoids that. MP3 covers every browser.
3. **Loudness is set going in, not measured coming out.** The PRD asks for a limiter "with loudness
   normalise". Doing that at the end means rendering twice, and the export would differ from the
   preview. Instead the take and the beat are each brought to a standard loudness first, and a limiter
   guards the end. A mix then aims for −14 LUFS, the level streaming services play at, and should land
   within about 2 of it. It is not exact.
4. **Voice effects stay at the front of the chain.** The PRD lets producers change the whole order.
   Noise cleanup, gate and everything that changes pitch rely on knowing the untouched voice, so they
   always run first, in a fixed order. EQ, compressor, reverb and the rest move freely after them.

## Approaches considered

**How effects learn about the voice** (its pitch, loudness and background noise)

1. **Study the take once, as it comes in, and keep the result (chosen).** The choice of pitch is made
   with the whole take in view, which is what prevents octave jumps. Playback stays cheap on phones,
   because all voice effects share one analysis. Cost: sometimes a short wait after a take, one more
   stored file, and voice effects that must stay at the front of the chain.
2. **Work it out during playback.** No wait, but each pitch effect repeats the work every time, and
   decides with only a moment of look-ahead. Phase 5 needs this for live singing, and it can fill in
   the same data then.
3. **A ready-made WebAssembly library for all pitch work.** Less code to write, but the spike showed
   that it snaps too slowly for Hard Tune, and it does not find the pitch.

**In what order to build the four tracks**

1. **Tune first (chosen).** It is the riskiest part and the reason people will come. Real singing may
   change the design, so that should happen early.
2. **Mix chain first**, as the PRD lists it. Safer, but the risk stays open for longest.
3. **All four at once with several agents.** Fastest on paper. The tracks share the analysis and the
   interface change below, so those would have to be finished first anyway.

## What the user sees

```
 HowlsAI   ‹ Projects            Untitled take ✎               Saved
 ┌──────────────────────────────────────────────────────────────────┐
 │ VOCAL  ▁▃▅▇▅▃▁▂▅▇▅▃▁▁▃▅▇▅▃▁                                       │
 │ BEAT   ▅▅▇▅▅▇▅▅▇▅▅▇▅▅▅▇▅▅▇▅▅▇▅▅▇▅                                 │
 └──────────────────────────────────────────────────────────────────┘
      ⏮   ▶   0:42 / 3:10      [ Hold to hear the original ]    ▮▮▮▮▯▯

  Clean vocal   Tuned   Fun voices                    Key  [ A ▾ ][ Minor ▾ ]
 ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
 │ Original │ │Afro Glide│ │Trap Snap │ │Worship   │ │ R&B Silk │  ›
 │          │ │ soft     │ │ hard     │ │ Harmony  │ │ soft     │
 └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────┘
                              ● on                      [ Adjust ]

  Beat level ▬▬●▬▬    Duck beat ▬●▬▬▬    Nudge vocal ▬▬●▬▬
  [ ● Record ] [ Upload vocal ] [ Change beat ]          [ Export ]
```

- **Cards.** Tapping one applies it at once, while playing too, without losing the place. "Original"
  is always first: no effects, played at the same loudness as the other cards. Every card shows the
  howl from the landing page, shaped by what its effects do, so it changes when they do.
- **After a new take** the studio may show "Getting to know your voice" for a moment. Most of that work
  happens while the user is still singing. Playback works meanwhile; cards respond as soon as it is
  done. If it fails, the original still plays and exports, and the message offers to try again.
- **Key** appears only when the chosen preset uses it. It offers the twelve notes with major or minor,
  and starts on "Nearest note", which needs no knowledge of keys. The key belongs to the project, so
  it stays when the preset changes. Harmony without a key sings a fifth for every interval above and
  an octave for every one below, which fit most songs; once a key is picked it sings thirds and other
  notes of that key, and the card says so.
- **Hold to hear the original** switches the effects off for as long as it is held, at a matching
  loudness, so that louder does not win by itself. With a keyboard it switches on and off.
- **Adjust** opens a panel beside the studio, or over the lower part of it on phones. Every effect in
  the preset is there, in order, with a switch and all of its controls. The voice effects (cleanup,
  gate, pitch) are always at the top, switched off where the preset does not use them. The sound
  effects below them can be added from a list, removed, and moved with "Earlier" and "Later", which
  work the same with a finger, a mouse and a keyboard. Each can be there once. The card then says
  "Changed", and "Reset" brings the preset back. Changes are kept for each card, so trying another one
  loses nothing.
- **Beat.** A new beat starts at a level that sits under the vocal. "Duck beat" dips the beat while the
  vocal sounds; it starts at a light 3 dB.
- **Export** asks what to include, as now, and the format: MP3 (320 kbit/s), WAV (24-bit), or M4A
  (256 kbit/s) where the browser can make it. A song starts on MP3, with or without a beat, because
  that is what people send to each other. "Vocal only" starts on WAV, because it goes into other music software and MP3 adds a
  short silence that would put it off the beat. The last choice for each is remembered. The MP3 encoder
  (about 125 KB) loads the first time.
- **Meter.** One glowing output meter beside the transport.

The dark room and the pink voice colour from Phase 0 stay. The landing page gets a finished look and
plays nothing by itself. Visitors can tap six sounds there and see what each does to the howl.

## Presets

Twenty-one at launch, besides Original. The founder heard them all and kept eighteen as they were. Trap
Upfront, Pop Polish and Lo-fi Tape were changed after that, and approved in a second round. Big Voice was the other candidate for Deep
Voice, and the founder wanted both.

| Pack        | Presets                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean vocal | Natural · Afro Clean · Log Drum Ready (Amapiano) · Trap Upfront · Worship Hall · Pop Polish                                                          |
| Tuned       | Afro Glide (soft) · Afro Snap (hard) · Piano Drift (Amapiano, soft) · Trap Snap (hard) · Melodic Rap · Worship Harmony · R&B Silk (soft) · Pop Gloss |
| Fun voices  | Robot · Telephone · Lo-fi Tape · Deep Voice · Big Voice · Helium · Octave Twins                                                                                  |

Noise cleanup is part of every Clean vocal preset at a gentle setting, and does nothing on a take with
no noise, or with its pauses cut out: what is left between the words is there on purpose. The builder
makes a first version of each preset against measured targets and on test vocals, then sends the founder
samples to judge. No preset ships before the founder has heard it.

Under its name a card says what the sound does, in at most 19 characters, which fit on one line. The two
stand-ins from the earlier steps, Soft Tune and Hard Tune, are gone; a project that used one opens with
Original. Afro Snap and Trap Snap are both hard tunes at the same speed, so they are told apart by the
rest: Trap Snap is close and dense, Afro Snap warmer and wider, with a clear echo.

A song ends when its last echo has faded. In a chain, what comes late adds up, but of all that fades only
the slowest counts, because a fade goes on through whatever comes after it. The large halls end after 5
seconds that way, instead of 8 to 10 that were mostly silence.

## How it is built

### Knowing the voice

The engine worker studies a vocal once and saves a small file beside it: loudness, background noise,
and for every 5 ms whether there is a sung note, its pitch, and where each voice pulse lies. For a
recording, most of this happens while it is being captured; only the final choice of pitch needs the
whole take. For an upload it happens during import. The file can always be made again from the audio,
so it is never precious, and it is deleted with its audio. Projects from Phase 0 get theirs when they
are opened.

Beats are measured for loudness only. Studying a finished 10-minute vocal should take no more than
20 seconds on the build machine; a rough version of the pitch part took 7. The wait shows progress.

### Change to the effect interface

Four additions; the rest stays as in Phase 0:

```ts
interface ModuleDefinition {
  // ...as before
  /** "voice" effects run first, in a fixed order. "sound" effects run after them, in any order. */
  readonly stage: "voice" | "sound";
  /** Whether a mono voice comes out in stereo. It can depend on the settings. */
  readonly output: (values: ParamValues) => "same" | "stereo";
}

interface ProcessContext {
  // ...as before
  /** What is known about the take. Positions are frames in the take. Only for "voice" effects. */
  readonly voice: VoiceAnalysis;
}

interface ModuleProcessor {
  // ...as before
  /** Forgets all earlier audio. The next input frame is `frame` of the take. */
  reset(frame: number): void;
}
```

The analysis describes the untouched take, so it is only true before anything has changed the pitch.
That is why the voice effects have a fixed place: **noise cleanup, then gate, then pitch**. The first
two change how loud things are but not where the voice pulses lie. The chain subtracts the delay of
earlier effects, so positions always match an effect's own input. The gate compares a take only with
itself, so the level that was applied makes no difference to it. A preset with voice effects out of
place is rejected.

All pitch work is one effect, **Pitch**, which reads the voice once and sings it back as a lead and up
to two harmony voices. Tune, Voice shift, Harmony and Robot are its sections. Harmony notes are
counted from the tuned note, never from the raw one. Phase 5 can supply the same analysis live.

### Signal path

```
 vocal ─► level ─► voice effects ─► sound effects ─┬─────────► mix ─► limiter ─► speakers or file
                                                   └► duck ─┐   ▲
 beat ──► level ─► beat level ──────────────────────────────┴───┘
```

- **Loudness** is measured the standard way (ITU-R BS.1770), as heard from two speakers, so a mono take
  counts on both sides.
- **Level** brings the take to −16 LUFS with at most 24 dB of boost, so a preset's compressor and gate
  behave the same for a whisper into a phone and a shout into a studio microphone. It brings the beat
  to −18, just under the voice. Together that makes −14. A vocal alone lands near −16.
- **Presets are voiced to come out as loud as they went in**: songs within 1.5 LU of the untouched take,
  and singing exercises within 2, as those swing from very quiet to very loud and evening that out is
  the compressor's job. Each one carries a trim for that. For "hold to hear the original" the engine keeps a running measure of the
  voice before and after the effects and evens out what is left, also after changes in the panel.
- **Ducking** listens to the recording, not to the finished voice. The beat goes down just before a word,
  and echoes and reverb do not hold it down. What counts as a voice depends on how quiet the take gets
  between the words, so a soft verse before a loud chorus gets room as well, and a beat that the
  microphone picked up from the headphones does not.
- **Changing the sound while it plays** never interrupts the song. What is playing goes on until the new
  sound is ready, and then one fades into the other within 10 ms.
- **Limiter** keeps the mix below −1 dB true peak with 5 ms of look-ahead. It replaces the "lower the
  beat" warning from Phase 0, because the mix can no longer distort.
- **The one exception:** exporting the Original by itself, with no beat in it, gives back the recording
  sample for sample, with no level or limiter. Phase 0's promise stands, and the export differs from
  the preview only in volume. This holds for WAV. MP3 and M4A cannot be exact anyway, so there the
  Original comes at the standard loudness, like every other card.

### Effects

**Voice effects**, always in this order:

| Effect             | Main controls                                          | Notes                                                    |
| ------------------ | ------------------------------------------------------ | -------------------------------------------------------- |
| Noise cleanup      | Amount, up to 18 dB                                    | See the spike. Gentler while a note is sung              |
| Gate               | Sensitivity, depth                                     | Set relative to the take's own noise; never fully silent |
| Pitch: Tune        | Speed, amount; the key comes from the project          | Speed 0 is Hard Tune                                     |
| Pitch: Voice shift | Pitch and formant, each ±12 semitones                  | Deep Voice and Helium: a whole octave, to stay in key    |
| Pitch: Harmony     | Two voices: interval in the key or octave, level, side | Also gives the octaver                                   |
| Pitch: Robot       | Note, buzz                                             | Holds one note                                           |

**Sound effects**, in any order:

| Effect     | Main controls                              | Notes                                                   |
| ---------- | ------------------------------------------ | ------------------------------------------------------- |
| EQ         | Low cut, low shelf, two bells, high shelf  |                                                         |
| Compressor | Threshold, ratio, attack, release, amount  | Make-up gain is automatic                               |
| De-esser   | Amount, frequency                          | Turns down only the harsh band                          |
| Saturation | Drive, tone, mix                           | Processed at a higher rate to avoid harsh aliasing      |
| Doubler    | Width, drift, level                        | Two loose copies left and right                         |
| Lo-fi      | Sample rate, wobble, noise                 | Telephone has no effect of its own, only sound effects  |
| Delay      | Time, feedback, brightness, mix, ping-pong | In milliseconds until Phase 2 knows the tempo           |
| Reverb     | Size, length, pre-delay, brightness, mix   | Calculated, so no files to download                     |
| Limiter    | Ceiling                                    | Same code as the one at the end of the mix              |

Breaths and consonants have no pitch, and each section treats them differently. Tune and Robot leave
them alone. Voice shift moves their tone with the formant, so Helium does not keep an adult's "s".
Harmony voices carry them quietly and slightly late, so that three copies of one "t" do not add up to
a click.

The spike tried our shifter only up to 4 semitones. Step 1 therefore begins by testing it on real
singing, up to an octave each way. If it loses to Signalsmith Stretch (MIT licence) on large shifts,
Voice shift and Harmony use Signalsmith, and Tune keeps ours.

### Finding the pitch

For each moment the tracker lists several likely pitches between 60 and 1,100 Hz, then picks the most
plausible path through the whole take. A sudden octave jump is unlikely, so it loses to a steady path.
Tune then chooses the notes the same way, for a whole phrase at once: close to what was sung, with a
price for every change of note. A nearest-note rule flips back and forth when a singer's vibrato is
wide; this does not.

### What a project stores

New fields: `key` (a note and major or minor, or none), `duckDb`, and `edits`, the changed effects of
each card the user has adjusted. Older projects open with defaults.

## Test vocals

Real singing is needed to judge Tune, the shifter and the cleanup. The builder uses
[VocalSet](https://doi.org/10.5281/zenodo.1442513), recordings of professional singers under a CC BY 4.0
licence: 71 clips from three women and three men so far. Clips stay out of the repository; tests in the repository
use the synthetic voice, whose pitch is known exactly. Clips from the founder stay welcome, because
VocalSet has no Afrobeats, rap or gospel.

## Build order

Each step ends in something that works, with its own plan. The founder hears samples after steps 1, 2
and 5.

1. **Tune.** Shifter test on real singing, voice analysis, the interface change, the Pitch effect with
   Tune, and the key menu.
2. **Mix chain.** Level, limiter, ducking, gate, EQ, compressor, de-esser, saturation, delay, reverb.
3. **Voices and cleanup.** Voice shift, harmony, doubler, robot, lo-fi, noise cleanup.
4. **Studio.** Cards, compare, Adjust panel, meter, MP3 and M4A, landing page.
5. **Presets.** All of them, tuned on real vocals and by the founder's ear.

Steps 1 to 3 use a plain list of presets in the studio until step 4 replaces it.

## Testing

- **Every effect** passes the shared effect rules in mono and stereo, and has a golden file.
- **Measured, not only compared:** EQ curves within 0.5 dB, compressor and limiter against their
  textbook curves, limiter true peak never above its ceiling, loudness against the published test
  signals within 0.1 LU.
- **Pitch tracker:** no octave errors on the synthetic singer from 80 to 1,000 Hz with slides, vibrato,
  breath and hiss, and on the VocalSet scales, whose notes are known.
- **Tune:** a sung scale that is up to 40 cents off lands within 5 cents of the key. Tuning at speed 0
  arrives within 10 ms.
- **Cleanup and gate:** no held note loses more than 0.5 dB, in rooms at least 30 dB below the voice. In
  louder ones, cleanup at full strength can take up to about 2 dB off a note. Presets use half the
  strength, where it is up to about 1.7.
- **Loudness:** every preset within 1.5 LU of the untouched take on songs and within 2 on exercises. Mixes
  of songs land between −16 and −12 LUFS; exercises that are mostly pause or whisper may fall to −18.
- **Speed:** the fullest preset renders at 20 times real time or better on one core of the build machine.
  A mid-range phone may be five to ten times slower (an estimate), which would still pass the PRD's
  "faster than real time". In a first measurement each extra voice ran at 400 times or better once the
  pitch is known, and noise cleanup, the costliest part so far, at 35. If a step misses the target, its
  slowest effect moves to WebAssembly before the next step starts. The real phone test stays open.
- **Browser tests:** tap a card, change the key, compare, adjust and reset, reload, export each format,
  and the whole way from the landing page to a file in under a minute. The test browser cannot encode
  M4A, so that one export is checked by hand in Chrome or Safari.

## Done when

- All five steps are built, all tests pass on GitHub, and the founder has approved the presets by ear.
- **Done:** the founder approved all twenty-one sounds by ear on 29 December 2026.
- **Open until deployed:** the device matrix, speed on a real phone, and counting exports.

## Left to the builder

Filter and reverb designs, how several pitch candidates are scored, file format of the analysis, number
formats and ranges of controls, layout of the panel, and copy within the rules above.

## Calls made while writing this up

Not discussed with the founder, open to change: MP3 as the preselected format for mixes; 3 dB of ducking by
default; "nearest note" as the first key; major and minor only; the key belonging to the project; the presets and their names; two harmony voices, singing an octave and a fifth when there is no key; no
presets saved by name yet; the loudness targets of −16, −18 and −14 LUFS; changes kept for each card;
"Vocal only" starting on WAV; no separate vibrato control until natural tuning in Phase 2.
