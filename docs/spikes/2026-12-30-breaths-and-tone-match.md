# Spike: quieter breaths, and the tone of another voice

Date: 2026-12-30 · Status: built

## Question

Can the studio turn breaths down without touching a word? And can it give a voice the tone of another
recording, on the device, without ruining either?

## Answer

**Breaths: yes, when they are clear.** 132 of 155 marked breaths of trained singers are found, and no note
and no consonant loses more than 1 dB. When in doubt, a sound is left alone.

**Tone match: yes, for a recording with one voice in it.** Its tone comes back within 2 dB. Whole songs are
noticed, and the studio asks first.

**One thing cannot be told from sound alone:** a single whispered word with a rest on both sides looks like
a breath. Up to 1 in 4 is touched. "Breaths" is off in every sound for now, so nobody meets this by surprise.

**Two more limits, found with made-up sounds:** a soft, airy end of a word that lasts 0.2 seconds or more
can count as a breath, and so can part of the tail in a vocal that already has a long reverb. Among 76 breaths
found in real songs, 3 begin right after a note and are not marked as breaths. They still have to be listened to.

**Rap and phone recordings were not tested.** No openly licensed rap was at hand.

## What the code does with real singing

133 clips of 20 trained singers, in which 155 breaths and 163 consonants were marked by eye in spectrograms.

| Question                                                    | Result                                           |
| ----------------------------------------------------------- | ------------------------------------------------ |
| Breaths found                                               | 132 of 155, and 27 more that look like some      |
| Most any note or marked consonant loses, at 12 and at 24 dB | Less than 1 dB                                   |
| Lone voices that are taken for a whole song                 | At most 2 in 100                                 |
| Whole songs, and voices over a beat, that are noticed       | More than 9 in 10                                |
| A loop of a single instrument, or drums alone               | Only 6 to 8 in 10 are noticed                    |
| A voice made dull or thin, matched with itself, 35 songs    | Within 2 dB again. Single bands up to 3.3 dB off |
| Time to find the breaths in 42 minutes of singing           | 0.9 s, on a desktop                              |
| The slowest sound with a match (Worship Harmony), one core  | 22 times real time. It has to be 20              |

Measured before it was built, with a first version:

| Question                                                         | Result                                             |
| ---------------------------------------------------------------- | -------------------------------------------------- |
| How loud breaths are, below the loud notes                       | 26 to 60 dB, half of them more than 40             |
| What marked breaths lose at 12 dB                                | 9.3 dB in the middle                               |
| Whispered phrases made from speech                               | 0.2% of their time is touched                      |
| Hiss at −38 dB; a reverberant room                               | 23 and 38 of 75 breaths are still found            |
| The same singer in another song: how far the two tones are apart | 2.6 dB on average, against 3.6 between two singers |
| Eight known tones, what smoothing takes off them                 | 1 dB at most, and 2.3 for a narrow bump            |
| Two singers at once                                              | 15 of 24 count as a whole song                     |

## How it works

- **Breaths:** a stretch between two notes that is louder than the room and much quieter than the singing,
  with most of its sound in the middle, and that keeps its tone. An "s" is brighter, a hum darker, and a
  whisper keeps moving. There is one between two notes at most.
- **Tone:** the average of 21 bands, only while a note is sung, so that pauses and words count for little.
  A long recording is measured in eight places.
- **Curve:** the difference between two tones, smoothed, at most 9 dB up or down, drawn with 14 filters
  after all effects. It leaves the voice as loud as it was.
- **Whole songs:** in a song, something goes on between the notes. A voice leaves gaps.
- **What is kept:** only the numbers of the tone and the name of the file. The recording is deleted.

## Tried and dropped

| Idea                                                     | Why not                                                     |
| -------------------------------------------------------- | ----------------------------------------------------------- |
| A sound counts as a breath by level and brightness alone | Touched up to 41% of a whisper                              |
| "Less than half is sung" as a sign of a whole song       | Blamed every voice with long pauses in a noisy room         |
| A curve that follows every band                          | Copies the words and notes of that recording, not its voice |
| One sample at a time through all 14 filters              | More than twice as slow, too slow for the fullest sound     |

## The recordings, and how to run this again

The clips are not in this repository, and nothing of them is in the app.

- Singing: [VocalSet](https://doi.org/10.5281/zenodo.1442513) by Julia Wilkins, Prem Seetharaman, Alison
  Wahl and Bryan Pardo, CC BY 4.0. Where its breaths are is in `packages/engine/src/testing/marked-breaths.ts`.
- [GiantSteps+ EDM Key Dataset](https://doi.org/10.5281/zenodo.4153506) by Ángel Faraldo, CC BY-SA 4.0.
- [Freesound Loop Dataset](https://doi.org/10.5281/zenodo.3967852) by Antonio Ramires, Frederic Font, Dmitry
  Bogdanov, Jordan B. L. Smith, Yi-Hsuan Yang, Joann Ching, Bo-Yu Chen, Yueh-Kao Wu, Hsu Wei-Han and Xavier
  Serra, CC BY 4.0. Each loop also has its own Creative Commons licence.

Put 16-bit WAV files into one folder each and run
`VOCALS_DIR=/path/to/singing BEATS_DIR=/path/to/beats pnpm --filter @howlsai/engine test real-breaths real-songs`
and `VOCALS_DIR=/path/to/singing pnpm --filter @howlsai/presets test real-singing`.
