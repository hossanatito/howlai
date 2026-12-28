# Spike: which shifter for deep voices and harmonies?

Date: 2026-12-28 · Status: decided by the rule in the Tune plan, to be confirmed by ear in step 3

## Question

Tune uses our own pitch-synchronous shifter, which moves notes by a semitone or two. Voice shift and
Harmony will move them by up to an octave. The first spike suggested Signalsmith Stretch might be
better at that. Is it, on real singing?

The rule was set before measuring: we use ours, unless Signalsmith changes the tone by at least 1 dB
less on average with no more octave errors.

## Answer

**Use our own shifter for Voice shift and Harmony too.** It kept the tone of the voice better in every
direction, was three to ten times faster, and needs no second dependency.

## Numbers

Twelve clips from six singers, up to 8 seconds each: a song and a scale per singer, without vibrato.

| Shift, semitones | Shifter              | Tone change | Loudness | Octave errors | Speed, × real time |
| ---------------- | -------------------- | ----------- | -------- | ------------- | ------------------ |
| −12              | Ours                 | 0.64 dB     | −1.1 dB  | 0 of 8,501    | 268–789            |
|                  | Signalsmith, default | 2.50 dB     | −0.9 dB  | 0 of 8,573    | 27–54              |
|                  | Signalsmith, 60 ms   | 2.48 dB     | −0.5 dB  | 0 of 8,565    | 47–70              |
| −7               | Ours                 | 0.90 dB     | −1.1 dB  | 0 of 8,545    | 226–681            |
|                  | Signalsmith, default | 2.19 dB     | −0.7 dB  | 0 of 8,576    | 41–67              |
|                  | Signalsmith, 60 ms   | 2.18 dB     | −0.5 dB  | 0 of 8,567    | 43–72              |
| +7               | Ours                 | 1.52 dB     | −1.1 dB  | 0 of 8,567    | 145–338            |
|                  | Signalsmith, default | 2.03 dB     | −2.7 dB  | 0 of 8,574    | 35–62              |
|                  | Signalsmith, 60 ms   | 2.07 dB     | −3.0 dB  | 0 of 8,575    | 43–68              |
| +12              | Ours                 | 2.08 dB     | −1.4 dB  | 5 of 8,553    | 132–300            |
|                  | Signalsmith, default | 2.64 dB     | −4.5 dB  | 0 of 8,571    | 41–64              |
|                  | Signalsmith, 60 ms   | 2.66 dB     | −4.8 dB  | 0 of 8,575    | 43–65              |

- **Tone change:** average difference between input and output in third-octave bands from 200 Hz to
  10 kHz, with the overall level removed. Women's voices change about twice as much as men's with
  either shifter.
- **Octave errors:** points in held singing where an independent pitch tracker (librosa's pYIN) hears
  the result more than 7 semitones from where it should be. Median pitch error was the same for all,
  within the tracker's 20-cent steps.
- **Speed** leaves out finding the pitch and the pulses, which happens once per vocal.
- Signalsmith kept formants, and was given the pitch our own tracker had found.

## What this does not show

- **Roughness.** An octave down, our pulses barely touch, so the level dips between them. That can
  sound hoarse, and none of these numbers would show it. This is what to listen for.
- Rap, spoken words, vocal fry and noisy phone recordings.

## Listening samples

The founder has two files, an octave down and an octave up. Each has two singers, and for each: dry,
ours, Signalsmith at its default. The singing is from
[VocalSet](https://doi.org/10.5281/zenodo.1442513) by Wilkins, Seetharaman, Wahl and Pardo (CC BY 4.0)
and is not in the repository. Neither is the spike's code.
