# Spike: is RNNoise safe for singing?

Date: 2026-12-28 · Status: recommendation ready, waiting for the founder's approval

## Question

The PRD names RNNoise for Phase 1's noise cleanup. It was trained on speech. What does it do to held
sung notes?

## Answer

**Do not use RNNoise. Write our own cleanup.** On a clean take RNNoise leaves notes alone. With hiss
20 dB below the voice, it took three of nine held notes for noise and removed them completely. With
fainter hiss, 30 dB below, it still removed one.

Our own cleanup learns the noise from the quietest moments of the take and may only turn it down by a
set amount, so it cannot erase a note. The price is that it cleans less: the gaps between phrases get
about 13 dB quieter, where RNNoise makes them silent. It needs no download and no WebAssembly.

## Numbers

Nine held notes with vibrato, 4 seconds each, in a low (A2 to G3), middle (A3 to G4) and high (A4 to
G5) register, with white noise added and a short rest after each note. Both cleanups got the same
audio.

|                                     | RNNoise 0.2 (Jitsi's build) | Ours, limited to 18 dB of cut |
| ----------------------------------- | --------------------------- | ----------------------------- |
| Clean take: most any note lost      | 0.2 dB                      | 0.0 dB                        |
| Hiss at −30 dB: notes removed       | 1 of 9 (high)               | 0 of 9                        |
| Hiss at −20 dB: notes removed       | 3 of 9 (1 low, 2 high)      | 0 of 9                        |
| Most any other note lost, with hiss | 0.7 dB                      | 0.1 dB                        |
| How much quieter the rests became   | 42 to 69 dB                 | 12 to 13 dB                   |

A removed note dropped by 85 dB or more. Without rests between the notes RNNoise did worse, removing
four of nine at −20 dB, and ours stayed within 0.2 dB.

Ours ran at about 35 times real time on one core of the build machine, RNNoise at about 20.

## What this does not show

- **The voice was synthetic and the noise was plain hiss.** Generators, fans, traffic and rooms with
  echo are harder. The cleanup must be tried on real noisy takes in Phase 1.
- Neither removes echo or a second voice. Phase 2's "HD" cleanup is meant for those.
