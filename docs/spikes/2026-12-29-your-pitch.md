# Spike: keeping vibrato, and hearing which notes were off

Date: 2026-12-29 · Status: approved 2026-12-29, built

## Question

Can tuning put a note in place and leave its vibrato alone? And can the studio tell a singer which notes
were off, on the device, without telling them off for nothing?

## Answer

**Yes to both.** Kept vibrato is as wide as it was sung, and the note under it is in tune. With a beat,
nearly 9 of 10 notes that are 40 cents off are found. Without one it is 7 of 10, because the singer's own
pitch is all there is to compare with.

**When in doubt, a note is not marked.** Of what trained singers sang plainly, 7% is marked, and 13% when
it has strong vibrato or is a loud scale. Some of those really are off. Nobody has checked them by ear.

**Rap, whispers and phones were not tested.** No openly licensed rap was at hand.

## What the code does with real singing

71 clips of professional singers, without a beat, in 16-bit WAV.

| Question                                                             | Result                                               |
| -------------------------------------------------------------------- | ---------------------------------------------------- |
| Notes marked as off, plain singing                                   | 46 of 649 (7%)                                       |
| Notes marked as off, strong vibrato and loud scales                  | 86 of 674 (13%)                                      |
| Real notes moved by 40 cents, with key and pitch known, as from beat | 88% found                                            |
| The same, compared with the singer's own pitch                       | 69% found                                            |
| Songs and scales without any held notes                              | None                                                 |
| The time to render each sound, with vibrato kept and without         | The same. 21 times real time or better, on a desktop |

Measured before it was built, with a first version:

| Question                                                                 | Result                                              |
| ------------------------------------------------------------------------ | --------------------------------------------------- |
| 138 long notes of real vibrato, tuned at once                            | Sung 60 cents, kept 57. The middle is 2.6 cents off |
| The same at a speed of 60 and 140 ms, without keeping anything           | 51 and 57 cents are left                            |
| Speech-like gliding, made up                                             | At most 17% counts as held, 40% when drawn out      |
| Six minutes of singing, notes and misses, one core of a desktop computer | About 0.1 s                                         |

Slow tuning leaves most vibrato alone anyway. "Keep vibrato" matters for the fast sounds.

## How it works

- **Vibrato:** the voice is split into a slow movement and what swings around it. Tuning works on the slow
  part, and as much of the swing as asked for is put back.
- **Notes:** the nearest notes of the key, or a semitone outside it if the voice clearly holds that. Such a
  note counts as meant.
- **Misses:** only the parts of a note that are held count, never a glide. A note is off as a whole, or
  only at its start or end, which are at most 0.4 seconds long.
- **Own pitch:** without a beat, the notes follow where the singer drifts, slowly. Sinking by a semitone
  in a minute marks nothing.

## Tried and dropped

| Idea                                                                | Why not                                             |
| ------------------------------------------------------------------- | --------------------------------------------------- |
| Averaging twice over a quarter of a second                          | Took 6 cents off a vibrato of 50                    |
| Counting a voice as held up to 0.4 semitones per 100 ms             | Marked slow slides into a note as off               |
| Without a key, comparing with the nearest semitone at concert pitch | Finds only half, as the next one is as near         |
| A score or a grade                                                  | It judges, and helps nobody to sing the line better |

## The singing, and how to run this again

The clips are not in this repository, and nothing of them is in the app. They are from
[VocalSet](https://doi.org/10.5281/zenodo.1442513) by Julia Wilkins, Prem Seetharaman, Alison Wahl and
Bryan Pardo, CC BY 4.0.

Put 16-bit WAV files into one folder and run
`VOCALS_DIR=/path/to/folder pnpm --filter @howlsai/engine test real-singers`.
