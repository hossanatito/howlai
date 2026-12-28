# Spike: which pitch shifter for Tune?

Date: 2026-12-28 · Status: recommendation ready, waiting for the founder to confirm by ear

## Question

Hard Tune needs notes to snap at once. Signalsmith Stretch is well made and free to use (MIT), but it
works in 120 ms blocks and only ships as a finished browser audio node. Can it run in our engine, and
does it snap fast enough? Or should we write a small pitch-synchronous shifter, which copies whole
voice pulses and spaces them at the new pitch?

## Answer

**Write our own pitch-synchronous shifter for Tune.** It snaps more than ten times faster than Signalsmith
at its default setting and keeps the tone of the voice about as well. Signalsmith can snap faster too,
but only with shorter blocks, and those ruin the tone.

Keep Signalsmith in mind for later features that shift far or shift more than one voice, such as
harmonies. It is the cleaner of the two on held notes, and it does run in our engine.

## Numbers

|                                      | Snap     | Pitch error | Tone change          | Noise between harmonics | Speed         |
| ------------------------------------ | -------- | ----------- | -------------------- | ----------------------- | ------------- |
| Pitch-synchronous (ours)             | 2–3 ms   | 2.5 cents   | 3.0 dB (worst 5.0)   | −64 dB                  | 26× real time |
| Signalsmith, 120 ms blocks (default) | 26–43 ms | 1.2 cents   | 4.5 dB (worst 17.4)  | −76 dB                  | 49×           |
| Signalsmith, 60 ms blocks            | 1–12 ms  | 3.3 cents   | 12.9 dB (worst 27.8) | −65 dB                  | 50×           |
| Signalsmith, 30 ms blocks            | 4–7 ms   | 6.2 cents   | 16.7 dB (worst 25.5) | −50 dB                  | 50×           |
| No shifting (checks the test itself) | 59–61 ms | 0.0 cents   | 0.0 dB               | −124 dB                 |               |

- **Snap:** the singer slides up a whole tone in 80 ms and the target jumps halfway through. This is
  how long the result is more than 25 cents off. Measured on notes at 110, 220 and 330 Hz.
- **Pitch error, tone and noise:** averages over held notes at those three pitches, each moved by −4,
  −1, +1 and +4 semitones. Tone change is how far the harmonics end up from the voice's own resonances;
  under about 3 dB is hard to hear, and a large value sounds hollow or like another singer.
- **Speed:** a 20-second take on one core of the build machine. A mid-range phone may be five to ten
  times slower, which still leaves room, but the shifter should be measured on one early in Phase 1.

## What this does not show

- **The voice was synthetic.** Its pitch was known exactly, which makes the numbers fair, but real
  singing has breath, consonants and rough notes. Our shifter depends on finding each voice pulse, so
  those are where it can fail. Phase 1 should start by testing it on real dry vocals.
- **Both shifters were given the right pitch to aim for.** Finding the singer's pitch and choosing the
  note is separate work.
- Signalsmith ran in Node, outside a browser. Its WebAssembly module needed only a small stand-in for
  the audio node it normally lives in.

## Listening samples

The founder has five WAV files of one off-key phrase: untouched, and tuned hard to A minor by each of
the four settings above. Listen for how suddenly notes change and whether it still sounds like one
person. The spike's code is not in the repository.
