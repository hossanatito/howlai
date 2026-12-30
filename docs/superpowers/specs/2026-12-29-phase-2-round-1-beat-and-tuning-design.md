# Phase 2, round 1: Beat and tuning — design

Date: 2026-12-29 · Status: approved by the founder on 2026-12-29. Step 1, key and tempo,
step 2, vibrato and your pitch, and step 3, breaths and tone match, are built

Source: the [HowlsAI product requirements](../../HowlsAI_product_requirements.md) (PRD), Phase 2 track B,
on top of the [Phase 1 design](2026-12-28-phase-1-core-studio-design.md).

## Phase 2 in three rounds

1. **Beat and tuning** (this design): key and tempo from the beat, tuning that keeps vibrato, pitch view,
   quieter breaths, tone match.
2. **New voices:** choir, 4-voice harmonizer, vocoder, whisper, stutter and glitch.
3. **On-device AI:** HD cleanup, model manager, and a test of stem separation.

Each round has its own design and ends with a merge to `main`.

## Intent

Today a singer has to know the key of a beat to get the best out of the tuned sounds, and most do not.
After this round the studio listens to the beat and sets itself up: the tuning uses the right notes and
the echoes land in time. It also shows singers where they were flat or sharp, so that the next take is
better, and gives them gentler ways to polish the one they have.

## Goals

- Adding a beat sets the key and the tempo without typing.
- Without a beat, or with one that has no clear key, the key comes from the singing.
- The app says when it is not sure, instead of guessing silently.
- Echoes fall on the beat in every sound that has them.
- Tuning can leave vibrato alone.
- A singer sees where a take was off, hears that spot with one tap, and sings it again better.
- Breaths can be made quieter, and a voice can take on the tone of another recording.

## Non-goals

- Moving single notes by hand.
- Singing one line again and putting it into the take. A new take replaces the whole vocal, as now.
- Beats that change key or tempo on the way. The app takes the one that fits most of the song.
- Scales other than major and minor.
- Tone match with finished songs: it needs stem separation.

## Anti-goals

- A wrong key that is set with confidence. "Nearest note" is better than that.
- Approved sounds that change without a reason the user can see. With a beat, echoes move into time and tuned
  sounds use its key and pitch, and the studio says so. Everything else stays.
- A score or a grade for a singer.
- The word "Auto-Tune" anywhere.

## Decided by the founder

| Topic       | Decision                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------ |
| Order       | Beat and tuning first, then new voices, then on-device AI                                  |
| Echoes      | They follow the beat by themselves. Without a beat nothing changes                         |
| Tone match  | Recordings of a voice alone. The app says so when it hears a beat                          |
| Pitch view  | For singers, so that they can sing it again better. No editing of notes                    |
| Stems       | Test first with a model that has a clear commercial licence, build last (round 3)          |

## Approaches considered

**Finding key and tempo**

1. **Our own listener in TypeScript (chosen).** It runs in the engine worker with the spectrum code that
   already studies the voice. Nothing to download, no licence to clear, and native can use it. Cost: it
   has to be tuned on real beats, and it will be wrong sometimes, so it needs an honest "not sure".
2. **A ready-made library.** The best known one, essentia.js, is AGPL, which the PRD rules out.
3. **A trained model.** Probably the most accurate. It means a download, and licences of training data
   to check, for something the user can correct with two taps. It stays the way out if ours is too weak.

**What the pitch view shows**

1. **The take against the notes, with a short list of spots to work on (chosen).** The picture explains,
   and the list says what to do next. It also works with a screen reader.
2. **A live needle while singing.** Useful, but it belongs to live monitoring in Phase 5.
3. **A score.** Easy to understand, but it judges and does not help.

## What the user sees

### Key and tempo

```
  Clean vocal   Tuned   Fun voices
  Key [ A ▾ ] [ Minor ▾ ]  from your beat       Tempo [ 104 ]  ½  ×2
```

- After a beat is added it can be played and sung to at once. "Listening to your beat" shows until the
  key and tempo are there.
- Next to the key it says where it comes from: "from your beat", "from your singing", or nothing once the
  user has picked one. When the app is sure of neither, the menu stays on "Nearest note" and says "Not sure about
  the key. Pick it if you know it."
- **Who wins:** a key the user picked, then the beat, then the singing. A picked key is never overwritten.
  If a new beat sounds like another key, the app offers it: "Your new beat sounds like F minor. Use it".
  Picking "Nearest note" is also a
  choice and stays. Without the beat, a key that came from it gives way to the one from the singing.
- **The tempo belongs to the beat.** A typed tempo stays until the beat is changed or removed. The new
  beat brings its own.
- **Offers and doubts** about the key show next to the beat's own controls, so they are seen with every
  card.
