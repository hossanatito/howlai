# HowlsAI product requirements

Dec 28, 2026 · @Hossana Tito

## Summary

HowlsAI is a web studio where anyone records or uploads a vocal, applies effects with one tap, and exports the result, with every core feature running on the user’s own device.

- **Users:** singers and artists, content creators, casual voice-changer users, and producers. Preset cards serve the first three; an Advanced drawer serves producers.
- **First release:** one vocal take plus an imported backing track, recorded first. Live monitoring comes in Phase 5.
- **Build order:** seven phases. Phase 4 holds every cloud AI feature, is optional, and is off by default; no other phase depends on it. Native apps come last, in Phase 6.
- **Price:** free until Phase 4, which sells cloud AI credits in small one-off packs.
- **Launch market:** Nigeria and Africa first.

## Goals, non-goals and anti-goals

**Goals**

- Opens from a link with no install and no account.
- Every core effect runs on-device, so use costs nothing per take and audio stays private.
- A first-time user gets a good-sounding vocal in under a minute through presets.
- Producers can open any preset and change every parameter and the chain order.
- The engine is one framework-free package that the web app and the later native app both use.

**Non-goals**

- A multitrack DAW, multi-layer vocal stacking, or vocal comping.
- A beat library, social feed, or preset marketplace.
- Cloning another person’s voice.
- Live monitoring before Phase 5.

**Anti-goals**

- The app fails to build or run without an API key or an account.
- A first visit that downloads a large model without asking.
- Audio leaving the device without a clear per-action choice.
- A feature labelled “Auto-Tune”, which is an Antares trademark. HowlsAI uses “Tune” and “Hard Tune”.
- GPL or AGPL code shipped in the client (Rubber Band, essentia.js).

## Decisions

The founder made these choices on 28 December 2026.

| Topic | Decision |
| --- | --- |
| Name | HowlsAI |
| Platform | Web first; native apps in the final phase |
| Processing | Recorded first; live monitoring later, desktop web first |
| Project | One vocal take plus a backing track, with level control and auto-ducking |
| Effect groups | Pitch and harmony, mix essentials, creative voices, AI |
| Analysis extras | Key and BPM auto-detect, pitch accuracy view, breath removal, reference tone match |
| Creator features | On-device lyric captions, vertical video export, shareable preset links, offline installable app |
| Stem separation | On-device, on every device including phones |
| Pricing | Free until cloud AI; credits after |
| External APIs | Optional and off by default; built after the creator features, before live monitoring and the native apps |
| Cloud AI set | Voice conversion and AI choir, studio cleanup and fast stems, AI mastering, AI backing track generator |
| Launch market | Nigeria and Africa first |
| Framework | Next.js |
| DSP code | TypeScript first |
| Hosting | Vercel plus Cloudflare R2 |
| Native route | Expo with react-native-audio-api |
| Phase order | Foundations, core studio, advanced effects, creator and sharing, cloud AI, live monitoring, native apps |
| Credits | Three one-off packs worth roughly $1, $3 and $10, priced in naira |
| Launch preset genres | Afrobeats and Amapiano, hip-hop and trap, gospel and worship, pop and R&B |
| Longest take | 10 minutes |
| Launch success measure | Share of visitors who export a file |
| Cloud upload retention | 7 days |
| Look and voice | Dark studio with a neon accent; short, confident copy |

**Proposed by Claude, open to change**

- Preset cards are the default screen; an Advanced drawer exposes every parameter.
- Tuning features are named “Tune” and “Hard Tune”.
- Voice conversion offers stock licensed voices only.
- Multi-layer vocals, vocal comping and a preset marketplace wait until after the native apps.
- The main test device is a mid-range Android phone on Chrome, because of the launch market.
- No model downloads on a first visit, and every download shows its size before it starts.

## Tech stack and architecture

HowlsAI is a Next.js app whose audio engine is a separate TypeScript package that runs only in the browser.

| Layer | Choice |
| --- | --- |
| Repo | pnpm and Turborepo monorepo: `apps/web`, `packages/engine`, `packages/presets`; `apps/mobile` joins in Phase 6 |
| App shell | Next.js App Router, React, TypeScript; studio pages are client-only |
| UI | Tailwind CSS, shadcn/ui, Zustand for studio state |
| Audio engine | Web Audio graph, AudioWorklet processors in TypeScript, OfflineAudioContext for rendering |
| Pitch and formant | Signalsmith Stretch (MIT), official WebAssembly build |
| In-house DSP | Pitch tracker (YIN or MPM), de-esser, gate, limiter, loudness meter, key and BPM estimator |
| Recording | Microphone with echo cancellation, noise suppression and auto gain off; raw audio captured in a worklet |
| Storage | Origin private file system for audio; IndexedDB for projects and presets |
| Export | WAV written in TypeScript; AAC through WebCodecs; Mediabunny for AAC and MP3 where WebCodecs cannot |
| On-device AI | RNNoise, DeepFilterNet3, Demucs on ONNX Runtime Web, Whisper on Transformers.js |
| Offline | Service worker and web app manifest; models kept in Cache Storage |
| Hosting | Vercel for the app; Cloudflare R2 for model and impulse-response files |
| Tests | Vitest with golden audio files for DSP; Playwright for user flows; a real-device matrix |
| Cloud, Phase 4 only | Next.js route handlers, Postgres, R2 uploads by signed URL, a job queue, Paystack or Flutterwave |

