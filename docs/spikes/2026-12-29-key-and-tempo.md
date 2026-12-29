# Spike: hearing the key and the tempo of a beat

Date: 2026-12-29 · Status: approved 2026-12-29, built

## Question

Can the studio hear the key, the tempo and the pitch of a beat by itself, on the device, well enough
that a singer can rely on it?

## Answer

**Yes for the tempo. For the key, only when it is allowed to say "not sure".** On whole songs it had
never met, it was sure of the key for 56 of 100. Of those, the notes were right for 89 of 100. For the
other 44 the app asks. A wrong key set with confidence does more harm than an open question, so the
limit for "sure" is strict on purpose.

**Nobody could test Afrobeats or Amapiano.** No openly licensed music in these styles with a known key
was found. On patterns we made ourselves, Amapiano works in all keys. Afrobeats that is mostly bass and
drums is often "not sure", and beats in major come close to being heard as minor on the same root. This
is the first thing to try with real beats.

## What the code does with real music

Run with the code in `packages/engine/src/core/beat`, on music it had not learned from.

| Music                             | Sure of the key | Notes right when sure | Name right when sure | Sure of the tempo | Tempo right when sure |
| --------------------------------- | --------------- | --------------------- | -------------------- | ----------------- | --------------------- |
| 78 dance songs, 20 exact songs    | 56%             | 89%                   | 86%                  | 97%               | 97%                   |
| 84 loops, some with a wrong title | 70%             | 75%                   | 69%                  | 87%               | 88%                   |
| 39 loops with drums only          | 0%              |                       |                      |                   |                       |

"Notes right" counts C major and A minor as the same, because tuning does not care which it is. A tempo
counts as right within 1%, also at half or double, because people do not agree on those either.

Ten minutes of music take 8 seconds on one core of a desktop computer, in steps of at most 30 ms, so that
playback goes on. It has not been measured on a phone.

From singing alone, 65 clips of six professional singers: sure for 82%, and right for 89% of those. A
singer who drifts half a semitone from the written key is heard in the key they really sang.

## How it works

- **Tempo:** how much stronger the sound gets in six ranges, 100 times a second. Then the one tempo is
  chosen that fits the beat, its parts and its bars over the whole song. "Sure" needs a clear rhythm, and
  the same grid in at least three quarters of the song.
- **Key:** which notes hold their pitch for a while, in the middle and in the bass. Drums do not. Their
  shares are compared with 24 keys, using 50 numbers learned from 312 songs with a key given by experts.
- **Pitch:** how far those notes are from concert pitch, on average.

## Tried and dropped

| Idea                                      | Why not                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Key profiles from the literature          | Right for 50 to 60% of all songs                                   |
| Being less strict about "sure"            | Sure for 7 of 10 songs, but more of the keys are wrong             |
| Counting all sound, not only what is held | Drums hide the notes, and a loop of drums alone gets a key         |
| Whether the tempo moves from bar to bar   | Did not notice a song that changes from 125 to 128 beats a minute  |
| A trained neural network                  | Not tried. It is the next thing to try if real beats show the need |

## The music, and how to run this again

None of the music is in this repository, and nothing of it is in the app.

- [GiantSteps+ EDM Key Dataset](https://doi.org/10.5281/zenodo.4153506) by Ángel Faraldo, CC BY-SA 4.0. The
  50 numbers were learned from its labels.
- [AAM: Artificial Audio Multitracks Dataset](https://doi.org/10.5281/zenodo.5794629) by Fabian Ostermann and
  Igor Vatolkin, CC BY 4.0. Its small version gave the 20 exact songs.
- [Freesound Loop Dataset](https://doi.org/10.5281/zenodo.3967852) by Antonio Ramires, Frederic Font, Dmitry
  Bogdanov, Jordan B. L. Smith, Yi-Hsuan Yang, Joann Ching, Bo-Yu Chen, Yueh-Kao Wu, Hsu Wei-Han and Xavier
  Serra, CC BY 4.0. Each loop also has its own Creative Commons licence.
- [VocalSet](https://doi.org/10.5281/zenodo.1442513) by Julia Wilkins, Prem Seetharaman, Alison Wahl and Bryan
  Pardo, CC BY 4.0, for singing.

Put 16-bit WAV files and a `beats.json` into one folder. The file is a list of
`{ "name": "song.wav", "group": "song", "key": { "root": 9, "scale": "minor" }, "tempo": 104 }`, where
`group` is `song`, `loop` or `drums`, a root of 0 is C, and `key` and `tempo` can be `null`. Then run
`BEATS_DIR=/path/to/folder pnpm --filter @howlsai/engine test real-beats`.
