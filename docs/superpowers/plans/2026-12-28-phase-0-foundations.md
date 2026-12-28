# Phase 0: Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser studio that records or uploads a vocal (up to 10 minutes, optionally over a beat), plays it, saves it, and exports a matching WAV.

**Architecture:** A framework-free engine package has a platform-neutral `core` (effect interface, chain, renderer, WAV, resampler) and a `web` layer (one worker that owns disk, decoding and rendering; two small worklets for playback and capture). The Next.js app is a fully static client that holds project state in Zustand and IndexedDB and talks to the engine through one typed client.

**Tech Stack:** pnpm 10, Turborepo 2, TypeScript 6.0, Next.js 16.5, React 19.3, Tailwind 4, shadcn/ui, Zustand 5, idb 8, Mediabunny 1.66, Vitest 5, Playwright 1.63.0 (matches the preinstalled browser), ESLint 10, Prettier.

**Spec:** [Phase 0 design](../specs/2026-12-28-phase-0-foundations-design.md)

## Global Constraints

- Internal audio is 48,000 Hz, 32-bit float. Vocals mono (channels averaged), beats stereo.
- Longest take, vocal or beat: 10 minutes (28,800,000 frames).
- WAV export: 24-bit PCM, 48 kHz.
- `engine/src/core` compiles without DOM types and imports nothing outside itself. Nothing in `engine` imports React or Next.js.
- No DSP on the main thread. No network requests at runtime other than the app's own files.
- Cross-origin isolation headers on every response; nothing may depend on `SharedArrayBuffer`.
- Nudge range ±500 ms. Preview changes heard within about 200 ms.
- Browsers: Chrome and Edge 110+, Firefox 115+, Safari and iOS 16.4+.
- The product name is "HowlsAI". Never write "Auto-Tune". No GPL or AGPL code.

## Review Focus

1. The same project open in two tabs: the second tab says so; neither crashes nor corrupts the take. (Task 5, Task 10)
2. The microphone disappears mid-take (phone call, unplugged headset): recording stops and what was sung is saved. (Task 8)
3. Storage fills during an import or a recording: a failed import leaves nothing behind; a recording keeps what fitted. (Task 5, Task 8)
4. A file that is not usable audio (a renamed PDF, a silent video, a zero-length WAV): a clear message, project unchanged. (Task 5)
5. Play, pause, seek or Record pressed rapidly: one thing plays at a time and the last action wins. (Task 7, Task 9)

## File structure

```
apps/web/
  next.config.ts                  isolation headers, engine transpilation
  src/app/                        layout, landing (/), projects (/projects), studio (/studio?project=id)
  src/features/projects/          project model, IndexedDB repository, project list
  src/features/studio/            store, waveform, transport, record, import and export controls
  src/components/ui/              shadcn/ui components
  e2e/                            Playwright tests and audio helpers
packages/engine/src/
  core/                           no browser APIs; exported as "@howlsai/engine"
  testing/                        test effects and the contract suite every effect must pass
  web/                            exported as "@howlsai/engine/web"
packages/presets/src/             preset data
packages/config/                  shared tsconfig and ESLint config
.github/workflows/ci.yml
```

---

### Task 1: Workspace, tooling and CI