The UI kit, state library, test tools and Phase 4 backend parts are Claude’s picks and can change without affecting the plan.

**Engine rules**

- Every effect is a module with a parameter schema, a bypass switch and a reported latency.
- A preset is a JSON list of modules and their values, so presets work the same on web and native.
- Preview and export run the same graph, so users export exactly what they heard.
- The engine package imports nothing from React or Next.js.
- Cross-origin isolation headers are on from Phase 0, so every R2 file must send CORS and Cross-Origin-Resource-Policy headers.
- All DSP runs in worklets or workers, never on the main thread, which keeps Phase 5 live mode reachable.

**Approaches considered**

1. **On-device TypeScript engine, cloud as a last optional module (chosen).** Fastest to ship, no cost per take, and it keeps every external API optional.
2. **C++ core compiled to WebAssembly and native from day one.** One codebase for web and mobile, but a slower start. It returns in Phase 5 for the low-delay tuner and in Phase 6 for hot spots.
3. **Cloud-first effects through AI APIs.** Rejected: every take costs money, accounts and a backend are needed from day one, and audio leaves the device.

## Phase plan

Seven phases run in order, and the tracks inside a phase are built in parallel.

*Diagram: Cloud AI is optional, and native apps come last (phase plan · 7 phases, parallel tracks inside each)*

+ Phase 0 · Foundations · built first
  + Engine, record, playback, WAV export
+ Phase 1 · Core studio · 4 parallel tracks
  + Mix chain: EQ to limiter
  + Tune, harmony, formant
  + Fun voices and noise cleanup
  + Studio UI, presets, export
+ Phase 2 · Advanced effects and on-device AI · 3 parallel tracks
  + Choir, vocoder, whisper, glitch
  + Key, BPM, breath, tone match
  + On-device AI: HD cleanup and stem split
+ Phase 3 · Creator and sharing · 4 parallel tracks
  + Lyric captions on-device
  + Vertical video export
  + Shareable preset links
  + Offline installable app
+ the only phase that calls external AI
+ Phase 4 · Optional cloud AI, off by default · setup, then 4 tracks
  + First: accounts, credits, payments, job queue
  + Voice conversion, AI choir
  + Cloud cleanup, fast stems
  + AI mastering
  + AI backing track (Kie AI)
+ Phase 5 · Live monitoring on desktop web · 2 parallel tracks
  + Low-delay tune engine
  + Monitor mode UI
+ Phase 6 · Native apps with Expo · 3 parallel tracks, last
  + Engine port to native audio
  + Expo app shell
  + Store release, iOS live mode first
+ Phase 0 · Foundations → Phase 1 · Core studio
+ Phase 1 · Core studio → Phase 2 · Advanced effects and on-device AI
+ Phase 2 · Advanced effects and on-device AI → Phase 3 · Creator and sharing
+ Phase 3 · Creator and sharing → Phase 4 · Optional cloud AI, off by default
+ Phase 4 · Optional cloud AI, off by default → Phase 5 · Live monitoring on desktop web
+ Phase 5 · Live monitoring on desktop web → Phase 6 · Native apps with Expo

Only Phase 4 calls external AI services. Each phase ships on its own, and Phase 4 can be skipped without changing the others.

## Phase 0: Foundations

Every later phase depends on this one, so it is built first as a single track.

- Monorepo, Next.js app, engine package, CI and cross-origin isolation headers.
- Module interface, chain runner and preset JSON schema.
- Record from the microphone to local storage, up to 10 minutes a take; upload and decode WAV, MP3 and M4A.
- Playback transport with a waveform.
- Offline render and WAV export.
- Project save and reopen.
- Two spikes: Signalsmith Stretch inside a worklet, and microphone capture on a real iPhone and a mid-range Android phone.

**Exit:** a take recorded or uploaded on Android Chrome, iOS Safari and desktop Chrome plays through an empty chain and exports as a WAV that matches the input.

## Phase 1: Core studio