- The key is shown when the sound uses it, as now, and in the pitch view. The tempo is shown when there is
  a beat and the sound has an echo.
- **Tempo** is a number from 40 to 240 that can be typed. "½" and "×2" are for the usual mistake, hearing
  a beat at half or double its speed.
- Projects from before this round sound the same when they are opened. Once the beat is added or changed,
  or the vocal is replaced, they work like new ones: both tracks are listened to, and "Nearest note"
  counts as not picked. A real key in them counts as picked.
- **Robot** keeps singing the note that was sung most, unless the user picked a key. A heard key can be
  right in its notes and wrong in its name, and Robot would hold the wrong one.

### Echoes in time

- With a tempo, an echo moves to the straight or dotted note length nearest to the time it was made with.
  Afro Snap's 145 ms stays 144 ms at 104 beats a minute, and becomes 150 ms at 100.
- In Adjust, Delay gets a switch "Follow the beat". While it is on and there is a tempo, a menu with note
  lengths takes the place of the Time slider. Without a tempo, the slider is there as now.
- It is on in the approved sounds. In a sound that somebody changed by hand before this round it is off.

### Keeping vibrato

- **Pitch** gets a control "Keep vibrato", from 0 to 100 %. At 0 tuning is what it is now. At 100 the
  middle of each note is tuned, and the voice still swings around it as it was sung.
- All approved sounds start at 0. At the end of this round the founder hears the softer ones with more
  and decides.

### Your pitch

```
 ┌──────────────────────────────────────────────────────────────────┐
 │ C  ········░░░░░░░░···························  Your pitch   ✕   │
 │ B  ······· ~~~~~~~~ ··················░░░░░░░                     │
 │ A  ░░░░░░░░··········░░░░░░░░░░░░░····~~▼~~~                      │
 │ G  ~~~~~~~~··········~~~~~~~~~~~~~                                │
 └──────────────────────────────────────────────────────────────────┘
   14 notes to work on. Your last take had 20. Start here:
   [ ▶ 0:42  A little flat ]  [ ▶ 1:07  Sharp at the end ]  [ ▶ 1:31  Flat ]
   [ ● Record again ]
```

- A button "See your pitch" by the waveform opens it in the waveform's place. It shows about ten seconds
  at a time and moves along with the song. The notes are quiet blocks, the voice is the pink line. A
  mark points down where it was flat and up where it was sharp, so colour is not the only sign.
- It always shows the voice as it was sung, without tuning.
- **Spots:** the count is of all notes that were off. Below it are at most five, the ones furthest off for
  longest, in the order of the song. A tap
  plays the untouched voice from two seconds before the spot to one second after. Short notes, slides and
  vibrato are not counted.
- Nothing is off enough? "Right on the notes. Nothing to fix."
- The app cannot know which note was meant. It takes the nearest one of the key that makes a melody, and
  says under the picture: "Compared with the notes of A minor". If the key is wrong, so are the spots, so
  the key menu is right there.
- "Record again" is the same as Record in the studio, with the same question before it replaces a vocal.
  The count of the take before is kept, so a singer sees progress. It is
  left out if the key has changed since, as the two would not compare.
- Somebody who sings alone and steadily a little low is compared with their own pitch, not with a piano.
  With a beat, the beat decides.
- The view closes for a recording, and has nothing to show for rap or speech: "There are no held notes in
  this take."

### Breaths

- A new voice effect "Breaths" in Adjust, with one control, "Turn down", from 0 to 24 dB. It starts at
  12 dB when switched on, and is off in all approved sounds.
- It makes breaths quieter and never cuts them out. It leaves S, F and H alone, and soft words too: when
  in doubt it does nothing.

### Tone match

- "Match a voice" in the Adjust panel, above the effects, takes a recording of a voice alone. It works out
  the difference in tone and adds it as an effect, "Tone match", with one control, "Amount", at 70 %.
- It belongs to the song and works with every card in Clean vocal and Tuned. It compares with the voice as
  that card makes it, so it gets close to the recording with each of them. That takes a moment the first
  time a card is used with it. Changes in Adjust come on top and are never undone by it. Original and Fun
  voices leave it out: one is the untouched voice, the others are meant to sound like something else.
- If the recording has a beat in it, the app says: "This sounds like a whole song. Tone match needs a voice
  on its own." The user can use it anyway.
- Only the tone is kept, as a few numbers. The recording itself is not stored.
- It changes tone and nothing else: not the pitch, the room or who is singing.

## How it is built

- **Knowing the beat.** The worker studies a beat once, in the background after import, and keeps the
  result beside it, like the voice study: key, tempo, where the beats fall, and how sure it is of each.
  Where they fall is not used yet; stutter in round 2 needs it, and finding it later would mean studying
  every beat again. A 10-minute beat should take no more than 20 seconds on the build machine.
