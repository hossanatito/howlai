# HowlsAI

A vocal studio in the browser. Record or upload a vocal, process it, export it. Audio never leaves
the device.

The studio listens to every beat by itself. It hears the key, the tempo and how far the beat is from
concert pitch, so that tuning, harmonies and echoes follow. Without a beat it hears the key of the
singing. When it is not sure it says so, and whatever you pick yourself always wins.

"Your pitch" shows a singer which held notes were off and plays them, so that the next take is better.
"Keep vibrato" lets even the hardest tuning leave the vibrato of a voice alone.

"Breaths" turns down the breaths between the lines and leaves the words alone. "Match a voice" gives a
vocal the tone of another recording, and keeps nothing of that recording but its tone.

## Run it

Needs Node 22 and pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm dev          # http://localhost:3000
```

| Command                                              | What it does                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm test`                                          | Unit tests                                                                               |
| `pnpm test:e2e`                                      | Builds the app and runs browser tests                                                    |
| `pnpm lint` · `pnpm typecheck` · `pnpm format`       | Code checks                                                                              |
| `UPDATE_GOLDEN=1 pnpm --filter @howlsai/engine test` | Rewrites golden audio after a planned change                                             |
| `VOCALS_DIR=… pnpm -r test`                          | Also checks voices, cleanup, levels and presets on your 16-bit WAV vocals                |
| `BEATS_DIR=… pnpm --filter @howlsai/engine test`     | Also checks key and tempo on beats you have, see docs/spikes/2026-12-29-key-and-tempo.md |

## Layout

| Path                       | Holds                                                                           |
| -------------------------- | ------------------------------------------------------------------------------- |
| `packages/engine/src/core` | Effect interface, chain, renderer, WAV. No browser APIs, so native can reuse it |
| `packages/engine/src/web`  | Worker, worklets, recording, playback and storage for the browser               |
| `packages/presets`         | Preset data                                                                     |
| `apps/web`                 | The Next.js app                                                                 |
| `docs`                     | Product requirements, designs and plans                                         |