Phase 1 is the public launch: four tracks built in parallel on the Phase 0 engine.

| Track | Features | Done when |
| --- | --- | --- |
| A · Mix chain | EQ, compressor, de-esser, noise gate, saturation, reverb, delay, limiter with loudness normalise | Each module passes its golden-file test, and a full chain renders a 3-minute take faster than real time on the test Android phone |
| B · Tune and harmony | Pitch tracker; Tune with key, scale and retune speed; Hard Tune; octaver; doubler; 2-voice scale-aware harmonizer; formant and gender shift | A sung scale snaps to the chosen key with no octave jumps |
| C · Fun voices and cleanup | Robot, telephone and lo-fi, RNNoise noise cleanup | Each works as a one-tap preset |
| D · Studio | Preset cards, Advanced drawer, A/B bypass, backing track import with level and auto-ducking, AAC and MP3 export | A new user goes from the landing page to an exported file in under a minute |

Tracks A, B and C touch separate modules and share only the module interface. Track D builds against that interface with a stub effect until real modules land.

**Joined at the end:** 15 to 25 presets in three packs (Clean Vocal, Tuned, Fun Voices), authored once A, B and C are done. The Clean Vocal and Tuned packs are voiced for Afrobeats and Amapiano, hip-hop and trap, gospel and worship, and pop and R&B.

**Exit:** all four tracks done, presets shipped, and the device matrix passes on Android Chrome, iOS Safari, desktop Chrome and Firefox.

**Success measure:** the share of visitors who export a file, counted with anonymous aggregate analytics that never see audio.

**Look and voice:** a dark studio interface with a neon accent, glowing meters, and short, confident copy.

## Phase 2: Advanced effects and on-device AI

Phase 2 adds the harder effects, the analysis tools and the first AI models, all running locally, in three parallel tracks.

| Track | Features | Done when |
| --- | --- | --- |
| A · Voices | Choir of 8 to 16 voices, 4-voice harmonizer, vocoder, whisper, stutter and glitch | Each ships with at least one preset |
| B · Analysis and polish | Key and BPM auto-detect of the backing track, pitch accuracy view, natural tuning that keeps vibrato, breath removal, reference tone match | Importing a beat sets the key and tempo without the user typing them |
| C · On-device AI | Model manager, DeepFilterNet3 “HD” cleanup, stem separation on every device | A model downloads once, survives a reload, and can be deleted by the user |

**Stem separation on phones.** The model is about 170 MB and a song can take several minutes on a phone. The feature shows the download size and a time estimate, lets the user cancel, and asks the user to confirm they hold rights to the song.

**Dependency:** stutter and glitch in Track A use a typed BPM until Track B’s auto-detect lands.

## Phase 3: Creator and sharing

Phase 3 turns a finished vocal into something people post, in four parallel tracks that need no server.

| Track | Features | Done when |
| --- | --- | --- |
| A · Lyric captions | An on-device speech model produces timed lyrics; the user corrects them in a simple editor | Captions line up with the vocal after one correction pass |
| B · Vertical video export | 9:16 video with a waveform or captions, sized for TikTok, Reels and Shorts | The exported file uploads to all three without re-encoding |
| C · Preset links | A preset is encoded in a URL; opening the link applies it | A link made on one phone applies the same sound on another |
| D · Offline app | Installable app; the shell and any downloaded models work with no connection | Record, apply a preset and export in airplane mode |

**Dependency:** tracks A and B agree on the caption format on day one. Track B ships waveform-only video if captions run late.

## Phase 4: Optional cloud AI

Phase 4 is the only phase that calls external AI services, and HowlsAI stays complete without it.

**Optional means**

- One master flag and one flag per provider, all off by default.
- With the flags off, no cloud code loads, no cloud button shows, and the build needs no API keys.
- Every upload asks first, names the provider, and is deleted after 7 days.

**Setup, built first:** accounts, a credit ledger, payments through Paystack or Flutterwave, signed-URL uploads to R2, a job queue, and one provider interface that every service plugs into. Jobs are idempotent and cached by audio hash, so a retry is never billed twice.

**Then four parallel tracks, one per feature**

