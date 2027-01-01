# API Services - Feature Services

**Location:** `src/main/services/`. Feature-specific: git (worker), multi-instance, media capture, transcription, audio extraction, file import, document and image export, open in default browser. Core services (Terminal, File, Settings, Watchers): see [api-services.md](./api-services.md).

---

## GitStatusService

**File:** `src/main/services/GitStatusService.ts`

Orchestrates git status retrieval via worker thread, keeping the main Electron thread responsive.

### Key features
- VS Code-style status indicators (M/U/D/A/!)
- Folder status propagation
- Delegates all computation to `IGitStatusWorker` (worker thread)
- Per-project operation queuing (prevents concurrent worker calls per project; different projects can query in parallel)
- Circuit breaker integration – disables worker after repeated crashes
- Strategy – always requests native git; the worker falls back to isomorphic-git only when no git binary is found, the binary fails to start (ENOENT/EACCES), or native git fails transiently three times in a row
- Timing instrumentation with structured logging
- Per-call fresh cache for isomorphic-git (no persistent state in worker)
- Hardened native git (`src/main/utils/hardenedGit.ts`, shared with the HTML preview's ignore check): started from `os.tmpdir()` with `-C <root>`, an environment allowlist instead of the full process environment (it also sets `GIT_NO_LAZY_FETCH`, so git never fetches missing objects), and config overrides that turn off hooks, `core.fsmonitor` and every `filter.<name>` driver the repo declares. A partial clone (promisor remote), or a config that cannot be inspected, never runs native git: the worker falls back to isomorphic-git

### Known limitations
- Global `.gitignore` not supported when the isomorphic-git fallback runs (isomorphic-git limitation); native git honours it

---

## GitStatusWorkerAdapter

**File:** `src/main/services/GitStatusWorkerAdapter.ts`

Implements `IGitStatusWorker` by spawning a `worker_threads` Worker running `git-status.worker.ts`.

### Key features
- Spawns and manages a `worker_threads` Worker for off-main-thread git status computation
- Message-based request/response protocol with the worker script
- Worker lifecycle management (spawn, terminate, restart)

### Related files
- `src/main/interfaces/IGitStatusWorker.ts` – Worker adapter interface
- `src/main/services/workers/git-status.worker.ts` – Worker thread script (runs isomorphic-git `statusMatrix()` or native `git status --porcelain`)

### Native git binary resolution

`git-status.worker.ts` resolves the native git binary through `resolveGitBinary()` in `src/main/utils/hardenedGit.ts`: a platform-aware allowlist first, then the absolute finder (`%SystemRoot%\System32\where.exe` on Windows, `/usr/bin/which` elsewhere), accepting only an absolute hit. On Windows, `fs.access(X_OK)` is existence-only (no POSIX execute-bit), so each allowlist candidate is additionally verified via a `git --version` liveness probe to reject truncated or renamed files. POSIX retains full `X_OK` semantics and skips the liveness probe.

**Windows probe order (#160):** `C:\Program Files\Git\cmd\git.exe` → `…\bin\git.exe` → `C:\Program Files (x86)\Git\cmd\git.exe` → `…\bin\git.exe` → `C:\ProgramData\chocolatey\bin\git.exe` → `%USERPROFILE%\scoop\apps\git\current\cmd\git.exe`.

**POSIX probe order:** `/usr/bin/git` → `/usr/local/bin/git` → `/opt/homebrew/bin/git`.

---

## GitStatusCircuitBreaker

**File:** `src/main/services/GitStatusCircuitBreaker.ts`

Per-project circuit breaker preventing cascading failures when the git status worker crashes repeatedly.

### Key features
- Tracks failures per project path
- Opens circuit after 3 crashes within 60 seconds
- Half-open state after 5 minutes (allows a single probe request)
- Resets on success

### Public methods
- `isOpen(projectPath: string): boolean` – Check if circuit is open for a project (transitions to half-open once the reset period has elapsed)
- `recordCrash(projectPath: string): void` – Record a worker crash
- `recordSuccess(projectPath: string): void` – Reset failure count on success
- `reset(projectPath?: string): void` – Manually reset one circuit, or all when the argument is omitted
- `dispose(): void` – Release internal state on shutdown

---

## GitWatcherService

**File:** `src/main/services/GitWatcherService.ts`

Real-time git state watching via chokidar. Monitors `.git/index`, `HEAD`, `refs/heads/`, `FETCH_HEAD`, and `stash`.

See [File Watching – GitWatcherService](./file-watching/README.md#gitwatcherservice-git-state-watching---v063) for full architecture, watched paths, and IPC channels.

### Key Methods
- `cleanupForWebContentsId(id)` – Called on window close to prevent stale watchers (#106)
- `getLastEventTimestamp()` – Used by GitPollingService for hybrid coordination
- `isWatching()` – Reports active watcher status

### Related files
- `src/main/services/watcher/RepoPresenceWatcher.ts` – Watches the `.git` path itself so `git init` / `git clone` (or deleting `.git`) flips git decorations on and off without reopening the project. Debounces the write flurry that follows `git init` into a single transition callback, re-derives the transition kind from disk before firing, and gets bounded exponential-backoff restart on chokidar errors. Drives `GitWatcherService.onRepoTransition(projectPath, kind)`.

---

## GitPollingService

**File:** `src/main/services/GitPollingService.ts`

Polling-based fallback for git status detection on network/cloud drives where file watching is unreliable.

See [File Watching – GitPollingService](./file-watching/README.md#gitpollingservice-hybrid-polling-fallback---v063) for full architecture, polling strategy, and configuration.

### Key Methods
- `cleanupForWebContentsId(id)` – Called on window close to stop polling (#106)
- `setWatcherCoordination(timestampProvider: TimestampProvider, watchingProvider: WatchingStatusProvider): void` – DIP pattern for hybrid coordination with GitWatcherService. `TimestampProvider = () => number | null`, `WatchingStatusProvider = () => boolean`

---

## ProjectLockService

**File:** `src/main/services/ProjectLockService.ts`

File-based project locking for multi-instance support.

### Key Features
- Multiple independent Erfana instances can run simultaneously
- File-based locks in `<userData>/locks/` (Electron's `app.getPath('userData')`; SHA-256 hashed filenames)
- Atomic lock creation with O_EXCL flag (prevents race conditions)
- Hybrid stale detection: PID check (same host) + 60-min timeout (cross-host)
- Focus request polling for cross-instance window coordination
- Graceful degradation when lock acquisition fails

### Public Methods

#### `acquireLock(projectPath: string): Promise<LockResult>`
Attempt to acquire lock for a project.

**Returns:** a discriminated union on `status` (`src/shared/ipc/project-lock-schema.ts`) – each variant carries only its own fields:
- `{ status: 'acquired', lockPath: string }`
- `{ status: 'already_locked', holderPid: number, holderHostname: string }`
- `{ status: 'error', message: string }`

#### `releaseLock(projectPath: string): Promise<void>`
Release lock for a project.

#### `checkLock(projectPath: string): Promise<LockStatus>`
Check lock status without acquiring.

**Returns:** a discriminated union on `status`:
- `{ status: 'unlocked' }`
- `{ status: 'locked_by_self', lockPath: string }`
- `{ status: 'locked_by_other', holderPid: number, holderHostname: string }`
- `{ status: 'error', message: string }`

#### `requestFocus(projectPath: string): Promise<boolean>`
Request focus from the lock holder (triggers window focus via polling).

#### `cleanupStaleLocks(): Promise<number>`
Cleanup stale locks from dead processes or timed-out network locks.

#### Also public
- `getLocksDirectory(): string` – Resolved `<userData>/locks/` path
- `computeLockHash(projectPath: string): Promise<string>` – SHA-256 lock filename derivation
- `dispose(): Promise<void>` – Stop heartbeats/polling and release held locks on shutdown

### Collaborating modules
- `src/main/services/LockHeartbeat.ts` – Polling timer, heartbeat write, and `powerMonitor` integration, extracted from `ProjectLockService` (D2b) and injected. The holder rewrites its lock with a fresh heartbeat every `HEARTBEAT_INTERVAL_MS` (5 s); focus-request polling runs at `POLL_INTERVAL_MS` (500 ms). Heartbeat writes go through `atomicWriteJSON` and are HMAC-signed (`signLock`). `stop()` allows no later write and waits for a running one, so a release never brings the lock file back; `ProjectLockService` runs the opens and releases of one lock file one after the other.
- `src/main/services/LockStalenessPolicy.ts` – The stale-lock decision, injected as `createLockStalenessPolicy({ clock, liveness, currentHostname })`. Same-host: PID liveness plus heartbeat freshness (`HEARTBEAT_STALE_MS`, 30 s). Cross-host: timestamp age against `STALE_TIMEOUT_MS` (60 min) plus `CLOCK_SKEW_BUFFER_MS` (15 min). Unparseable timestamps count as stale.

---

## ScreenshotService

**File:** `src/main/services/ScreenshotService.ts`

Thin dispatcher over an `IScreenshotCapturer` strategy: `MacScreenshotCapturer` on `darwin` (native `/usr/sbin/screencapture`), `DesktopCapturerScreenshotCapturer` on `win32` (Electron's `desktopCapturer.getSources()` + `nativeImage` + an in-app `ScreenshotOverlayWindow` for area mode), `PortalScreenshotCapturer` on `linux` under Wayland (the desktop's own screenshot portal) and `DesktopCapturerScreenshotCapturer` on `linux` under X11, and `UnsupportedCapturer` on every other platform — the sentinel fails every capture with `SCREENSHOT_NOT_SUPPORTED` and reports `supported: false`.

The capturer is **injected** into the constructor; platform routing lives in the exported factory pair, which is also the DI seam the tests use:

```typescript
export function pickCapturer(platform: NodeJS.Platform, env: SessionEnv = process.env): IScreenshotCapturer
export function createScreenshotService(
  capturer?: IScreenshotCapturer,
  platform: NodeJS.Platform = process.platform
): IScreenshotService
```

Production calls `createScreenshotService()` and lets it pick; tests pass a stub capturer (and optionally a fake platform) without mocking `process`. This replaced a module-eval singleton that froze the platform choice at import time (#164 F[8]).

### Key features
- Three capture modes — screen, window, area — on macOS, Windows (#164) and Linux
- Multi-monitor support via `screen.getAllDisplays()` and `display_id` matching
- Captures saved to OS temp directory as PNG (`erfana-screenshot-{timestamp}.png`), on Linux inside `erfana-<uid>` there, a folder only this user can open (`src/main/utils/privateTempDir.ts`)
- Native screencapture: 30 s timeout; cross-platform overlay: 60 s timeout, the Linux screenshot portal too
- Window picker dialog (`WindowPickerDialog`) on Windows and Linux X11; native picker on macOS and Linux Wayland

### Public methods

#### `getDisplays(): DisplayInfo[]`
Synchronous list of displays for the multi-monitor picker. Same shape on both backends.

#### `getCapabilities(): ScreenshotCapabilities`
Delegates straight to the capturer, so platform routing stays in the factory (#164 round-2 F#6). Returns `{ supported: boolean; hasNativeWindowPicker: boolean; areaCaptureMode: 'native' | 'overlay' | 'unsupported' }`. The renderer hook calls this on mount instead of branching on `getPlatform()`.

#### `getScreenRecordingPermission(): ScreenRecordingPermission`
Advisory macOS Screen Recording (TCC) status, mirrored from Electron `systemPreferences.getMediaAccessStatus('screen')`; one of `'granted' | 'denied' | 'not-determined' | 'restricted' | 'unknown'`. Non-macOS platforms always report `'unknown'`. **Advisory only** — the screen-permission dialog flow uses it to enrich the failure path, never to gate a capture, because a stale in-process read (Electron #36722) must not block a user who has already granted access.

#### `enumerateWindows(options?: EnumerateWindowsRequest): Promise<EnumerateWindowsResponse>`
List capturable windows for the in-app picker. The response is a discriminated union on `availability`:
- `{ availability: 'enumerable', sources: WindowSource[], truncated: boolean }` — Windows and Linux X11; the service applies the `maxSources` cap (default `WINDOW_PICKER.MAX_SOURCES`) and the `includeThumbnails` opt-out on top of the capturer's raw list
- `{ availability: 'native-picker', sources: [], truncated: false }` — macOS (`screencapture -iw`) and Linux Wayland (the portal); the system runs its own picker, so the in-app dialog stays hidden
- `{ availability: 'unsupported', sources: [], truncated: false }` — capturer reports `supported: false`

Pagination, the thumbnail opt-out, and the availability discriminator are service-layer policy; capturers only implement `enumerateWindowsRaw()` (#164 round-2 F#8).

#### `capture(request: ScreenshotCaptureRequest): Promise<ScreenshotCaptureResponse>`
Delegates to `capturer.capture(request)`. The request is a discriminated union on `mode`, so the type system — not a runtime check — guarantees each mode's arguments (#164 round-2 D4):
- `{ mode: 'screen', displayId?: number }` — primary display when `displayId` is omitted
- `{ mode: 'window', windowId: string }` — `DesktopCapturerSource.id` from the in-app picker; required
- `{ mode: 'window-native' }` — no arguments; the OS picker selects the window
- `{ mode: 'area' }` — no arguments

All four variants are `.strict()`, so unknown keys fail validation rather than being silently stripped.

### Capturer modules

- `src/main/services/screenshot/types.ts` — the `IScreenshotCapturer` interface, with exactly three members: `getCapabilities()`, `enumerateWindowsRaw()`, and `capture(request)`. The earlier three-method capture surface (`captureScreen` / `captureWindow` / `captureArea`) was **deliberately removed**: its argument requirements differed per platform (macOS ignored `windowId`, Windows required it), which the lens review flagged as an ISP/OCP violation (F[10]). Collapsing to one `capture(request)` that switches on the union's `mode` makes the contract enforceable by TypeScript. See the file's header comment for the full rationale.
- `src/main/services/screenshot/MacScreenshotCapturer.ts`
- `src/main/services/screenshot/DesktopCapturerScreenshotCapturer.ts`
- `src/main/services/screenshot/PortalScreenshotCapturer.ts` — Linux under Wayland, through the desktop's screenshot portal (`screenshot/portal/`: a small D-Bus client, no dependency). An X11 session uses `DesktopCapturerScreenshotCapturer`
- `src/main/services/screenshot/ScreenshotOverlayWindow.ts` — area-select BrowserWindow lifecycle
- `src/main/services/screenshot/sharedHelpers.ts` — temp-file generation, file-exists, display resolution
- `src/renderer/src/components/Screenshot/ScreenshotOverlay.tsx` — the overlay's drag-to-select renderer (mounted via hash route in `src/renderer/src/main.tsx`)

---

## CameraService

**File:** `src/main/services/CameraService.ts`

Saves camera photos captured from the renderer process to the filesystem.

### Key features
- JPEG photo saving to OS temp directory with timestamped filenames
- Base64 data URL validation (`data:image/jpeg;base64,` prefix required), 20MB size limit
- `save(dataUrl, timestamp?): Promise<{ filePath?, error?, errorCode? }>` — **all three fields optional**; success sets only `filePath`, failure sets only `error` + `errorCode`. There is no `success` flag on the service result
- The IPC layer reshapes this: `src/main/ipc/camera-handlers.ts` returns `{ success, filePath?, error?, errorCode? }`, which is what the renderer actually sees
- Filenames are formatted from a **local date**, not epoch ms: `erfana-camera-YYYY-MM-DD-HHMMSS.jpg` (`CAMERA.TEMP_PREFIX` + `CAMERA.FILE_EXTENSION`)
- Error codes: `CAMERA_INVALID_DATA`, `CAMERA_SAVE_FAILED`

---

## ExternalFileService

**File:** `src/main/services/ExternalFileService.ts`

Handles external file operations for Spec #012 (external file drop to project tree).

### Key Features
- Security validation (symlinks, project boundary, special files)
- Path traversal protection (sanitizes dangerous patterns from filenames)
- Copy, move and batch move from external locations into the project
- **A move asks first** (v0.22.0): the original is deleted only after the user answers Move in a native box, modal to the window that owns the project (`ExternalMoveConfirmer.ts`). The box names each file and its folder (home-relative), never a full path; at most ten files per box, and a batch's boxes are one decision – Cancel, or a box that cannot be shown, moves none of them. After the answer the source and target are checked again, and the original is removed only if it is still the entry the box showed
- Files picked in the Add files dialog are recorded per window with their on-disk identity (`ExternalSourceGrants.ts`), so a move can name the whole pick in one box. A record is used once, lapses after ten minutes (`SOURCE_GRANT_TTL_MS`) and is not consent on its own
- A symbolic link can be copied but not moved; a source already inside the project is refused (move it from the project tree)
- Conflict resolution (replace or auto-number)

### Public Methods

The target folder is checked against the open project in the IPC handler (`registerConfinedHandle`) and arrives as an `ExternalTarget` `{ real, requested }`: the service writes into `real` and answers with paths built from `requested`. There is no project-root parameter.

#### `validateExternalFile(sourcePath: string): Promise<ExternalFileValidateResponse>`
Validate file before copy/move.

**Returns:** `{ valid, isSymlink, isDirectory, exists, isRegularFile, error?, errorCode? }`

#### `copyFromExternal(sourcePath, target: ExternalTarget, conflictResolution?): Promise<ExternalFileCopyResponse>`
Copy external file into project. Validates first, then delegates the copy to `FileService`.

#### `moveFromExternal(sourcePath, target: ExternalTarget, senderId, conflictResolution?, recheckTarget?, decided?): Promise<ExternalFileMoveResponse>`
Move one external file: validate, ask (`senderId` names the window the box is modal to), check again (`recheckTarget` answers `false` when the target no longer resolves the same), copy, then delete the source.

#### `moveBatchFromExternal(items, target: ExternalTarget, senderId, recheckTarget?): Promise<ExternalFileMoveResponse[]>`
Move up to 100 files (`EXTERNAL_MOVE_BATCH_MAX`, `src/shared/ipc/external-file-limits.ts`) after one decision; one result per item, in order. Backs `file:moveBatchFromExternal`.

`ConflictResolution` is the zod enum `'replace' | 'keepBoth'` (optional).
Copy and move return `{ success: boolean, path?: string, isSymlink?: boolean, error?: string, errorCode?: string }`. The refusal codes are tabled in [Error codes § External file drop](./error-codes.md#external-file-drop-14-codes).

The request shapes live in the IPC layer – `ExternalFileCopyRequestSchema`, `ExternalFileMoveRequestSchema` and `ExternalFileMoveBatchRequestSchema` in `src/shared/ipc/external-file-schema.ts`.

### Security validations
Path traversal rejection, symlink detection, system directory blocking, project boundary enforcement, special file rejection (devices, pipes, sockets).

### Related Files
- `src/main/ipc/external-file-handlers.ts` - IPC handlers
- `src/main/services/ExternalMoveConfirmer.ts`, `src/main/services/ExternalSourceGrants.ts` - the move box and the dialog-pick record
- `src/shared/ipc/external-file-schema.ts` - Zod schemas
- `src/renderer/src/hooks/useExternalFileDrop.ts` - UI hook

---

## TranscriptionService

**File:** `src/main/services/TranscriptionService.ts`

Audio-to-text transcription using the OpenAI API. Handles chunking for long files, retry with exponential backoff, progress reporting, and temp file cleanup.

### Key Features
- GPT-4o-transcribe primary model, Whisper-1 fallback on 404
- File chunking for files >8 minutes (480s boundary, 0.5s overlap)
- Exponential backoff retry (max 3 attempts, 1s–30s delay)
- AbortSignal cancellation support
- Temp file cleanup in finally blocks
- Native fetch() for API calls (no openai npm package)

### Public Methods

#### `transcribe(filePath, language, onProgress, signal?): Promise<TranscriptionResult>`
Transcribe audio to text. Accepts MP3/WAV/M4A/OGG/FLAC, language code or `'auto'`, progress callback, optional AbortSignal. Returns `{ success, transcript?, duration?, language?, error?, errorCode? }`.

### Related Files
- `src/main/ipc/transcription-handlers.ts` – IPC handlers (import, cancel, validate, API key CRUD)
- `src/shared/ipc/transcription-schema.ts` – Zod schemas and TypeScript types
- `src/shared/ipc/transcription-channels.ts` – IPC channel name constants
- `src/renderer/src/stores/useTranscriptionStore.ts` – Zustand store for dialog state
- `src/renderer/src/components/Transcription/TranscriptionDialog.tsx` – Dialog UI
- `src/main/services/import/converters/AudioConverter.ts` – Import pipeline converter

---

## WhisperModelManager

**File:** `src/main/services/WhisperModelManager.ts`. **Pinned spec:** `src/main/services/whisper-assets.ts`. **Trust-chain pubkeys:** `src/main/services/whisper-pubkeys.ts`.

Manages whisper.cpp binary + GGML models under `{userData}/whisper/`. Ships on **macOS universal + Windows x64** (Phase 4, issue #165). Phase 4 replaces the broken ggml-org URL dependency with self-hosted signed releases (`whisper-build-<label>-erfana<N>` tags on `qodeca/erfana`, marked pre-release).

### 9-step install flow (`ensureBinary()`)
1. Fetch `manifest.json` + `.minisig` via `secureDownloader` (hostname allowlist + 64 KB cap).
2. Verify signature with `verifyManifest` — dual-pubkey trust (primary CI + offline rotation; accept either).
3. **Downgrade block**: `manifest.revisionIndex ≥ max(MIN_REVISION_INDEX, persisted lastSeenRevision)` → `WHISPER_DOWNGRADE_BLOCKED` (replay defense).
4. **Source-drift guard**: manifest per-platform SHA must match source pin in `whisper-assets.ts` → `WHISPER_SOURCE_PIN_DRIFT`.
5. Download archive via `secureDownloader` with streaming SHA-256 verify.
6. Extract via `zipArchive.unzip` (Windows) / `tarArchive.untarGz` (macOS).
7. Strip MOTW (`:Zone.Identifier` NTFS ADS) / `com.apple.quarantine` xattr.
8. Re-hash every pinned file (main + sidecars) → `WHISPER_BINARY_TAMPERED` on mismatch. Streaming via `createReadStream.pipe(createHash)`.
9. Write `.schema-version` + `.last-seen-revision` (monotonic) sentinels; legacy-cruft migration wipes pre-0.9.4 `bin/` once on sentinel mismatch.

### Public methods
- `ensureBinary({onProgress?, signal?})` / `ensureModel(model, {onProgress?, signal?})` — download if missing.
- `isBinaryInstalled()` / `isModelInstalled(model)` — **include streaming SHA re-verify** (not just `access(R_OK)`); drift triggers redownload.
- `verifyInstalledBinary(): Promise<VerifiedBinary>` — TOCTOU close re-hash called by `LocalWhisperService` pre-spawn. Returns `{ spec, mainSha, revisionIndex }` for forensic-log correlation.
- `listInstalledModels()` / `getModelInfo(model)` / `deleteModel(model)` / `getModelPath(model)` / `getBinaryPath()` / `getWhisperDir()`.

### Error codes (granular, Phase 4 B5a)
`WHISPER_MANIFEST_INVALID` (sig-verify / JSON parse), `WHISPER_DOWNGRADE_BLOCKED`, `WHISPER_SOURCE_PIN_DRIFT`, `WHISPER_BINARY_TAMPERED`, `WHISPER_UNSUPPORTED_PLATFORM`, `WHISPER_BINARY_DOWNLOAD_FAILED` (generic network / extraction).

---

## LocalWhisperService

**File:** `src/main/services/LocalWhisperService.ts`

Local audio transcription via whisper.cpp child process. Offline, no API dependencies. Phase 4 hardening adds pre-flight CPU probe, argv validation, TOCTOU close, DLL-sideload mitigation, and forensic spawn-log.

### `transcribe()` flow
1. **Pre-flight CPU probe** via `checkCpuSupport()` — rejects pre-SSE4.2 CPUs (Core 2, Pentium 4/D/III/M, Phenom, Athlon 64/II, etc.) with `WHISPER_CPU_UNSUPPORTED` before any download. Cached per-process.
2. **Argv hardening** via `validateAudioPath()` — rejects UNC paths, Windows reserved device names (CON/PRN/AUX/NUL/COM1-9/LPT1-9), NTFS ADS colons in basenames; canonicalises via `fs.realpath`. Throws `WHISPER_INVALID_PATH`.
3. `ensureBinary()` + `ensureModel()`.
4. Convert non-WAV input to 16 kHz mono PCM via ffmpeg.
5. Chunk files >8 min (`CHUNK_BOUNDARY_SECONDS=480`) with 0.5s overlap.
6. For each chunk, `runWhisper()` does:
   - Pre-spawn `modelManager.verifyInstalledBinary()` — TOCTOU close.
   - Emit `logger.info('Whisper spawn', { spawnedPath, computedSha, signatureValid, manifestRevision, binaryVersion })`.
   - On Windows, `cwd: dirname(binaryPath)` (DLL sideload mitigation; harmless on macOS).
   - SIGILL / STATUS_ILLEGAL_INSTRUCTION (0xC000001D / 132) → `WHISPER_CPU_UNSUPPORTED`.
   - Post-close cleanup of orphan `${audioPath}.txt` on any non-success exit (Windows `TerminateProcess` leaves partial output).

### Exports (beyond the service class)
- `validateAudioPath(filePath)` returns canonical realpath; `checkCpuSupport()` returns `{ok} | {ok:false, reason}` memoised; `__resetCpuProbeForTests()` test hook.

### Public method
`transcribe({ filePath, language, model, signal?, onProgress? }): Promise<TranscriptionResult>` — returns `{ success, transcript?, duration?, language?, error?, errorCode? }`.

### Related files
- `WhisperModelManager.ts` (install + verify), `transcription-handlers.ts` (backend routing), `whisper-assets.ts` (pinned release), `whisper-pubkeys.ts` (trust keys).
- Main-process utilities: `zipArchive`, `tarArchive`, `secureDownloader`, `verifyManifest` in `src/main/utils/` — see [Build – whisper-binaries runbook](./build/whisper-binaries.md) for the CI side.

---

## ApiKeyService

**File:** `src/main/services/ApiKeyService.ts`

Manages API key encryption/decryption using Electron's safeStorage API. Service-agnostic design supports multiple API providers.

### Key Features
- Platform-native encryption via `safeStorage.encryptStringAsync()`
- **Never writes plaintext** (v0.22.0): when the system cannot encrypt, or on Linux when no keyring runs (seen from the encrypted data, not from the backend's name: `src/main/utils/linuxKeyring.ts`), `storeKey` throws `ApiKeyEncryptionUnavailableError` and the Settings screen says the key was not saved. A plaintext key file left by an older version is still read
- Keys stored as binary files in `~/.erfana/{serviceName}-api-key.enc`
- Path traversal protection (validates service name format: `[a-z0-9-]+`)
- In-memory cache for `hasKey()` checks
- Directory created with `0o700`, key files with `0o600` permissions
- Never logs API key values

### Public Methods
- `storeKey(serviceName, key)` – Encrypt and store an API key
- `getKey(serviceName)` – Retrieve decrypted key (returns `null` if not found)
- `hasKey(serviceName)` – Check existence (in-memory cache)
- `clearKey(serviceName)` – Remove a stored key
- `initializeCache(serviceNames)` – Populate `hasKey()` cache from filesystem (call after app ready)

---

## AudioMetadataService

**File:** `src/main/services/AudioMetadataService.ts`

Lightweight audio file metadata extraction using the `music-metadata` npm package. Pure JavaScript – no native dependencies (no ffmpeg required).

### Key Features
- Supports MP3 (ID3v1/v2, MPEG frames), WAV (RIFF/PCM), M4A (MP4 container), OGG, FLAC
- Duration, bitrate, sample rate, channel count extraction
- Audio validation for transcription (existence, extension, parsability)

### Public methods
- `getDuration(filePath)` – Audio duration in seconds
- `getFormat(filePath)` – Format info (`{ extension, mimeType, bitrate?, sampleRate?, channels? }`)
- `validate(filePath)` – Validate for transcription (exists, supported extension, parsable, duration determinable)

**Returns:** `{ valid, error?, errorCode?, format?, durationSeconds?, sizeInMB }`

---

## AudioExtractionService

**File:** `src/main/services/AudioExtractionService.ts`

Extracts audio tracks from video files using ffmpeg for transcription pipeline input. Uses fluent-ffmpeg with ffmpeg-static and ffprobe-static for zero-config binary resolution.

### Key Features
- Supports MP4, MOV, AVI, MKV, WebM, FLV, WMV video formats
- Audio extraction to temporary MP3 files for transcription
- Video metadata extraction (resolution, codecs, duration)
- Audio stream detection before extraction attempt
- Progress reporting via callback
- AbortSignal cancellation support
- Automatic temp file cleanup

### Public Methods
- `isAvailable(): boolean` – Check if ffmpeg binaries are available
- `hasAudioStream(filePath): Promise<boolean>` – Check if video contains an audio track
- `extractAudio(filePath, onProgress?, signal?): Promise<ExtractionResult>` – Extract audio to temp MP3. `ExtractionResult` is `{ audioPath: string; durationSeconds: number }` — **success-only**; there are no `error` / `errorCode` fields, failures **throw** (e.g. `Error('ffmpeg is not available')` when `isAvailable()` is false)
- `extractAudioSegments(filePath, segmentSeconds?, onProgress?, signal?): Promise<SegmentedExtractionResult>` – Frame-aligned MP3 chunks for long videos, avoiding the corrupt-audio problem of byte-stream slicing
- `getVideoMetadata(filePath): Promise<VideoMetadata>` – Returns `{ durationSeconds: number; resolution?: string; videoCodec?: string; audioCodec?: string }`. Only `durationSeconds` is required; **there is no `fileSize` field**
- `cleanupTempFile(filePath)` / `cleanupTempFiles(filePaths)` – Remove temporary extracted audio files

### Error Codes

`AudioExtractionService` itself emits **no** `ErrorCode` values — it throws plain errors and lets callers classify. The `VIDEO_*` codes are emitted by its consumers:

| Code | Emitted by |
|---|---|
| `VIDEO_FFMPEG_UNAVAILABLE` | `src/main/ipc/transcription-handlers.ts`, `src/main/services/import/converters/VideoConverter.ts` |
| `VIDEO_NO_AUDIO_TRACK` | `src/main/ipc/transcription-handlers.ts`, `VideoConverter.ts` |
| `VIDEO_EXTRACTION_FAILED` | `VideoConverter.ts` |

### Related Files
- `src/main/services/import/converters/VideoConverter.ts` – Import pipeline converter
- `src/main/services/TranscriptionService.ts` – Consumes extracted audio
- `src/renderer/src/components/Transcription/TranscriptionDialog.tsx` – Video-aware dialog UI

---

## LiteParseConverter

**File:** `src/main/services/import/converters/LiteParseConverter.ts`

Document import converter for 50+ formats via `@llamaindex/liteparse` with local OCR.

### Key features
- PDF, Office (DOC/DOCX/PPT/PPTX/XLS/XLSX/ODT/ODP/ODS), and image (JPG/PNG/GIF/BMP/TIFF/WEBP) import
- Local OCR with the Tesseract engine built into LiteParse; the English language data ships with the app
- Spatial text extraction preserving document layout
- YAML frontmatter (source, format, pages, date, parser, ocr, truncated)
- Optional page screenshots to temp directory
- Two-phase extension registration: PDF and images at start-up (LiteParse reads both itself, no ImageMagick needed since #250); Office formats only once LibreOffice is `found`
- Implements `IConfigurableConverter` for per-import options via `createConfigured()`
- 60-second conversion timeout via `Promise.race` (NFR-005); 1000-page document limit (`MAX_PARSE_PAGES`)
- Blocking size cap: rejects files above `IMPORT.SIZE_HARD_LIMIT` (250 MB) with `IMPORT_EXCEEDS_SIZE_LIMIT` before parsing
- csv/tsv/svg explicitly excluded (`LITEPARSE_EXCLUDED_EXTENSIONS`)

### Public methods
- `validate(filePath)` – Delegates to `validateFileForImport()`
- `convert(filePath)` – Runs `validate()` first and bails on an invalid result (the document-import IPC path calls `convert()` directly, bypassing `ImportService` validation, so this is where the size cap is enforced), then parses the document, generates frontmatter + spatial text, and optional screenshots. Invalid-result messages come from `ERROR_MESSAGES[code]`, so a missing file and an over-size file stay distinct.
- `createConfigured(options: ImportOptions)` – Factory returning new instance with baked-in options

### ImportOptions
- `ocr?: boolean` – Enable OCR (default: true)
- `ocrLanguage?: string` – ISO 639-1 code mapped to Tesseract 639-3 via `isoToTessLang()`
- `screenshots?: boolean` – Generate page PNGs (default: false)
- `dpi?: number` – Screenshot resolution (default: 150)

### Error codes
- `IMPORT_ENCRYPTED`, `IMPORT_EMPTY`, `IMPORT_PAGE_LIMIT_EXCEEDED`, `IMPORT_TIMEOUT`, `IMPORT_CONVERSION_FAILED`

### IPC layer (#133)
- Channels: `import:document`, `import:documentCancel`, `import:getDocumentExtensions`, `import:documentProgress` (push), `import:dependenciesReady` (push)
- Schemas: `src/shared/ipc/import-schema.ts` (Zod-validated request/options/progress/result types)
- Preload: `api.import` namespace – 11 members in `src/preload/importBridge.ts` (typed as `ImportBridge`, reached through `importGateway`): `selectFile`, `validate`, `process`, `getSupportedExtensions`, `isSupported`, `documentImport`, `cancelDocument`, `getDocumentExtensions`, `toolStatus`, plus the two subscription helpers `onDocumentProgress` and `onDependenciesReady` (each returns an unsubscribe function). The five listed channels back the document-import subset (`documentImport`, `cancelDocument`, `getDocumentExtensions`, and the two push events); `toolStatus` is `import:toolStatus`
- Error code: `IMPORT_BUSY` – returned when import is already in progress

### Related files
- `src/main/services/import/` – `isoToTessLang.ts`, `extensions.ts`
- `src/renderer/src/components/DocumentImport/` – dialog and OCR language UI
- `resources/tessdata/eng.traineddata` – Pre-bundled English OCR data

---

## DependencyDetector

**File:** `src/main/services/import/DependencyDetector.ts`

Runtime detection of LibreOffice, the one optional system tool document import uses. PDF and images need nothing extra: LiteParse (pinned at 2.26.0; this was read from 2.14.7) reads images with the Rust `image` crate and OCRs them itself (its native module contains no ImageMagick strings, and png/jpg/webp/bmp/tiff/gif imported with ImageMagick off PATH – #250), so their extensions are registered at startup.

### Key features
- One resolver for detection and conversion (#250, `resolveLibreOffice` in `conversionToolGuard.ts`): it replays the lookup LiteParse's native module does – read from its 2.14.7 strings, since it takes no binary-path option. That is `which libreoffice-fresh` / `libreoffice` / `soffice` (only when `which` itself resolves), then the fixed `/Applications/LibreOffice.app/Contents/MacOS/soffice` and `.../libreoffice`, then the literal `C:\Program Files\Libreoffice\program\soffice.exe`. There is no `(x86)` fallback, because LiteParse never looks there. The result is `found` (with a path), `missing`, or `unsafe` (with the name and path that would run, and a reason: `project`, `temp`, `network`, `relative`, `unresolvable` or `ambiguous`)
- Bare-name helpers (`which`, `powershell`) are checked as Rust's `Command` starts them: on Windows `<name>.exe` only, searched in the app folder, System32 and the Windows folder before PATH. On Windows a LibreOffice name is resolved both the `which` way (PATHEXT order) and the `.exe`-only way. LibreOffice's own program folder ships `soffice.com` next to `soffice.exe`, so the two differ on a normal install: when both land in the same trusted folder the result is `found` (the `.exe`). An untrusted copy on either side, a copy on one side only, or two different folders is `unsafe` (fail closed)
- Safe lookup (`findOnPathEntries` in `src/main/utils/pathLookup.ts`): PATH is walked in-process – no lookup tool is spawned. UNC entries are never `stat`-ed, but a real spawn would search them: a UNC entry before the first local hit of a helper or LibreOffice name, or anywhere when that name has no local hit, makes the result `unsafe` (network share). Because LiteParse asks for `libreoffice-fresh` first, which is rarely installed, in practice any UNC entry on PATH while `which` is available gives `unsafe`. A hit is `unsafe` when it comes from a relative or empty PATH entry, or when its path or real path is inside the open project, the user temp folder or a shared temp folder (`/tmp`, `/private/tmp`, `/var/tmp`, `%SystemRoot%\Temp`), or when its real path cannot be resolved. At most four hits per name are examined
- `unsafe` is never run. On macOS and Linux a candidate is probed with `--version` (headless, stdio ignored, private profile, 5-second timeout, process group killed on timeout or quit) from `os.tmpdir()` with a minimal environment; one that fails the probe is `missing`. **Windows never runs LibreOffice to detect it** (#329): the resolver's file check is the answer, because `soffice.bin --version` waits for "Press Enter" and the old probe left a LibreOffice process behind after every start
- Pre-conversion guard: before each Office conversion `LiteParseConverter` runs the same resolver and refuses with `IMPORT_UNTRUSTED_TOOL` when it is `unsafe`. The message names the tool and the reason; the log line redacts the path. `untrustedToolMessage` (`src/shared/errors.ts`) is the single wording source: `import:toolStatus` and `import:dependenciesReady` carry `unsafe: { tool, reason }` (strict enums, never a path), and the Settings hint and the import refusal render the same sentence as main's refusal Not covered: a later LiteParse that changes its lookup order
- Safe working directory (`src/main/utils/safeWorkingDirectory.ts`): a packaged app moves its cwd to the install folder (Windows) or the user-data folder (created first if missing; a failure logs a warning with the path redacted), so no bare-name spawn can resolve into the folder that launched it. Development keeps the repository as cwd
- Session-level caching (single detection, concurrent calls share one promise)
- Non-blocking – never blocks app startup

### Public methods
- `detect(): Promise<DependencyStatus>` – Run detection (cached after first call)
- `clearCache(): void` – Reset cache, so the next `detect()` probes again ("Check again" via `ImportToolStatusService`, and tests)

### DependencyStatus
`{ libreOffice: 'found' | 'missing' | 'unsafe'; unsafe?: { tool, reason } | null }` (`src/main/services/import/types.ts`) – `unsafe` names the refused program and why, never its path

### Integration
- Owned by `ImportToolStatusService` (`src/main/services/import/ImportToolStatusService.ts`, #250), which keeps the converter registry in step with the result: LibreOffice `found` adds the Office extensions (`updateConverterExtensions`); `missing` or `unsafe` removes them (`removeConverterExtensions`, which hands `.rtf` back to the text converter)
- Fire-and-forget at app startup (`src/main/index.ts`, `importToolStatusService.getStatus()`) → pushes result via `import:dependenciesReady`
- `import:toolStatus` serves the cached result to Settings → Import tools; `{ recheck: true }` ("Check again") clears the cache and probes again. Rate-limited: a recheck while a probe runs joins it, and one within `DOCUMENT_IMPORT.TOOL_RECHECK_MIN_INTERVAL_MS` (3 s) of the END of the last probe returns `throttled: true` and spawns nothing
- Every applied result is broadcast to all windows as `import:dependenciesReady`; `import:selectFile` passes a macOS-only `message` saying why Office formats are left out of "All importable files" (LibreOffice missing, or in an unsafe location)

---

## ConverterRegistry

**File:** `src/main/services/import/ConverterRegistry.ts`

Central Strategy-pattern registry mapping file extensions to `IConverter` implementations. Built-in converters registered here: `LiteParseConverter`, `TextConverter`, `AudioConverter`, `VideoConverter`.

### Public methods
- `register(converter: IConverter): void`
- `getConverter(extension: string): IConverter | undefined` / `getConverterByCategory(category: FileTypeCategory): IConverter | undefined`
- `isSupported(extension: string): boolean`
- `getSupportedExtensions(): string[]` / `getExtensionsByConversionType()` / `getCategories(): FileTypeCategory[]`
- `mightBeTextFile(extension: string): boolean`
- `updateConverterExtensions(category: FileTypeCategory, extensions: string[]): void` – Two-phase registration hook called by `ImportToolStatusService` with the `DependencyDetector` result; remembers the converter an extension was taken from
- `removeConverterExtensions(category: FileTypeCategory, extensions: readonly string[]): void` – The reverse, for a tool that is no longer found (#250); never removes a converter's native extensions

Exports both the class and a shared `converterRegistry` singleton.

---

## ImportService

**File:** `src/main/services/import/ImportService.ts`

Unified import orchestrator sitting on top of `ConverterRegistry` (injected via constructor, defaulting to the shared singleton).

### Workflow
1. Get the converter for the file extension from the registry, falling back to the `text` converter when `mightBeTextFile(ext)` (otherwise `IMPORT_UNSUPPORTED_TYPE`)
2. Validate the file using that converter
3. Convert content; `converter.requiresConversion` decides whether the output takes a `.md` extension or keeps the original one
4. Write to the project's `import/` directory, auto-creating it (`IMPORT_DIR_CREATE_FAILED` on failure)
5. Return the result with the output path

Filename conflicts are resolved by auto-incrementing (`file.md`, `file (1).md`, …) via `findAvailableFileName`; names are sanitized with `sanitizeFileName`.

### Public methods
- `getConverter(filePath): IConverter | undefined` / `isSupported(filePath): boolean` / `getSupportedExtensions(): string[]`
- `validate(filePath): Promise<ValidationResult>`
- `importFile(filePath, projectPath, options?: ImportOptions): Promise<ImportResult>` – Configurable converters are re-created per import via `isConfigurableConverter` + `createConfigured()`

---

## PdfService

**File:** `src/main/services/PdfService.ts`

PDF generation from HTML content.

### Key Features
- Print-optimized PDF with A4 page size
- Vector Mermaid diagrams (not rasterized)
- Uses Electron's `webContents.printToPDF()`
- Renders in an isolated window: its own in-memory `pdf-export` partition (`pdfExportSession.ts`), installed before the window exists. A request filter admits only the temp page being loaded plus `https:` and `data:` images; every other request is refused and logged by scheme and host only. The page carries a CSP that allows no script except the built-in readiness script (by hash). Popups, navigation and permission requests are denied.
- Each step that waits on the renderer (page load, each readiness probe, `printToPDF`) has a time limit (`PDF_EXPORT.LOAD_TIMEOUT`, `READY_PROBE_TIMEOUT`, `PRINT_TIMEOUT`). On expiry the window is destroyed, `PDF_EXPORT_FAILED` is returned and the export lock is released.

### Public Methods

#### `exportToPdf(html: string, fileName: string): Promise<PdfExportResponse>`
Export HTML content to PDF. `fileName` is only a **suggested** name: the destination is chosen by the user in a native save dialog (`getSavePath`, which also runs it through `deriveSafeFilename`), so there is no output-path parameter. Rendering happens in a hidden window and the result is reported in the returned `PdfExportResponse` rather than thrown.

---

## DocxService

**File:** `src/main/services/DocxService.ts`

DOCX generation from HTML content.

### Key Features
- Word format export
- Mermaid diagrams as high-resolution PNG
- Uses the `@turbodocx/html-to-docx` npm package
- Conversion runs in a **killable `utilityProcess` child**: `HtmlToDocxConverter` (`src/main/services/HtmlToDocxConverter.ts`) strips remote images and wraps the HTML in the main process, then `DocxConvertProcessAdapter` (`src/main/services/docx/`) forks `docx-convert.process` to run `HTMLtoDOCX`, killing it on timeout. The library decodes images synchronously, so an in-thread timeout could not interrupt a hang; a separate process also caps memory against decompression bombs.
- **Remote-image SSRF strip** (`docxImageStrip.ts`, parse5): before conversion, `<img>`/`<source>` with an `http(s)`/`file:`/`ftp:`/protocol-relative `src` (or remote `srcset`) are removed; empty, `data:`, and relative sources are kept. The conversion process also refuses the network (`refuseNetwork.ts`).

### Public Methods

#### `exportToDocx(html: string, fileName: string): Promise<DocxExportResponse>`
Export HTML content to DOCX. As with PDF, `fileName` is a suggested name run through `sanitizeFilename`; the destination comes from a native save dialog. There is **no `images` parameter** anywhere in `src/main`: Mermaid diagrams are pre-converted to PNG in the renderer and arrive inlined as `<img data-mermaid-diagram="true" src="data:image/png;base64,…">` inside the HTML string. On success the response carries `removedRemoteImages` (count of remote images stripped), which the renderer surfaces as a warning toast.

---

## HTML preview (#74)

The sandboxed HTML-preview subsystem is a service *family* under `src/main/services/preview/` (WebContentsView lifecycle, `erfana-preview://` protocol handler, request/host filter, per-project allowlist store, sealed session, watch pool, PDF/find controllers; since #124 also same-tab navigation with its own Back/Forward history – `previewPageNavigator`, `previewTabHistory` – the frame guard `previewFrameGuard`, the window-edge resize hold `previewResizeHold` and keyboard focus return `previewHostFocus`; since v0.23.0 also HTML Preview comments under `services/preview/comments/` – the per-view façade `PreviewCommentService` (built by `previewLiveComments`) and the instrumentation of served pages (`commentInstrumentation`, `ElementTokenTable`); since spec 024 the parts both previews share live in `services/comments/` (see [Comments – the shared base](#comments--the-shared-base-spec-024) below) – plus the link-scan worker `PreviewLinkScanWorkerAdapter` / `previewLinkScanWorker`, which scans each loaded page for the files auto-refresh watches off the main thread), not a single service, so it is documented in its own doc rather than duplicated here. For the full write-up see [HTML preview](./html-preview/README.md); for the per-service catalogue see [`src/main/services/CLAUDE.md`](../src/main/services/CLAUDE.md) § "HTML preview (#74)". IPC surface: [IPC patterns § HTML preview](./ipc-patterns.md#html-preview-preview-handlersts-constants-in-preview-channelsts-74).

## Comments – the shared base (spec 024)

Comments in the HTML Preview and the Markdown Preview run on one base, with the parts each file type forces kept apart. Design and module map: [spec 024 architecture note 001](../specs/spec-t3-024-unified-comments/architecture/001-shared-comment-base.md); threat model: [Security § Markdown Preview comments and the `file-comment:*` channels](./security.md#markdown-preview-comments-and-the-file-comment-channels).

| Layer | Where | What it holds |
|---|---|---|
| Format core (pure) | `src/shared/comments/` | The `erfana:comment v1` format (`format`, `blocks`, `thread`, `identity`, `encoding`, `conflictMarkers`, `splice`, `reattach`, `anchorSel`), the `CommentFileKind` seam (`fileKind.ts`) and the HTML kind (`htmlKind.ts`, wrapping the parse5 parts that stay in `src/shared/htmlComments/`), and `overlayCore/` – pin layout, the select-or-pick gesture and the comment-mode state machine, pure and shared with the page preload ([ADR 0006](./adrs/0006-overlay-core-in-the-sealed-preload.md)) |
| Markdown kind | `src/shared/markdownComments/`, `src/shared/markdown/previewPipeline.ts` | Index, slots, anchor, the render check and the limits checked before any parse; one Markdown pipeline for the preview and main's render check |
| Main process | `src/main/services/comments/` | `CommentWriter` – the one disk write path for every kind – with `commentFileLock`, `commentFileAccess` and `commentPathConfine`; the kind registry `commentFileKinds`; the comment parse worker (`CommentParseWorkerAdapter`, `commentParseWorker`, `kindCommentJobs`, Markdown jobs in `markdown/`); `commentKeyStore` (main-minted draft tokens and keys); `commentUnsavedSources`; and `FileCommentService` with `fileCommentPanels` and `fileCommentWatches` for previews the renderer draws |
| IPC | `src/main/ipc/comments/` | `file-comment-handlers.ts` (the `file-comment:*` channels) and `file-comments.ts` (the composition root and per-kind Settings) – [IPC patterns § File comments](./ipc-patterns.md#file-comments-commentsfile-comment-handlersts-constants-in-file-comment-channelsts-spec-024) |
| Renderer | `src/renderer/src/components/Comments/` | The comment window, drawer, toolbar tools, identity step and every string (`commentCopy`, `commentCopyWords`); `overlay/` is the renderer overlay host – outline, pins, underlines, keyboard picker and selection button – driven by a `PreviewCommentAdapter`. The Markdown Preview's adapter and band are in `Editor/markdownComments/`; its bridge is reached only through `services/comments/fileCommentGateway.ts` |

The HTML-only parts stay where they were: `services/preview/comments/` (per-view tokens, frames, served bytes, page signals, drafts from a page token, selected words and spoken excerpts read from main's own parse), `src/preload/previewPageComments/` (the overlay inside the sealed page) and `HtmlPreviewPanel/comments/` (the panel's comment layer and hooks).

**Adding a file kind.** A later text-file preview with `<!-- -->` comments supplies a `CommentFileKind` (registered in `commentFileKinds.ts`), a `PreviewCommentAdapter` and a row in `KIND_SETTINGS` (`src/main/ipc/comments/file-comments.ts`); without that row its comments are off. The `.txt` conformance kind under `src/shared/comments/__conformance__/txt/` proves the seam in tests and is never registered in production.

## BrowserLaunchService

**Location:** `src/main/services/browserLaunch/` – `BrowserLaunchService.ts` (the checks), `browserLauncher.ts` (the per-platform launch) and `linuxDefaultBrowser.ts` (the Linux lookup). Singleton export: `browserLaunchService`.

"Open in default browser" for one `.html` / `.htm` file in the open project (#124). Callers: the project tree context menu and the HTML preview toolbar, both through `browser:openFile` (`src/main/ipc/browser-handlers.ts`, which checks the sender and the Zod payload before calling the service).

### Public method

#### `openFile(filePath: string, projectPath: string | null): Promise<BrowserOpenFileResponse>`
Never rejects for a refusal or a failed launch: the answer is `{ success: true, usedFallback }` or a code plus its `ERROR_MESSAGES` text. Runs seven checks in order:

1. A project is open – `OPEN_IN_BROWSER_NO_PROJECT`.
2. The requested name ends `.html` / `.htm` (any case) and, on Windows, names no NTFS alternate data stream – `OPEN_IN_BROWSER_NOT_HTML`.
3. Lexically inside the project – `OPEN_IN_BROWSER_OUTSIDE_PROJECT`.
4. Canonically inside (`resolveInsideProject`) – `OPEN_IN_BROWSER_MISSING` when missing, otherwise `OPEN_IN_BROWSER_OUTSIDE_PROJECT`.
5. The real name passes check 2 as well – `OPEN_IN_BROWSER_NOT_HTML`.
6. The real path is a regular file – `OPEN_IN_BROWSER_MISSING`.
7. The launcher starts it – `OPEN_IN_BROWSER_LAUNCH_FAILED`.

The sixth code, `OPEN_IN_BROWSER_INVALID_REQUEST`, comes from the IPC handler (untrusted sender or bad payload), not from the service.

### Launch

- The launcher gets the checked real path, never a `file://` URL, and passes it as one argument with no shell.
- The default browser comes from `app.getApplicationInfoForProtocol('https://example.com')` (3 s bound). macOS runs `/usr/bin/open -a <app> <file>`; Windows runs the browser's `.exe` with the file. Electron has no such lookup on Linux: there `/usr/bin/xdg-settings get default-web-browser` names the browser's `.desktop` id, and `/usr/bin/gtk-launch <id> <file>` starts it. Each launch is bounded at 10 s.
- **Fallback:** only when the lookup fails, times out or gives no usable answer (on Linux also when `xdg-settings` or `gtk-launch` is missing) – the file goes to `shell.openPath` and the answer carries `usedFallback: true`. A browser launch that fails does not fall back.
- Logs name files through `redactPath`.

### Testing seams
The constructor takes a partial `BrowserLaunchServiceDeps`: `resolveLauncher`, `stat` and `platform` (so a test can set `win32` on any host).

See also: [Security § Frames, same-tab links and open in browser](./security.md#frames-same-tab-links-and-open-in-browser-124), [Error codes § Open in default browser](./error-codes.md#open-in-default-browser-6-codes), [IPC patterns § Open in default browser](./ipc-patterns.md#open-in-default-browser-browser-handlersts-constants-in-browser-channelsts-124).

## ImageExportService

**File:** `src/main/services/imageExport/ImageExportService.ts` (+ the seven collaborators in the same folder). **Shared contract:** `src/shared/ipc/image-export-schema.ts`, `image-export-channels.ts`, `image-formats.ts`.

PNG / PDF / clipboard export for the image a viewer tab is showing (#73). The whole job runs in the main process: the renderer sends `{ filePath, target }` and gets back a small structured result. **No image bytes cross IPC in either direction** — at the 50 MB source cap, round-tripping them as base64 would put ~67 MB through the bridge each way and block the UI thread encoding it.

### Key features
- **A conversion of the file, never a screenshot of the panel.** The bytes are read fresh from disk on every run, so zoom, pan and the panel's cached `<img>` are irrelevant, and a file that changed since the tab opened exports as it is now
- Chromium is the decoder, because `nativeImage` handles only PNG and JPEG and the viewer supports eight formats including SVG. It runs in a hidden, sandboxed, network-isolated `BrowserWindow` — the **rasterize harness**
- Format rules: SVG rasterized at a fixed 2x its intrinsic size; animated GIF exports its first frame; multi-size ICO exports its largest entry; PNG keeps alpha, while PDF and clipboard share one white-flattened pixel source
- **Never silently downscales.** Over-cap input is refused with a specific code and nothing is written, rather than producing a smaller file than the user asked for
- One `ExportLock` (`src/main/utils/ExportLock.ts`) per service instance, acquired **after** the save dialog closes — holding a process-wide mutex across a modal dialog would block every other image tab for as long as the user sat in the file picker

### Public method

#### `run({ filePath, target, parentWindow }): Promise<ImageExportResponse>`
`target` is `'png' | 'pdf' | 'clipboard'`. `parentWindow` is resolved main-side from `event.sender`, never sent by the renderer, so the save dialog is modal to the window that asked for it. The response is a `success`-discriminated union; the failure branch always carries both `errorCode` and `error`, where `error` is `ERROR_MESSAGES[errorCode]` from a single mapping point — see [Error codes § Image export](./error-codes.md#image-export-15-codes).

### Order of operations
1. Handler gates: `isTrustedSender` → Zod `.strict()` → parent window
2. `assertInsideProject(filePath, projectPath)` (`src/main/utils/projectConfinement.ts`) – the same lexical-then-canonical rule the `file:*` path checks apply. The **destination** is deliberately not confined; it comes from the user's own save dialog, as with PDF and DOCX export
3. `stat` against `MAX_IMAGE_SIZE` (50 MB, imported from `file/imageRead.ts`, not redeclared)
4. PNG / PDF only: suggested filename → native save dialog → forced extension → self-overwrite guard, which **fails closed** if `realpath` errors with anything other than ENOENT
5. Acquire the lock; from here everything is inside it, released in `finally`
6. `readFile` — the fresh read. Every byte parse below runs on this one buffer
7. Declared-dimension preflight (`declaredDimensions.ts`) refuses a decompression bomb *before* any byte reaches a decoder; then the per-format metadata pass (`imageMetadata.ts`)
8. `ImageRasterizeWindow.render(instruction)`; ICO output is hard-gated against the directory's largest entry
9. Sink dispatch (`exportSinks.ts`), then destroy the window and release the lock

### Security controls
- The harness page carries its own CSP (`default-src 'none'`, `img-src blob:`, `object-src 'none'`) — deliberately **not** the app CSP, which has no `blob:` and would make SVG silently fail
- Untrusted SVG is loaded **only** as `<img src=blobURL>`, Chromium's secure static mode: no script execution, no external fetches. Never as markup in the DOM. Enforced by that CSP plus an ESLint boundary over `src/renderer/src/imageExport/**`, not by a comment
- A per-run in-memory session with a deny-all `webRequest` filter installed **before the window exists**, permission handlers denied, `setWindowOpenHandler` deny, and a `will-navigate` guard
- Per-run UUID token plus a `senderFrame.url` check on every harness message, and frame-scoped listeners rather than global `ipcMain` — copied from the screenshot overlay
- Byte parsing is bounded and never throws: a 64 KB read window for SVG, hard iteration caps for the GIF sub-block and JPEG marker walks, and **no XML or DTD-capable parser anywhere**, which closes billion-laughs and XXE
- Every logged path goes through `redactPath`, every caught Node error through `redactedLogError` — the destination path is the more sensitive of the two, since it reflects the user's own folder layout outside the project

### Collaborating modules
`imageMetadata.ts` (GIF frame count, ICO directory, SVG intrinsic size) · `declaredDimensions.ts` (header preflight) · `exportPaths.ts` (suggested name, forced extension, self-overwrite guard) · `pdfGeometry.ts` (`verifyPdfGeometry` — exactly one page and a MediaBox within a shared tolerance constant, run **before** anything is written) · `rasterizeSession.ts` (session hardening) · `ImageRasterizeWindow.ts` (ready handshake, token, timeouts, guaranteed destroy) · `exportSinks.ts` (the three sinks).

### Related files
- `src/main/ipc/image-export-handlers.ts` – the single `image-export:run` handler
- `src/renderer/imageExport.html` + `src/preload/imageExport.ts` + `src/renderer/src/imageExport/harness.ts` – the harness's own entry, preload and page. The preload exposes three verbs (`ready`, `onRender`, `postResult`) and deliberately **not** `imageExport.run`
- `src/renderer/src/components/Panels/ImageViewerPanel/hooks/useImageExportHandlers.ts` – the renderer side; see [UI components § Image Viewer Panel](./ui-components.md#image-viewer-panel)

---

**See Also:** [API Services - Core](./api-services.md) · [Architecture](./architecture.md) · [IPC](./ipc-patterns.md) · [Terminal](./terminal/README.md) · [Drag-Drop](./drag-drop/README.md)
