# Electron 45 and 46 breaking changes – what they mean for Erfana

Checklist for engine plan task A1 ("Electron 46 app changes"): every entry in Electron's breaking-changes list for 45.0 and 46.0, whether it affects Erfana, and the evidence. Written 2026-12-20 against `develop` at `4018e6bb` on Electron 44.9.3. Since 2026-12-24 `develop` ran on 46.0.0-beta.7 (PR #675); that step changed rows 45-9, 46-7 and 46-11. Since 2026-12-31 it runs on 46.0.0-beta.8 (#703), which adds no breaking change.

**Result:** 6 of 20 entries affect Erfana. One of them, 46-7 (a permission name and `enableWebSQL`), was fixed with the move to 46. The code changes for 3 others (the sync `safeStorage` deprecation and removal, and the `utilityProcess` `kill()` change) ship with this checklist and also work on Electron 44. The other 2 (`capturePage` sizes and the inspector's busy-thread wait) need a measurement on stock 46 – engine plan task T0.5. Node 26 / ABI 154 needs no node-pty upgrade (see [Node 26 and native modules](#node-26-and-native-modules)).

## Sources

- Electron's breaking-changes document: <https://www.electronjs.org/docs/latest/breaking-changes>. On 2026-12-20 the published page listed 45.0 as its newest section, so the 46.0 entries were read from the same file on Electron's `main` branch: <https://github.com/electron/electron/blob/main/docs/breaking-changes.md>.
- `safeStorage` API: <https://github.com/electron/electron/blob/main/docs/api/safe-storage.md> (the `main` copy, which already documents the 46 state).
- Electron 46 versions: <https://releases.electronjs.org/release/v46.0.0-beta.6> (newest 46 prerelease on 2026-12-20).
- Node ABI registry: <https://github.com/nodejs/node/blob/main/doc/abi_version_registry.json>.

Quotes below are verbatim from those pages (shortened with "…" only at the end).

## Electron 45.0

| # | Breaking change | Affects Erfana | Evidence |
|---|---|---|---|
| 45-1 | Removed: Node.js module shims and `Buffer`, `setImmediate`, `clearImmediate` globals in sandboxed preload scripts | No | All six preload bundles require only `electron`; none uses `Buffer`, `setImmediate`, `clearImmediate`, `events`, `timers` or `url` (checked in the built `out/preload/*.js` and in `src/preload/`, `src/shared/`). The build already fails if a preload stops being one self-contained file (`electron.vite.config.ts:69`). |
| 45-2 | `ipcRenderer` and `process` in sandboxed preload scripts use a native `EventEmitter` | No | No preload calls the static helpers that went away (`EventEmitter.once`, `listenerCount`, `init`) – no match in `src/preload/`. |
| 45-3 | Workers created by subframes need `nodeIntegrationInSubFrames` for Node.js integration | No | No window enables Node in workers or subframes; every explicit setting is `nodeIntegrationInSubFrames: false` (`browserWebPreferences.ts:26`, `PdfService.ts:547`, `rasterizeSession.ts:197`, `menuLayerSession.ts:136`). |
| 45-4 | Preload scripts only run in DevTools extension frames hosted by DevTools | No | Erfana loads no extensions (`loadExtension` and `chrome-extension` – no match in `src/`). |
| 45-5 | `getUserMedia` with `chromeMediaSource: 'desktop'` rejects WebContents source ids | No | `chromeMediaSource` – no match in `src/`. The camera uses `getUserMedia({ video: true })` (`useCameraCapture.ts:453`); screenshots use `desktopCapturer` thumbnails in main (`DesktopCapturerScreenshotCapturer.ts:67`). `getMediaSourceId()` appears only in e2e helpers (`e2e/browser-page-features.e2e.ts:161`) and is not passed to `getUserMedia`. |
| 45-6 | Removed: `contentTracing.enableHeapProfiling()` | No | `contentTracing` – no match in `src/`, `e2e/`, `scripts/`. |
| 45-7 | `contentTracing` recordings use the Perfetto protobuf format | No | Same – Erfana records no traces. |
| 45-8 | Screen capture requests are reported as `display-capture` in `setPermissionRequestHandler` | No (already handled) | The browser tab classes `display-capture` as "ask" (`browserSessionPolicy.ts:76`) and maps it to the screen permission (`sitePermissions.ts:62`). The default session allows only `media` for the camera (`defaultSessionPermissions.ts:40`) and Erfana's own windows never capture the screen. |
| 45-9 | `document.requestStorageAccessFor` is disabled by default | No | The browser tab denies `storage-access` (`browserSessionPolicy.ts:109`), and Electron 46 has no `top-level-storage-access` permission any more (46-7); nothing enables the `RequestStorageAccessFor` Blink feature. |
| 45-10 | File descriptors for files inside ASAR archives are only usable through `fs` | No | Only native files and executables are opened outside JavaScript, and all of them are unpacked (`electron-builder.yml:102-112`, `asarUnpack`). The one `fs.open` in main reads user transcripts outside the archive (`ClaudeTranscriptParser.ts:296`). |
| 45-11 | `window.open()` children of unsandboxed windows get their own sandboxed process | No | Every window is sandboxed (main window: default sandbox with a preload, `src/main/index.ts:214`) and every `setWindowOpenHandler` denies (`src/main/index.ts:283`, `webContentsBaseline.ts:35`, `BrowserTab.ts:185`). |
| 45-12 | Deprecated: `safeStorage.isEncryptionAvailable()`, `safeStorage.encryptString()` and `safeStorage.decryptString()` | **Yes – fixed** | See 46-5. |

Quotes relied on:

- 45-1: "Sandboxed preload scripts (the default since Electron 20) and service worker preload scripts no longer have access to…"
- 45-8: "Requests to capture the screen, a window or a tab -- made through…"
- 45-10: "`fs.open`, `fs.openSync` and `fs.promises.open` on a file inside an ASAR archive used to extract the file to a…"
- 45-12: "The synchronous `safeStorage` methods are deprecated and will be removed in…"

## Electron 46.0

| # | Breaking change | Affects Erfana | Evidence |
|---|---|---|---|
| 46-1 | Removed: `--experimental-transform-types` command-line switch | No | No match in `src/`, `scripts/`, `package.json`, `electron.vite.config.ts`. The `ELECTRON_RUN_AS_NODE` smoke test (`scripts/native-smoke.cjs:10`) does not pass it. |
| 46-2 | `--no-stdio-init` command-line switch is ignored | No | No match anywhere in the repository's code or scripts. |
| 46-3 | `utilityProcess` `child.kill()` no longer force-kills the child | **Yes – fixed** | The DOCX converter kills a hung child on timeout (`DocxConvertProcessAdapter.ts:136`). It now sends SIGKILL by pid when the child has not exited 3 s after `kill()` (`DocxConvertProcessAdapter.ts:141`, `DOCX_CHILD_KILL_GRACE_MS`). On 44 and 45 Electron's own 2 s SIGKILL comes first and the timer is cleared on `exit`. A killed child's late `exit` or answer no longer touches a child forked after it. This is the only `utilityProcess` in the app. |
| 46-4 | Inspector commands that run JavaScript wait for a busy thread | **Yes – probe on 46** | The browser tab's hang probe sends `Runtime.evaluate` (`BrowserCdpSession.ts:134`, `browserHangProbe.ts:9`), and pick mode uses `Runtime.callFunctionOn` (`cdpAllowList.ts:244`). On a busy page these now wait instead of running, so the probe's time limit, not the reply, decides "hung". Engine plan T0.5: measure the hang probe and Select freeze on stock 46. |
| 46-5 | Removed: `safeStorage.isEncryptionAvailable()`, `safeStorage.encryptString()` and `safeStorage.decryptString()` | **Yes – fixed** | Four places used the sync methods. All four now use the async methods, which Electron 44 already has: project-lock signing (`lockHmac.ts:82`, `:104`, `:139`), the API key fallback (`ApiKeyService.ts:221`), the browser keyring canary (`browserKeyringState.ts:155`, `:163`) and saved browser sign-ins (`credentialStore.ts:147`, `:174`, `:222`). The last two were not in the engine plan's list. Details in [safeStorage changes](#safestorage-changes). |
| 46-6 | Captured page images have the page's scale factor | **Yes – probe on 46** | `capturePage()` images now report sizes in DIPs, and `crop()` / `resize()` take DIPs. On a HiDPI screen this changes: comment thumbnails sized from `getSize()` (`commentThumbnail.ts:104`); preview still frames that report `getSize()` as their width and height (`previewStillFrameEncode.ts:33`, `:60`); the pick ring check that derives a scale from `getSize()` (`commentStillCapture.ts:124`); and the e2e probe hook that paired `getSize()` with `toBitmap()` (`browserProbeHook.ts:398`). The browser pick bitmap reader already measures the scale from the bitmap itself (`pickCaptureReads.ts:220-231`), and so does the still image (`surfaceStill.ts:43`, through it). The own-engine lane failed `browser-capture-content.e2e.ts:343` (device scale 2) on the e2e pixel read in `browser-pick-bubble.page.ts`, which took the scale from `getSize()`: that read and the probe hook now take the bitmap's own size (fixed). Engine plan T0.5: measure the preview and comment captures on stock 46 on a 2x screen before changing them. |
| 46-7 | Removed: `document.requestStorageAccessFor`, the `top-level-storage-access` permission and the `enableWebSQL` preference; added: the `publickey-credentials-remote-client-data-json` permission | **Yes – fixed** | The permission table in `browserSessionPolicy.ts` holds exactly the typings' names: the old name is out and the new one is `deny`. A name the table does not know is denied too. `enableWebSQL: false` left the PDF and image export windows: Chromium has no WebSQL |
| 46-8 | `unload` event handlers no longer run on http(s) pages by default | No | Erfana registers no `unload` listener in `src/` (only `beforeunload` handling in the browser tab, `leavePage.ts`). Erfana's own pages are `file://` or custom schemes when packaged; web pages in the browser tab get Chromium's default, as in Chrome. |
| 46-9 | Not in Electron's list – found by the own-engine lane. The browser process crashes when a **subresource** `certificate-error` callback is answered synchronously or in a microtask | **Yes – fixed** | Measured on Windows with stock 46.0.0-beta.6 and the erfana-engine build alike: a self-signed `fetch` from a page, answered with `callback(…)` at once or in `Promise.then`, ends the process (exit 139); answered after `setImmediate`, `setTimeout(0)` or 200 ms it does not. Main-frame decisions do not crash. Electron 44 accepts every timing. The tab's handler answered inside its store's `then` (`browserCertificates.ts`), so a refused or excepted subresource killed the app (`browser-certificates-auth.e2e.ts` ×4, `browser-tab-chrome.e2e.ts:199`). Every answer now goes through `answerCertificate` (`setImmediate`), with unit tests that no answer comes synchronously or in a microtask; the hostile-page test's own handler does the same. |
| 46-10 | Not in Electron's list – found by the own-engine lane. V8 leaves the stack frames out of an `Error` handle's protocol description when the handle came from a side-effect-free `Runtime.callFunctionOn` | **Yes – fixed** | Electron 44 gave `Error: react-stack-top-frame` plus the frames; 46 gives the message only (with `throwOnSideEffect: false` it still gives the frames). So the React 19 source hint read "Source: unknown" (`browser-capture-react.e2e.ts:46`). The handle still comes from the side-effect-free pinned function; the stack text now comes from one `Runtime.getProperties` call on that handle (own properties, no preview: the stored `stack` string, an accessor's getter never called), added to the tab's CDP allow-list pinned to those parameters (`pickCdp.ts` `callErrorDescription`, `cdpAllowList.ts`). |
| 46-11 | Not in Electron's list – found by the own-engine lane. `element.requestFullscreen()` with a user gesture is refused unless the session's permission **check** allows `automatic-fullscreen` | **Yes – fixed in the engine** (`v46.0.0-beta.7-erfana.1`) | Stock Electron 46 refuses full screen even after a click while the check is denied (measured on Windows, beta.6). Erfana's build lets a click or a key press through under the deny ([qodeca/erfana-engine#1](https://github.com/qodeca/erfana-engine/issues/1), 027-FR-004). So Erfana denies the check everywhere again: a page enters full screen after a click or a key press, and never on its own (`browserSessionPolicy.ts`, `browser-webview-behaviour.e2e.ts` G-18). The `fullscreen` request path, its 025-FR-019 notice and Esc are unchanged. The page fills its own area only: Erfana drops the `-will-enter-html-full-screen` event with which the `<webview>` element would make itself the window's full-screen element (`attachGuard.ts`). |
| 46-12 | Not in Electron's list – found by the own-engine lane. Under device emulation a **cross-site frame** reports the emulated screen and is laid out smaller | **Yes – accepted** (owner 2026-12-20); engine patch tracked in [qodeca/erfana-engine#2](https://github.com/qodeca/erfana-engine/issues/2) | Cause: Chromium 160 includes [CL 8459645](https://chromium-review.googlesource.com/c/chromium/src/+/8459645) "Propagate emulated screen info to remote frames"; Chrome 160's own DevTools device mode does the same. Measured on a 1× Linux host at first script: phone and phoneLandscape frames are 100×50 at DPR 3, tablet and tabletLandscape 150×75 at DPR 2 (Electron 44: 300×150, DPR 1, the host's screen); screens 390×844 portrait, 844×390 landscape 90°, 768×1024 portrait, 1024×768 landscape 90°. The CSS size is round(300 × host DPR ÷ emulated DPR) by round(150 × host DPR ÷ emulated DPR). After load the size stays, but the content overflows and `clientWidth` loses the scrollbar (15 px on Linux: 85 phone, 135 tablet). `browser-device-parity.e2e.ts` failed "frame, first script" on `E2E (Linux, Own Engine)`. Test change: on Chromium 160+ the frame's expected reading takes the golden page's screen, DPR and orientation and the size formula, and after load `clientWidth` is derived from the frame's own measured scrollbar width (`browser-device-parity.e2e.ts` `expectedFrame`); below 160 the Electron 44 expectation is unchanged. Erfana still sends device metrics to the top frame only (`cdpAllowList.ts`, `topOnly`), as DevTools does. |

Quotes relied on:

- 46-3: "`child.kill()` used to send `SIGTERM` and then `SIGKILL` two seconds later if the child had not exited." and "It now matches Node's `child_process.kill()`: it sends `SIGTERM` on POSIX…"
- 46-4: "They now run once the thread returns to the event loop or pauses."
- 46-5: "The synchronous `safeStorage` methods, deprecated in Electron 45, have been removed along with Chromium's synchronous…"
- 46-6: "The [`NativeImage`](api/native-image.md) returned by `webContents.capturePage()`…" and "…now has the page's device scale factor."
- 46-8: "handlers are not registered, so they never run."

## safeStorage changes

From the `safeStorage` API document:

- "data encrypted with the synchronous API decrypts with `decryptStringAsync`."
- The async encryptor "is initialized lazily" and is "called after the app is ready".
- "The synchronous API (`isEncryptionAvailable`/`encryptString`/`decryptString`) was removed in Electron 46."

What changed in Erfana:

| Module | Before | Now |
|---|---|---|
| `src/main/utils/lockHmac.ts` | Sync key derivation on first use | `loadLockHmacKey()` derives the key once with the async methods. `signLock` / `verifyLock` are async and await it (`ProjectLockService`, `LockHeartbeat` await them). The sync purpose functions read the loaded key; `PurposeSigner.ready` is required, and the browser awaits it before it creates a profile, verifies a profile marker or runs pending deletes. |
| `src/main/services/ApiKeyService.ts` | Sync-decrypt fallback always tried | Tried only where Electron still has the sync methods (feature-detected in `src/main/utils/legacySafeStorage.ts`). |
| `src/main/services/browser/browserKeyringState.ts` | Sync encrypt/decrypt of the canary | Async encrypt/decrypt; sync-decrypt fallback on 44/45. |
| `src/main/services/browser/site/credentialStore.ts` | Sync encrypt/decrypt; `get` was sync | Async; `get` is async, and saves are encrypted and recorded in call order (a `get` sees every earlier `set`; a `clear` drops a save still encrypting, and a `get` racing a `clear` or a newer save gives nothing). Sync-decrypt fallback on 44/45 before an entry is dropped. `TabAuth.decide` awaits the read and cancels when the tab closed meanwhile. |

Compatibility, both directions:

- **Old data, new code:** covered by the documented guarantee above. On Electron 44 and 45 every decrypt (lock secret, API key files, keyring canary, saved sign-ins) also falls back to the sync decrypt if the async one fails (`decryptStringCompat`, `legacySafeStorage.ts`), so an interop failure there never deletes a sign-in or shows "keyring changed".
- **Legacy project-lock key (open question O-7):** older builds signed locks with the ciphertext of a fixed label, which matches only where `encryptString` is deterministic (macOS). On 44 and 45 that key still comes from the sync `encryptString`, exactly as before. On 46 it comes from `encryptStringAsync`; whether that gives the same bytes is **not verified** on macOS. On Windows it does not (measured on 46.0.0-beta.6: two `encryptStringAsync` calls on the same text give different bytes), which changes nothing there, because the sync `encryptString` was not deterministic on Windows either. If it does not, a lock from a pre-secret build verifies as `invalid` and is re-acquired once – what already happens on Windows. Only a lock held by a still-running older build is affected.
- **New data, older Erfana (downgrade):** the async ciphertext was read by the sync decrypt on macOS (`ApiKeyService.ts:31-37`, checked on 44.9.0). On Windows it works (measured below); on Linux it is unverified. If it fails, an older build shows "keyring changed" once and drops saved browser sign-ins; the lock secret is created only when missing, so it is affected only on a fresh install that is then downgraded.

Measured on Windows 11 x64 (the Windows host, 2026-12-21): a probe app wrote `safeStorage` ciphertext with one Electron and read it with another, using the same user data folder. Electron 44.9.3 and the own build `v46.0.0-beta.6-erfana.0`:

| Written by | Read by | Result |
|---|---|---|
| 46 `encryptStringAsync` | 46 `decryptStringAsync` | ok |
| 46 `encryptStringAsync` | 44 `decryptString` and `decryptStringAsync` | ok – a downgrade keeps the data |
| 44 `encryptString` | 46 `decryptStringAsync` | ok, `shouldReEncrypt: false` |
| 44 `encryptStringAsync` | 46 `decryptStringAsync` | ok |

Every ciphertext starts with `v10`. On 46 `safeStorage.decryptString` is gone ("is not a function"), as the API document says. The probe's first try quit with `app.exit()` and then could not decrypt its own data: the key lives in the user data folder's `Local State`, which Chromium writes at a normal quit. The same holds on 44, so it is not a change in 46.

## Node 26 and native modules

- Electron 46 bundles Node 26: beta.6 lists "26.15.0" (Chromium "160.0.8195.45"). The ABI registry entry is `{ "modules": 154,"runtime": "electron", "variant": "electron", "versions": "46" }` (44 is 149, 45 is 150).
- **node-pty needs no upgrade.** Erfana pins node-pty 1.1.0 (`package.json:93`, `^1.0.0`, locked to 1.1.0 in `package-lock.json`, the newest stable; 1.2.0 is still beta). It is a Node-API addon: `src/unix/pty.cc` includes `<napi.h>`, the built `pty.node` exports `napi_register_module_v1` and imports only `napi_*` symbols, no V8 or `node::` ones. Node-API binaries do not depend on `NODE_MODULE_VERSION`, so the same binary loads on ABI 149 and 154. Staying on 1.1.x also keeps the Windows kill shim's version check (`nodePtyWindowsShim.ts:40`) and `patches/node-pty+1.1.0.patch` valid.
- Every other runtime native addon is Node-API as well: `@llamaindex/liteparse` and `sharp` export `napi_register_module_v1`. ffmpeg and ffprobe are executables.
- Still to run on stock 46 (engine plan T0.4): `scripts/native-smoke.cjs` on macOS, Windows (where node-pty is rebuilt from the patched source, `node-pty/scripts/prebuild.js`) and Linux.
- Measured on Windows with the own build (`ERFANA_ENGINE=own npm ci`, 2026-12-21): `scripts/native-smoke.cjs` fails its provenance check – `.forge-meta` is `win32--x64--149`, not `154`. The engine install replaces `node_modules/electron/dist` but leaves the package's version at 44.9.3, and `electron-builder install-app-deps` builds for that version. The build still works: all three Windows binaries (`pty.node`, `conpty.node`, `conpty_console_list.node`) come from Node-API sources (`src/win/*.cc` include `napi.h` or `node_api.h`) and hold no V8 symbols, and a pty spawned under Electron 46 (Node 26.15.1, ABI 154) ran `cmd.exe` and exited 0.
- `utilityProcess.kill()` on Windows (same day, 44.9.3 and the own 46 build): a child that ignores `SIGTERM` and blocks its event loop exits 2 ms after `kill()`, and its process is gone, so the force-kill fallback never runs on Windows.

## Windows e2e on the own build

`ERFANA_ENGINE=own npm run test:e2e:windows-vm -- --project=electron` on `develop` at `88311c90` (2026-12-21): 918 passed, 162 skipped, 4 failed. Each failure was run 3 more times on the own build and on stock 44 in the same VM:

| Test | Own 46 | Stock 44 | Reading |
|---|---|---|---|
| `browser-device-touch-pick.e2e.ts:276` (a pick in a cross-site frame at Phone) | 0/3 | 3/3 | Only on 46: the highlight lands on `html 85 × 327`, not the frame's paragraph. Inferred to be 46-12 (the cross-site frame is laid out smaller under emulation); not checked further. |
| `browser-pick-menu.e2e.ts:338` (the Ask dialog's warning toward a shell) | 0/3 | 1/3 | Windows timing on both engines: the dialog reads the target once on open (`useSendTarget.ts`), and on Windows that read is `unknown` without a process snapshot under 10 s old, so the box shows "Sends to Terminal · …" and the warning never comes. The send itself still refuses a shell. |
| `browser-pick-pointer.e2e.ts:274` (the same warning, pointer path) | 1/3 | 3/3 | The same cause as the line above. |
| `browser-pick-freeze.e2e.ts:362` (the bubble after a strip prompt shifts the page) | 2/3 | 2/3 | The same rate on both engines: not a 46 change. |

None of the four is in the A1 code. The terminal tests (14), the certificate and sign-in tests (12) and the tab persistence tests (4) passed, and every test opened a project, which signs its project lock.

## Not covered here

- Lines after 46 (47 and later) – engine plan task `02` T27.
- The e2e run on stock 46 and the T0.5 probes above.