| Track | Feature | Provider | Provider cost, 3-minute vocal |
| --- | --- | --- | --- |
| A | Voice conversion and AI choir, stock voices only | ElevenLabs Voice Changer v2 | About $0.36 per voice layer |
| B | Studio cleanup and fast stems for phones | ElevenLabs Voice Isolator; [Demucs on Replicate](https://replicate.com/ryan5453/demucs) | $0.36 cleanup; $0.006 to $0.05 stems |
| C | AI mastering | [Music.ai](https://music.ai/pricing/) or [RoEx Tonn](https://tonn-portal.roexaudio.com/pricing) | $0.06 or $1.76 to $2.20 |
| D | AI backing track generator | [Kie AI](https://kieai.mintlify.app/suno-api/separate-vocals) | About $0.06 |

Costs come from the December 2026 research and several were read from third-party pages, so each is rechecked on the provider’s own pricing page before build.

- Credits are sold in three one-off packs worth roughly $1, $3 and $10 in naira, priced at three times provider cost or more to cover failures, retries and storage.
- Track D reaches Suno models through an unofficial gateway, so it has its own kill switch and can be swapped for a licensed music API.
- Voice conversion needs a consent screen and a ban on imitating real artists.

## Phase 5: Live monitoring on desktop web

Phase 5 lets users hear effects in headphones while singing, on desktop browsers first, in two parallel tracks.

| Track | Features | Done when |
| --- | --- | --- |
| A · Low-delay engine | Pitch-synchronous tuner (TD-PSOLA), a live-safe subset of effects, total latency summed from each module | Round trip is 30 ms or less on desktop Chrome with wired headphones |
| B · Monitor mode | Input and output device pickers, headphone check, latency readout, record while monitoring | A user can sing through a preset and keep the take |

The tuner is the first candidate for C++ compiled to WebAssembly, since live audio cannot tolerate garbage-collection pauses. Effects whose latency is too high for live use stay available on recorded takes only.

## Phase 6: Native apps

Phase 6 is the last phase and ships HowlsAI to the app stores with Expo, reusing the engine and preset packages, in three parallel tracks.

| Track | Features | Done when |
| --- | --- | --- |
| A · Engine port | Engine graph on react-native-audio-api; worklet DSP on react-native-audio-worklets; hot spots moved to shared C++ | Every Phase 1 preset renders the same audio as the web app |
| B · App shell | Expo development build, studio screens, file import, share sheet | Record, apply a preset and share from the phone |
| C · Release | Store listings, device matrix, live monitoring on iOS first and on supported Android devices | Both stores approve the build |

The app needs an Expo development build, not Expo Go, because of the native audio modules.

Cloud AI carries over from Phase 4 through the same backend and flags. Credit purchases inside the apps must follow each store’s in-app payment rules, which is checked before Track C starts.

## Risks and checks

The iPhone microphone and on-device stem separation on phones are the two risks most likely to change the plan.

| Risk | Guard |
| --- | --- |
| iPhone Safari lowers playback quality while the microphone is open and briefly applies voice processing when capture starts ([WebKit bug 311451](https://bugs.webkit.org/show_bug.cgi?id=311451)) | Record first, close the microphone, then play and process; test on real iPhones in every phase |
| Stem separation on phones: a 170 MB download, minutes of processing, and possible out-of-memory failures | Show size and time first, process in chunks, allow cancel; Phase 4 adds a cloud route |
| Mobile data cost in the launch market | Nothing large loads on a first visit; every model shows its size and is cached after one download |
| Long takes exhaust memory (5 minutes of stereo audio is about 110 MB per copy) | Store takes in mono on disk, process in chunks, cap takes at 10 minutes |
| TypeScript DSP can pause for garbage collection | Harmless on recorded takes; the Phase 5 live path is allocation-free or WebAssembly |
| Licences | No Rubber Band (GPL) or essentia.js (AGPL) in the client; Mediabunny and its LAME encoder are used unmodified |
| Trademark | No feature, page or advert uses “Auto-Tune” |
| Copyright in separating commercial songs | User confirms rights before separation; the feature is positioned for the user’s own material |
| Voice likeness | Stock voices only, a consent screen, no artist imitation |
| A cloud provider changes price or shuts down | One provider interface and a flag per provider |
| No revenue until Phase 4 | Phase 4 depends only on Phases 0 to 2, so it can move earlier still |

**Verify before build**

- [ ] Official prices for ElevenLabs, Kie AI, Music.ai, RoEx Tonn and Replicate.
- [ ] ElevenLabs Voice Changer v2 handles singing well enough; the research had one secondary source for this.
- [ ] Whisper in the browser: model size, speed on phones, accuracy on sung vocals. The research did not cover this.
- [ ] Demucs in the browser on a mid-range Android phone: memory use and time per song.
- [ ] wavesurfer.js is still maintained; otherwise draw the waveform on a canvas.
- [ ] Mediabunny’s licence and its AAC and MP3 encoders.
- [ ] Video encoding through WebCodecs on the target phones.
- [ ] Paystack and Flutterwave support credit packs.
- [ ] react-native-audio-worklets runs the custom DSP.
- [ ] A legal view on pitch-correction patents before heavy marketing.

## Open questions

No questions are open. New ones are added here as they come up.