**Files:** root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.gitignore`, `.nvmrc`, `.prettierrc.json`, `README.md`, `packages/config/*`, `packages/engine/{package.json,tsconfig*.json}`, `packages/presets/*`, `apps/web/{package.json,next.config.ts,tsconfig.json,src/app/*}`, `.github/workflows/ci.yml`

**Interfaces — Produces:** scripts `pnpm dev | build | lint | typecheck | test | test:e2e | format:check` at the root. Package exports `@howlsai/engine`, `@howlsai/engine/web`, `@howlsai/engine/testing`, `@howlsai/presets` point at TypeScript source; no package build step.

- [ ] Scaffold the files above. `core` has its own tsconfig with `lib: ["ES2023"]` and `types: []`. ESLint: typescript-eslint `strictTypeChecked`, react-hooks, and `no-restricted-imports` for the engine boundaries.
- [ ] Verify the boundary rules bite: a temporary `import "react"` in `engine` fails lint, and `window` in `core` fails typecheck. Remove both.
- [ ] `pnpm lint && pnpm typecheck && pnpm build` pass; `curl -I` on the built app shows `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
- [ ] CI runs format, lint, typecheck, unit tests and build in one job, and browser tests in another.
- [ ] Commit.

### Task 2: Effect interface, presets and chain

**Files:** `core/{audio,params,module,preset,smoothing,chain}.ts` with tests beside them; `testing/{test-modules,module-contract}.ts`; `packages/presets/src/index.ts`

**Interfaces — Produces:**

```ts
type AudioBlock = readonly Float32Array[];                     // one array per channel
type ParamSpec =
  | { kind: "number"; label: string; min: number; max: number; default: number; unit?: string }
  | { kind: "choice"; label: string; options: readonly string[]; default: string }
  | { kind: "switch"; label: string; default: boolean };
type ParamSchema = Readonly<Record<string, ParamSpec>>;
type ParamValues = Readonly<Record<string, number | string | boolean>>;
function resolveParams(schema: ParamSchema, raw: Readonly<Record<string, unknown>>): ParamValues;

interface ProcessContext { sampleRate: number; maxFrames: number; inputChannels: number; outputChannels: number }
interface ModuleDefinition  { type; params; output; latencyFrames(); tailFrames(); create() }   // as in the spec
interface ModuleProcessor   { setParams(); process(); reset() }                                 // as in the spec
type ModuleRegistry = ReadonlyMap<string, ModuleDefinition>;
function createRegistry(definitions: readonly ModuleDefinition[]): ModuleRegistry;               // throws on duplicate type

interface PresetModule { type: string; bypass: boolean; params: ParamValues }
interface Preset { version: 1; id: string; name: string; modules: readonly PresetModule[] }
function parsePreset(raw: unknown, registry: ModuleRegistry): Preset;                            // throws PresetError

class SmoothedValue { constructor(initial: number, rampFrames: number); setTarget(v: number): void; next(): number; snap(): void }

interface Chain {
  readonly outputChannels: number; readonly latencyFrames: number; readonly tailFrames: number;
  process(input: AudioBlock, output: AudioBlock, frames: number): void;
  update(modules: readonly PresetModule[]): boolean;   // false when structure or latency changed: rebuild instead
  reset(): void;
}
function createChain(modules: readonly PresetModule[], registry: ModuleRegistry, options: { sampleRate: number; maxFrames: number; inputChannels: number }): Promise<Chain>;

// testing
const testGain, testDelay, testEcho: ModuleDefinition;
function describeModuleContract(definition: ModuleDefinition, cases?: readonly Record<string, unknown>[]): void;
```

Bypass keeps a dry path delayed by the module's own latency and crossfades over 10 ms, so total latency never changes. A bypassed module is not processed; it is reset when it comes back.

- [ ] Tests, red then green: `resolveParams` clamps numbers, falls back on NaN, wrong types, unknown options and missing keys, and drops unknown keys. `parsePreset` rejects an unknown module, a wrong version and a non-object, each with a readable message.
- [ ] Tests for the chain: empty chain copies samples exactly; order matters (gain then clip differs from clip then gain); latency sums; bypassing a delay keeps the signal where it was; toggling bypass on a 440 Hz tone never steps more than the tone's own slope plus the fade; `update` returns `false` when order, type or latency changes; mono input through a `"stereo"` module gives two channels.
- [ ] `describeModuleContract` checks every effect for: reported latency matches a measured impulse; no NaN or infinity on silence, full scale and noise; identical output after `reset`; identical output for block sizes 1, 128 and 512; silence after the reported tail. Run it on the three test modules.
- [ ] `@howlsai/presets` exports `presets: readonly unknown[]` source data with one entry, `{ version: 1, id: "clean", name: "Clean", modules: [] }`, and a test that every entry parses.
- [ ] Commit.

### Task 3: WAV, resampler, waveform peaks and alignment

**Files:** `core/{constants,wav,resampler,peaks,alignment}.ts` with tests

**Interfaces — Produces:**

```ts
const SAMPLE_RATE = 48_000, MAX_TAKE_FRAMES = 28_800_000, FRAMES_PER_PEAK = 1_024, MAX_NUDGE_MS = 500;
function createWavHeader(options: { sampleRate: number; channels: number; frames: number }): Uint8Array;   // 44 bytes, 24-bit PCM
function encodePcm24(input: AudioBlock, frames: number, output: Uint8Array): number;   // returns count of clipped samples
interface Resampler { process(input: AudioBlock, frames: number): Float32Array[]; flush(): Float32Array[] }
function createResampler(options: { fromRate: number; toRate: number; channels: number }): Resampler;
class PeakBuilder { add(input: AudioBlock, frames: number): void; finish(): Float32Array }   // loudest absolute sample per 1,024 frames
function vocalOffsetFrames(latency: { outputSeconds: number; inputSeconds: number }, sampleRate: number): number;   // negative or zero
```

The resampler is a Kaiser-windowed sinc with an exact polyphase table for the reduced ratio, delay-compensated, output length `ceil(frames * to / from)`; equal rates pass samples through untouched.

- [ ] Tests: 24-bit integers survive encode and decode exactly at both extremes; +1.5 clamps and counts; the header matches a byte-for-byte fixture for mono and stereo.
- [ ] Tests: 44.1 to 48 kHz keeps a 1 kHz sine within 0.001 of ideal; 96 to 48 kHz pushes a 30 kHz tone below −80 dB; chunk sizes 1, 441 and 4,096 give identical output; length formula holds for 8, 16, 22.05, 44.1, 88.2 and 96 kHz.
- [ ] Tests: peaks across chunk boundaries; `vocalOffsetFrames({ outputSeconds: 0.02, inputSeconds: 0.01 }, 48000) === -1440`.
- [ ] Commit.

### Task 4: Renderer and golden files

**Files:** `core/{renderer,index}.ts`, `core/renderer.test.ts`, `core/golden.test.ts`, `testing/golden.ts`, `core/__golden__/*.wav`

**Interfaces — Consumes:** Tasks 2 and 3. **Produces:**

```ts
interface FrameSource { readonly channels: number; readonly frames: number;
  read(position: number, output: AudioBlock, frames: number): void }     // silence outside the file
interface MixSettings { vocalOffsetFrames: number; beatGainDb: number; beatMuted: boolean }
type RenderMode = "mix" | "vocal" | "beat";
interface Renderer {
  readonly channels: 1 | 2; readonly totalFrames: number;
  seek(frame: number): void;
  render(output: AudioBlock, frames: number): void;
  updateMix(settings: MixSettings): void;
  updateModules(modules: readonly PresetModule[]): boolean;   // forwards Chain.update
}
function createRenderer(options: { vocal: FrameSource | null; beat: FrameSource | null; mix: MixSettings; modules: readonly PresetModule[]; registry: ModuleRegistry; mode: RenderMode }): Promise<Renderer>;
```

Frame 0 is the start of the beat. With no beat, the offset is ignored and the vocal starts at frame 0. `seek(n)` resets the chain and feeds it from `n`, discarding the first `latencyFrames` outputs.

- [ ] Tests: empty chain and no beat returns the vocal exactly in mono; vocal-only with a beat is padded or trimmed by the offset; the mix lasts to the end of the longer track plus tail; `testDelay` does not shift the vocal against the beat; beat gain is −6.02 dB for half amplitude and mute is silent; gain changes ramp; rendering from a seek matches the same region of a full render; block sizes 1, 333 and 4,096 agree.
- [ ] `expectGolden(name, output)` compares with `__golden__/<name>.wav` to within 1e-6 and rewrites it when `UPDATE_GOLDEN=1`. Golden cases: vocal only, mix with offset, echo with tail.
- [ ] Commit.

### Task 5: Engine worker, storage and import

**Files:** `web/{errors,rpc,protocol,engine.worker,engine-client,fallback-decoder,environment,index}.ts`, `web/worker/{audio-store,asset-writer,import-audio}.ts`, tests for `rpc` and `asset-writer`

**Interfaces — Produces:**

```ts
type EngineErrorCode = "unsupported-file" | "empty-file" | "too-long" | "storage-full" | "storage-unavailable" | "asset-busy" | "asset-missing"
  | "mic-blocked" | "mic-missing" | "mic-busy" | "mic-unsupported" | "cancelled" | "internal";
class EngineError extends Error { readonly code: EngineErrorCode }
type TrackKind = "vocal" | "beat";
interface AudioAsset { id: string; channels: 1 | 2; frames: number; peaks: Float32Array }
interface EngineClient {
  importFile(file: File, kind: TrackKind, options?: { signal?: AbortSignal; onProgress?: (fraction: number) => void }): Promise<AudioAsset>;
  recoverTake(assetId: string): Promise<AudioAsset | null>;
  deleteAssets(ids: readonly string[]): Promise<void>;
  sweepAssets(keep: readonly string[]): Promise<void>;     // removes unreferenced files older than an hour
  closeAssets(): Promise<void>;
  // Tasks 6 to 8 add: exportWav, createPlayer, createRecorder
}
function createEngineClient(registry?): EngineClient;
function checkEnvironment(): { supported: true } | { supported: false; reason: "old-browser" | "no-storage" };
```

Audio files are headerless interleaved float32 in the private file system, one per asset. `AssetWriter` averages or duplicates channels to the target, resamples, builds peaks, stops at `MAX_TAKE_FRAMES`, and turns quota errors into `storage-full`. Import streams through Mediabunny in the worker; when the codec cannot be decoded there, the client falls back to `decodeAudioData`. Both check length first.

- [ ] Unit tests: an RPC call resolves, rejects with its `EngineError` code intact, reports progress and cancels; `AssetWriter` (against an in-memory file) averages stereo to mono, duplicates mono to stereo, resamples 44.1 kHz, truncates at the limit, and deletes its file when it fails (Review Focus 3).
- [ ] Browser checks for the rest live in Task 11 (Review Focus 1 and 4).
- [ ] Commit.

### Task 6: WAV export

**Files:** `web/worker/{frame-source,export-wav}.ts`, client method, tests

**Interfaces — Produces:** `RenderSession { vocal: AssetRef | null; beat: AssetRef | null; mix: MixSettings; modules: readonly PresetModule[] }` with `AssetRef { id; channels; frames }`, and `EngineClient.exportWav(session, mode: "mix" | "vocal", options?): Promise<{ file: File; clipped: boolean }>`.

- [ ] Tests on `exportWav` with in-memory files: header frame count matches the data; output equals input for a mono 24-bit source; `clipped` is set when the mix exceeds full scale; cancelling removes the partial file.
- [ ] Implement in 16,384-frame steps that yield to the event loop between steps, so cancel and progress work. The previous export file is removed when a new one starts.
- [ ] Commit.

### Task 7: Preview player

**Files:** `web/player.ts`, `web/worklets/player.worklet.js`, `web/worker/preview-stream.ts`, tests for the worklet and stream

**Interfaces — Produces:** `EngineClient.createPlayer(): Player`

```ts
interface Player {
  play(session: RenderSession, fromFrame: number): Promise<void>;
  pause(): number;                              // returns the frame it stopped at
  update(session: RenderSession): void;         // mix, params and bypass, heard within the lead time
  readonly position: number; readonly playing: boolean;
  onEnded(listener: () => void): () => void;
  dispose(): Promise<void>;
}
```

The stream keeps 200 ms rendered ahead of the worklet. The worklet places chunks by position against the context clock, so a late chunk leaves a gap and never shifts what follows. If the context is not 48 kHz, the stream resamples. `update` that needs a rebuild restarts the stream at the current position.

- [ ] Worklet tests with stubbed globals: plays queued chunks sample-exact; starts on the requested context frame; leaves silence for a missing chunk and stays on the clock; reports the end once.
- [ ] Stream tests: never renders more than the lead ahead; a newer `play` cancels an older one still preparing (Review Focus 5).
- [ ] Commit.

### Task 8: Recorder

**Files:** `web/recorder.ts`, `web/worklets/capture.worklet.js`, `web/worker/capture-take.ts`, tests for the worklet and latency choice

**Interfaces — Produces:** `EngineClient.createRecorder(): Recorder`

```ts
interface Recorder {
  open(): Promise<void>;                         // permission, then the level meter runs
  start(options: { assetId: string; beat: { asset: AssetRef; gainDb: number } | null }): Promise<Take>;   // resolves when the take is saved
  stop(): void;
  onLevel(listener: (peak: number) => void): () => void;
  readonly elapsedSeconds: number;
  close(): Promise<void>;                        // stops the microphone and closes its context
}
interface Take { asset: AudioAsset; vocalOffsetFrames: number; reason: "stopped" | "limit" | "mic-lost" | "storage-full" }
```

`getUserMedia` asks for echo cancellation, noise suppression and auto gain off, one channel. The recorder's own `AudioContext` is created after permission, at the device's rate. The beat player and the capture worklet start on the same context frame, so the offset is just the output and input delay. Where the browser reports none: 0.02 s in, and `baseLatency` out. The beat is buffered 1 s ahead. The file is flushed every second. A screen wake lock is held while recording.

- [ ] Capture worklet tests: starts on the exact frame; averages channels; keeps time with silence when the input drops out; stops at the limit; sends the final partial chunk.
- [ ] Take tests: a storage failure part-way still returns what was written, with reason `storage-full` (Review Focus 3); a track that ends returns `mic-lost` with the audio (Review Focus 2).
- [ ] Commit.

### Task 9: Project model and studio store

**Files:** `apps/web/src/features/projects/{project,project-repository}.ts`, `apps/web/src/features/studio/{studio-store,error-messages,format}.ts`, tests

**Interfaces — Produces:**

```ts
interface Project { id; name; createdAt; updatedAt; vocal: AudioAsset | null; beat: (AudioAsset & { name: string }) | null;
  vocalOffsetFrames: number; nudgeMs: number; beatGainDb: number; beatMuted: boolean; presetId: string;
  pendingTake: { assetId: string; vocalOffsetFrames: number } | null }
interface ProjectRepository { list(): Promise<ProjectSummary[]>; get(id): Promise<Project | null>; save(project): Promise<void>; remove(id): Promise<void> }
function createStudioStore(deps: { engine: EngineClient; projects: ProjectRepository; deviceSettings: DeviceSettings }): StoreApi<StudioState>;
```

`StudioState.phase` is one of `idle | loading | importing | preparing | countdown | recording | saving | exporting`. Actions are ignored when the phase does not allow them. A blank studio creates its project on the first audio. `pendingTake` is saved before recording starts and cleared after the take is saved; the old take is deleted last.

- [ ] Tests with fake dependencies: first upload creates and saves a project; a retake deletes the old asset only after the save succeeds; a failed save keeps the old take; opening with `pendingTake` and no vocal recovers it; with both, the state asks which to keep, and either answer deletes the other; double Record starts once (Review Focus 5); `mic-lost` saves the take and shows its message; a new take starts from the device's last nudge; every `EngineErrorCode` has a message.
- [ ] Commit.

### Task 10: Studio UI

**Files:** `apps/web/src/app/*`, `apps/web/src/components/ui/*`, `apps/web/src/features/**/*.tsx`

**Interfaces — Consumes:** Task 9's store. Accessible names the tests rely on: buttons "Record", "Stop", "Upload vocal", "Add beat", "Play", "Pause", "Back to start", "Export WAV"; sliders "Nudge vocal", "Beat level"; switch "Mute beat"; region "Waveform".

- [ ] Build the screens in the spec: landing, projects, studio. The waveform is drawn on a canvas from stored peaks, because our engine already owns decoding and playback; click, drag or arrow keys seek.
- [ ] Dialogs: headphones, replace take, keep which take, delete project, export choice. Every error code shows its message in place, including `asset-busy`: "This project is open in another tab. Close it there, then try again." (Review Focus 1)
- [ ] Check at 360 px and 1,280 px wide, by keyboard only, and with reduced motion. Look at screenshots.
- [ ] Commit.

### Task 11: Browser tests

**Files:** `apps/web/playwright.config.ts`, `apps/web/e2e/{helpers,import-export,recording,projects,long-take}.spec.ts`

- [ ] Upload a mono 24-bit 48 kHz WAV, export, and compare samples: identical. The same for 44.1 kHz, stereo, MP3 and M4A within tolerance (length and correlation).
- [ ] Record from Chromium's fake microphone; the export contains the tone. Record over a beat; the stored offset matches the reported delays. Simulate a 44.1 kHz context.
- [ ] End the microphone track mid-take: the take is saved with its message (Review Focus 2).
- [ ] Unusable files: a renamed text file, a zero-length WAV, a video with no sound. Each shows its message and leaves the project unchanged (Review Focus 4).
- [ ] Reload and reopen; kill the page mid-recording and recover; same project in two tabs (Review Focus 1); mash Play and seek (Review Focus 5).
- [ ] A 10-minute vocal and beat export raises the renderer process's memory by less than 150 MB (it would be about 575 MB unstreamed).
- [ ] No request leaves the app's origin during any test.
- [ ] Commit. Confirm CI is green on GitHub.

### Task 12: Pitch spike and phone checklist

**Files:** `docs/spikes/2026-12-28-pitch-shifting.md`, `docs/testing/phone-checklist.md`

- [ ] In the scratch folder, not the repo: run Signalsmith Stretch and a small pitch-synchronous shifter on synthesised sung notes. Measure time to settle after a snap, pitch error, formant shift and render speed. Produce WAV samples.
- [ ] Write up numbers and a recommendation; send the samples to the founder.
- [ ] Write the phone checklist: ten numbered steps for Android Chrome and iOS Safari, each with what should happen.
- [ ] Commit.