- **Key:** how much there is of each of the twelve notes over the whole song, with drums played down,
  compared with what major and minor keys usually have. The bass counts extra. C major and A minor share
  their notes, so mixing those up changes the name and not the tuning.
- **Beats that are not at concert pitch.** Beats that were slowed down or sped up can lie between two keys. The
  study measures by how much, up to half a semitone, and Tune, harmonies and the pitch view follow it.
  Otherwise a perfectly tuned voice would sound out of tune with the beat. It counts whichever key
  is used, picked or not, and "Your beat is a little higher than concert pitch, so tuning follows it" says
  so. Halfway between two notes, a picked key takes whichever of the two directions fits the beat. When
  the study is not sure of the pitch, concert pitch stays.
- **Tempo:** how regularly the sound gets stronger, then a grid laid over the whole song, so that the
  last beat fits as well as the first. If one grid does not fit, the tempo is "not sure" and echoes stay
  as they are.
- **Project:** the key and tempo are stored with where they come from: picked, beat or singing.
- **Echoes:** the tempo is put into the sound before it reaches the engine, as the key is now. The Delay
  itself does not change, so its golden files do not either.
- **Vibrato:** the melody is already known. The correction is split into the slow movement of the voice,
  which is tuned, and the swing of about 4 to 8 times a second, which is given back in part or in full.
- **Pitch view:** drawn from the voice study that is there already. The spots are worked out in the
  engine package, so native gets them as well.
- **Breaths:** found during the voice study: noise with no pitch, between phrases, softer than the
  singing, long enough, and with the tone of breath. The study file gets a new version, and older ones are
  made again when a project is opened.
- **Tone match:** the average tone of both voices in third-octave bands, only while there is singing, then
  a smooth curve of at most 9 dB up or down.

Everything else stays as it is: one renderer for preview and export, voice effects first, any block size,
nothing new to download.

## Build order

Each step ends in something that works, with its own plan.

1. **Key and tempo:** the listener, the menus, and echoes in time.
2. **Vibrato and your pitch.**
3. **Breaths and tone match.**
4. **By ear:** a listening page with the echoes in time over several beats, vibrato in the softer sounds,
   breaths, and tone match. The founder decides, then the round is done.

## Testing

- **Beats:** made-up beats in the five styles of the listening page, in all 24 keys and from 60 to 180
  beats a minute, whose key and tempo are known exactly. Real ones: at least 30 openly licensed pieces
  the builder finds, with known key and tempo, at least 10 of them Afrobeats, Amapiano or trap, or as close
  as can be found. Beats from the founder come on top, and nothing waits for them. No music goes into the repository.
- **Targets on real beats:** where the app says it is sure, the notes of the key are right for at least 9
  of 10, its name too for at least 8 of 10, and the tempo, or its half or double, for at least 19 of 20. It should be sure about at least 7 of 10
  beats that have chords or a bass line. A key from singing alone has the same 9 of 10 for its notes. If it stays below after honest work, the founder decides between
  the trained model and a looser promise.
- **Silence, drums alone, a voice alone, a 5-second loop, and a beat that changes tempo:** no crash, and
  "not sure" where that is the truth.
- **Vibrato:** at 100 % a swing of 50 cents keeps its size within 10 %, and the middle of the note lands within
  5 cents. At 0 every result is identical to today's.
- **Spots:** a synthetic singer with known mistakes; every note that is 40 cents off for half a second is
  found, and none that is within 15.
- **Breaths:** on real singing, no sung note and no consonant loses more than 1 dB.
- **Tone match:** a voice with a known tone put on it is brought back to within 2 dB in every band from
  100 Hz to 10 kHz.
- **Browser tests** for each part, with a keyboard and at 360 px, and all tests of Phase 1.

## Done when

- Adding a beat sets the key and tempo without typing, within the targets above.
- A singer can go from "See your pitch" to a new take without leaving the studio.
- All tests pass on GitHub, and the founder has approved step 4 by ear.
- **Open until deployed:** real phones.

## Left to the builder

How keys and tempos are scored, when exactly the app counts as sure, the thresholds for spots and breaths,
file formats, and copy within the rules above.

## Calls made while writing this up

Not discussed with the founder, open to change: the wording and places on the screen; at most five spots under the count;
comparing with the take before; Robot ignoring a heard key; Tone match leaving out Original and Fun voices; following beats that are not at concert pitch; straight and dotted echoes,
no triplets unless picked by hand; "Keep vibrato" and "Breaths" off in all approved sounds; the tone of a
recording belonging to the song and not to a card.
