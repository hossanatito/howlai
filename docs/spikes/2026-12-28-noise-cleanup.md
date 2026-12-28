# Spike: is RNNoise safe for singing?

Date: 2026-12-28 · Status: recommendation ready, waiting for the founder's approval

## Question

The PRD names RNNoise for Phase 1's noise cleanup. It was trained on speech. What does it do to held
sung notes?

## Answer

**Do not use RNNoise. Write our own cleanup.** With hiss 20 dB below the voice, RNNoise cut pieces out
of 8 of 36 real recordings of scales and held notes, all of them by women. It left all 35 song excerpts
intact, so everyday singing with words is mostly safe. Long open notes are not, and those are often the
moments a singer cares about most.

Our own cleanup learns the noise from the quietest moments of the take and may only turn it down by a
set amount, so it cannot erase a note. The price is that it cleans less: the gaps between phrases get
about 13 dB quieter, where RNNoise makes them silent. It needs no download and no WebAssembly.

## On real singing

71 clips from six professional singers, three women and three men: scales, held notes and song excerpts,
up to 12 seconds of each, with white noise added. "Sung" means within 20 dB of the clip's loud parts,
11 minutes in all. "Gone" means more than 20 dB quieter than before.

|                                                        | RNNoise 0.2              | Ours, limited to 18 dB of cut |
| ------------------------------------------------------ | ------------------------ | ----------------------------- |
| No noise added: sung parts gone                        | 0.3%                     | 0%                            |
| Hiss at −30 dB: sung parts gone                        | 1.9%                     | 0%                            |
| Hiss at −20 dB: sung parts gone                        | 3.8%                     | 0%                            |
| Scales and held notes missing 0.2 s or more, at −20 dB | 8 of 36 (women 8, men 0) | 0 of 36                       |
| Song excerpts missing 0.2 s or more, at −20 dB         | 0 of 35                  | 0 of 35                       |
| Gaps at −20 dB: level before and after                 | −40 to −105 dB           | −40 to −53 dB                 |

The recordings are from [VocalSet 1.2](https://doi.org/10.5281/zenodo.1442513) by Wilkins, Seetharaman,
Wahl and Pardo, under CC BY 4.0. They are not in this repository.

## On a synthetic voice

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

- **The noise was plain hiss.** Generators, fans, traffic and rooms with echo are harder. The cleanup
  must be tried on real noisy takes in Phase 1.
- The singers are classically trained and recorded in a studio. None of them raps or whispers.
- Neither removes echo or a second voice. Phase 2's "HD" cleanup is meant for those.
