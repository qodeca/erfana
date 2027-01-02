# Security Guidelines

**Last Updated**: December 2026 (Electron 46)

## Security Posture Summary

Erfana follows **2025 Electron security best practices** with comprehensive hardening:

| Security Feature | Status | Since Version |
|------------------|--------|---------------|
| Context Isolation | ✅ Enabled | v0.1.0 |
| Node Integration | ✅ Disabled | v0.1.0 |
| Process Sandboxing | ✅ Enabled (default) | v0.6.0 |
| Electron Fuses | ✅ all 9 pinned (`strictlyRequireAllFuses`); 5 hardening fuses on | v0.6.0 (all pinned since v0.22.0) |
| ASAR Packaging | ✅ Enabled (native addons and executables unpacked) | v0.22.0 |
| ASAR Integrity | ✅ Checked at start-up (`EnableEmbeddedAsarIntegrityValidation` + `OnlyLoadAppFromAsar`); see the limits below | v0.22.0 |
| Cookie Encryption | ✅ Enabled (the built-in browser keeps per-project sign-in cookies – ADR 0010) | spec 025 |
| Content Security Policy | ✅ Strict | v0.1.0 |
| Path confinement in main | ✅ Every `file:*` path argument resolved and checked against the open project; the one exception is a file the user opened from the terminal ([ADR 0015](adrs/0015-files-outside-the-project-opened-from-the-terminal.md)) | v0.22.0 |

**Notes**:
- The app's JavaScript ships inside `app.asar`, and the app refuses to start if a single byte of the archive changes while the embedded hash stays the same – see [ASAR Configuration](#asar-configuration) and its limits: on Windows (per-user install) the check raises the bar and makes tampering visible but does not stop a same-user process, which can change `Erfana.exe` too. Native addons and executables (`node-pty`, `ffmpeg`, `ffprobe`, LiteParse) stay real files in `app.asar.unpacked/`, which the check does **not** cover
- Cookie encryption is on: the built-in browser (spec 025) keeps a persistent per-project profile with sign-in cookies, so cookies on disk are encrypted with the OS key store ([ADR 0010](adrs/0010-turn-on-cookie-encryption.md)). It is one-way – see [Cookie encryption](#cookie-encryption)
- `scripts/fuses.js` pins all 9 fuses (`strictlyRequireAllFuses`, read back after the flip). Five harden the build – RunAsNode, NodeOptions, NodeCliInspect (the last one only in production builds; see below), EnableEmbeddedAsarIntegrityValidation and OnlyLoadAppFromAsar. EnableCookieEncryption is `true` (ADR 0010); LoadBrowserProcessSpecificV8Snapshot, GrantFileProtocolExtraPrivileges and WasmTrapHandlers stay at Electron's defaults
- Test builds (`ERFANA_TEST_BUILD=true`) enable NodeCliInspect for Playwright E2E testing - see [Test Builds](#test-builds-erfana_test_build)
- `ERFANA_E2E_FORCE_CRASH=1` injects a renderer crash for the error-boundary E2E scenario. Double-gated on `!app.isPackaged`, so a packaged build ignores it - see [Crash Injection](#crash-injection-erfana_e2e_force_crash)

---

## Process Sandboxing

**Status**: ✅ ENABLED (Electron default since v20)

```typescript
// src/main/index.ts
webPreferences: {
  preload: join(__dirname, '../preload/index.js'),
  ...MAIN_WINDOW_SECURITY_PREFERENCES, // written out (engine plan S2, G-14)
  webviewTag: …, // Erfana's own engine only
  webgl: true
}

// src/main/services/session/mainWindowHardening.ts
export const MAIN_WINDOW_SECURITY_PREFERENCES = Object.freeze({
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false
} as const)
```

The values equal Electron's defaults (sandbox on since Electron 20); they are written out so a default change or an edit that drops one shows in review, in the unit test and in the e2e read-back of `getLastWebPreferences()` (`e2e/main-window-hardening.e2e.ts`, G-14).

### What Is Sandboxing?

Process sandboxing isolates the renderer process from the operating system using OS-level security:

- **macOS**: the Seatbelt sandbox profile Chromium applies to each renderer (not the Mac App Store App Sandbox – Erfana is not an App Store app)
- **Windows**: a restricted token, a Job object and a low integrity level
- **Linux**: seccomp-bpf + namespaces

### Why It Matters:

Even if an attacker achieves remote code execution in the renderer (via XSS, etc.), sandboxing prevents:
- Direct file system access – every file action goes through IPC to main, which checks the path (see [Path confinement in main](#path-confinement-in-main))
- Opening its own network sockets – requests go through Chromium's network service, still subject to the CSP
- Process spawning
- Direct system API calls

### Common Misconception:

**MYTH**: "Preload scripts require `sandbox: false`"
**REALITY**: Preload scripts work perfectly with sandbox enabled since Electron 20 (2022)

The `sandbox: false` pattern is **3+ year old outdated information**. Modern Electron handles preload correctly with sandboxing.

---

## Electron Fuses (2025 Critical Security)

**Status**: ✅ all 9 fuses pinned and read back after the flip; 5 are hardening fuses (since v0.22.0)

Fuses are **compile-time feature toggles** that disable unused Electron features to prevent "Living Off The Land" (LOTL) attacks.

### What Are LOTL Attacks?

Attackers exploit legitimate Electron features (like `ELECTRON_RUN_AS_NODE`) to execute arbitrary code without injecting malware. Fuses permanently disable these attack vectors at build time.

### Configured Fuses:

| Fuse | Value | Security Impact |
|------|-------|-----------------|
| `RunAsNode` | `false` | Disables `ELECTRON_RUN_AS_NODE` env var (prevents arbitrary code execution) |
| `EnableCookieEncryption` | `true` | On: the built-in browser's per-project profile keeps sign-in cookies, encrypted on disk with the OS key store; one-way – never turn it off again |
| `EnableNodeOptionsEnvironmentVariable` | `false` | Disables `NODE_OPTIONS` env var (prevents command injection) |
| `EnableNodeCliInspectArguments` | `isTestBuild` – `false` on every production build | Disables `--inspect` CLI args (prevents remote debugging). `true` only under `ERFANA_TEST_BUILD=true` – see [Test Builds](#test-builds-erfana_test_build) |
| `EnableEmbeddedAsarIntegrityValidation` | `true` | Refuses to start when `app.asar` no longer matches the header hash embedded at build time (see ASAR Configuration below) |
| `OnlyLoadAppFromAsar` | `true` | Loads the app only from `app.asar`, never from an `app/` folder beside it, which Electron would otherwise load first |
| `LoadBrowserProcessSpecificV8Snapshot` | `false` | Electron's default; no browser-process snapshot is used |
| `GrantFileProtocolExtraPrivileges` | `true` | Electron's default, kept because the app window loads from `file://`. Follow-up: move the app to a custom protocol, then turn it off |
| `WasmTrapHandlers` | `true` | Electron's default |

### Implementation:

**File**: `scripts/fuses.js` (runs during `afterPack` build phase)

```javascript
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

// Test builds enable the Node CLI inspector; production builds never do.
const isTestBuild = process.env.ERFANA_TEST_BUILD === 'true';

// buildFuseConfig() returns this object; scripts/fuses.test.mjs pins every value.
await flipFuses(electronBinaryPath, {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: context.electronPlatformName === 'darwin',
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,  // ADR 0010 – one-way, never turn off
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: isTestBuild,  // false in production
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: true,  // until a custom protocol
  [FuseV1Options.WasmTrapHandlers]: true,
  strictlyRequireAllFuses: true,
});
// applyAndVerifyFuses() refuses a bundle without app.asar (it could not start),
// reads the fuse wire back, and compares the embedded integrity hash with the
// archive on disk.
```

### Verification:

Build logs show fuses applied during `npm run build:mac`:

```
🔒 PRODUCTION BUILD: All security fuses enabled
   Applying fuses to: release/{version}/mac-arm64/Erfana.app
✅ Electron fuses applied successfully
   - RunAsNode: disabled
   - CookieEncryption: enabled
   - NodeOptions: disabled
   - NodeCliInspect: disabled
   - AsarIntegrity: enabled (embedded <algorithm> <hash>)
   - OnlyLoadAppFromAsar: enabled
   - Fuse wire read back and matches (all 9 fuses pinned)
```

On a signed Windows build, `afterSign` then prints `✅ Signed Erfana.exe: fuse wire matches; asar integrity <algorithm> <hash> matches app.asar`.

### References:

- [Electron Fuses Documentation](https://www.electronjs.org/docs/latest/tutorial/fuses)
- [LOTL Attack Analysis (Druva, Jan 2025)](https://www.druva.com/blog/living-off-the-land-lotl-attack-due-to-electron-fuses-misconfiguration)
- [CVE-2024-46992](https://nvd.nist.gov/vuln/detail/CVE-2024-46992) - ELECTRON_RUN_AS_NODE exploitation

---

## Test Builds (ERFANA_TEST_BUILD)

**Status**: ⚠️ SECURITY-REDUCED BUILDS FOR TESTING ONLY

Test builds have the `EnableNodeCliInspectArguments` fuse **enabled** to allow Playwright E2E testing via Chrome DevTools Protocol (CDP).

### Why Test Builds Exist:

Playwright's Electron launcher starts the app with `--inspect=0` and `--remote-debugging-port=0`. The `--inspect` flag is the one the `EnableNodeCliInspectArguments` fuse blocks in production builds, so test builds enable this fuse to let Playwright drive a packaged app.

### Security Implications:

| Fuse | Production | Test Build |
|------|------------|------------|
| `RunAsNode` | ❌ disabled | ❌ disabled |
| `EnableNodeOptionsEnvironmentVariable` | ❌ disabled | ❌ disabled |
| `EnableNodeCliInspectArguments` | ❌ disabled | ⚠️ **ENABLED** |
| `EnableEmbeddedAsarIntegrityValidation` | ✅ enabled | ✅ enabled |
| `OnlyLoadAppFromAsar` | ✅ enabled | ✅ enabled |

Every other fuse has the same value in both builds.

**WARNING**: The `--inspect` flag allows remote debugging access. An attacker with network access could:
- Attach a debugger to the running application
- Execute arbitrary JavaScript in the main process
- Access all application data and permissions

### How to Create Test Builds:

```bash
# Test build (inspector enabled, separate output directory)
npm run build:mac:test

# Production build (inspector fuse off, every hardening fuse on)
npm run build:mac
```

### Test Build Differentiation:

To prevent accidental distribution, test builds are clearly marked:

1. **App Name**: Includes "(TEST BUILD)" suffix (e.g., "Erfana (TEST BUILD).app")
2. **Output Directory**: Placed in `release/test/{version}/` instead of `release/{version}/`
3. **Build Logs**: Prominent warning banners displayed during build

### Never Distribute Test Builds:

**CRITICAL**: Test builds must NEVER be distributed to end users. They are intended only for:
- Playwright runs against a packaged app (the `e2e/` suite and its CI job launch the unpackaged app from the repository, so neither needs a test build)
- Local automated testing during development
- Debugging specific issues that require inspector access

Always use production builds (`npm run build:mac`) for distribution.

### Implementation:

**File**: `scripts/fuses.js`

The `ERFANA_TEST_BUILD` environment variable controls fuse configuration:

```javascript
const isTestBuild = process.env.ERFANA_TEST_BUILD === 'true';

// In fuse configuration:
[FuseV1Options.EnableNodeCliInspectArguments]: isTestBuild,
```

---

## Crash Injection (ERFANA_E2E_FORCE_CRASH)

**Status**: ✅ DOUBLE-GATED – inert in any packaged build

The E2E suite needs a renderer that throws on demand to exercise the error-boundary recovery screen (#60). Rather than shipping a test hook in the renderer, the flag travels the same path as the screenshot overlay's per-capture token: main → `additionalArguments` → preload → context bridge.

### Mechanism

1. **Main** – `buildAdditionalArguments()` in `src/main/index.ts` appends `FORCE_CRASH_ARG` (`--erfana-force-crash`, `src/shared/constants.ts`) to `webPreferences.additionalArguments` **only** when `!app.isPackaged && process.env.ERFANA_E2E_FORCE_CRASH === '1'`. Without it – and without the e2e test-hooks flag (`ERFANA_E2E_TEST_HOOKS=1`), which has the same `!app.isPackaged` gate – it returns `[]`.
2. **Preload** – `src/preload/index.ts` reads the flag back off `process.argv` and exposes `window.__ERFANA_FORCE_CRASH__ = true` **only when present**; in every normal run the property is `undefined`, so a `=== true` check in the renderer is the whole contract.
3. **Renderer** – reads the exposed boolean; it has no other way to learn the flag.

Both spellings come from one shared constant so the two halves of the handshake cannot drift into a flag that silently never fires.

### Security-relevant properties

| Property | Why it holds |
|----------|--------------|
| A packaged build ignores the env var outright | `app.isPackaged` is checked *before* the env var; a shipped app can be launched with `ERFANA_E2E_FORCE_CRASH=1` and nothing changes |
| The renderer cannot set the flag | It arrives as a Chromium command-line argument on the renderer process – only the **process launcher** can add it. Renderer JavaScript cannot write `process.argv`, and the sandboxed renderer has no `process` at all |
| No new IPC surface | The flag is a boolean on the context bridge, not a channel; there is nothing to send, validate or gate |
| Same mechanism as shipped code | Identical to the overlay-token path (`ScreenshotOverlayWindow.ts` → `screenshotOverlay.ts`), which is production code – this is not a bespoke test backdoor |

Worst case if the gate were bypassed: the renderer throws and the user sees the recovery screen. No capability is granted.

---

## ASAR Configuration

**Status**: ✅ ENABLED, with integrity enforcement (since v0.22.0)

The app's JavaScript – `out/` and every pure-JS dependency – ships inside `Resources/app.asar`. Electron checks the archive against a SHA-256 header hash that electron-builder embeds at build time (`ElectronAsarIntegrity` in `Info.plist` on macOS, an `INTEGRITY`/`ELECTRONASAR` resource in `Erfana.exe` on Windows) and refuses to start on a mismatch. Each file read from the archive is checked against its own block hashes too.

While `asar: false` shipped the app as plain files in `resources/app/`, any process running as the user could change `out/main/index.js` inside a signed app without any check noticing. With the archive and the integrity fuse, such a change stops the app from starting. How far that goes depends on who can write the file that holds the hash – see [Limits](#limits).

### What stays outside the archive

`asarUnpack` in `electron-builder.yml` keeps only the binaries the operating system itself must open in `Resources/app.asar.unpacked/` – never a `.js` or `.json` file, because an unpacked `package.json` decides which JavaScript a `require` runs:

| Unpacked | Why |
|---|---|
| `node-pty/build/Release/*.{node,dll,exe}`, `node-pty/prebuilds/*/*.{node,dll,exe}`, `spawn-helper` | Native addon (`dlopen`) and `spawn-helper` (`posix_spawn`); on Windows also `winpty.dll` and `winpty-agent.exe` |
| `ffmpeg-static/ffmpeg(.exe)`, `ffprobe-static/bin/*/*/ffprobe(.exe)` | Spawned as child processes; in a packaged build `src/main/utils/mediaBinaries.ts` builds their paths from `process.resourcesPath` |
| `@llamaindex/liteparse-*/*.{node,dylib,dll,so}` | Native addon plus `libpdfium` it loads from its own folder |

`smartUnpack` is off, because smart unpacking moves the **whole package** of any module with a binary in it – node-pty's JavaScript, all of jszip – out of the archive. node-pty's Windows `*.pdb` files and its unused `conpty/` folder are not packed at all.

### Packaging guards

`scripts/fuses.js` verifies the asar build before signing, with the same fail-closed bar as the `app/` tree had (issue #43):

- `assertEffectiveAsarConfig` compares the build's effective `asar`/`asarUnpack` (CLI overrides and `mac:`/`win:` keys included) with the pinned constants and refuses `electronFuses` and `disableAsarIntegrity`.
- `assertUnpackPatternsBinaryOnly` refuses an unpack pattern that could match anything but a binary.
- `assertPackagedAsarContents` reads the archive header and checks the top-level allowlist both ways, every archive link, the main entry, and the `app.asar.unpacked/` tree (binaries only, no `out/`, no escaping symlinks). A stray `app/` folder beside `app.asar` is refused.
- `applyAndVerifyFuses` reads the fuse wire back after the flip and compares the embedded integrity hash with the SHA-256 of the archive header on disk.
- On a signed Windows build, `afterSign` (`scripts/resign.js`, `verifySignedWindowsBundle`) repeats both checks on the **signed** `Erfana.exe`, so a resource edit or signing step that dropped or changed them fails the build. It reads the exe's resources with resedit's `ignoreCert: true` option (PR #407): resedit refuses to parse a signed binary by default, which failed the v0.22.0 release dry-run. The read is read-only, so the Authenticode signature stays intact. A unit test parses a real signed exe (node-pty's `OpenConsole.exe`) so a mock cannot hide this again.

The afterPack prunes, chmods and `ffmpeg` staging operate on `app.asar.unpacked/`, which leaves the archive – and so its hash – untouched.

### Module search paths

Electron limits a packaged app's `require` lookups to `process.resourcesPath` (and already keeps `NODE_PATH` and the home-folder global paths out), which still includes `Resources/node_modules/` and `Resources/app.asar.unpacked/node_modules/` – outside the archive. ESM `import()` goes through Node's ESM resolver, which Electron does not filter. `src/main/bootstrap/confineModulePaths.cjs`, inlined first into every main-process bundle (main process, the git-status, comment-parse and preview-link-scan workers, and the DOCX utility process):

- narrows every CommonJS search path list to `app.asar/`, including the entry bundle's own `module.paths` (computed before any code in it ran);
- registers a synchronous resolve hook (`module.registerHooks`, Node 24) that refuses any `require` or `import` resolution landing outside `app.asar/` for a caller inside the app – the layer that covers ESM and absolute paths (`MODULE_NOT_FOUND` for a `require`, `ERR_MODULE_NOT_FOUND` for an `import`).

A `require()` or `import()` the archive cannot satisfy therefore fails instead of loading a planted file. Scope: this covers code in the five bundles that carry the intro; third-party worker threads (node-pty's ConPTY output worker), resolvers rooted outside the archive and `process.dlopen` are not covered – none takes an outside path today. A build check fails if the confinement text does not come before a bundle's first dependency `require`.

### Limits

- **What the check protects against.** It detects an archive that no longer matches the hash embedded in the binary. It cannot detect an attacker who rewrites the archive **and** the hash, so it is only as strong as the protection of the file that holds the hash.
- **macOS:** the hash is in `Info.plist`, sealed by the app's code signature; rewriting both breaks the signature.
- **Windows (per-user install):** the hash and the fuses are inside `Erfana.exe`, and that file, its DLLs and `resources\` are writable by the same user. The integrity check raises the bar and makes tampering visible – the archive stops matching what was signed, and the Authenticode signature breaks – but it does not stop a same-user process, which can change `Erfana.exe` and its DLLs together with the archive. A per-machine install is a planned later change.
- **Linux:** the engine does not check the hash there. The files in `/opt/Erfana` belong to root, so a normal user's process cannot change them.
- **Unpacked binaries** (`pty.node`, the LiteParse addon, `ffmpeg`, `ffprobe`) are not covered by the check. On macOS the code signature covers them; on Windows (per-user install) a same-user process can replace them.
- **`Resources/node_modules` fallback:** narrowed by the module-path confinement above for code in the five bundles that carry the intro – CommonJS search paths and, through the resolve hook, ESM and absolute-path resolutions. Third-party worker threads (node-pty's ConPTY output worker), resolvers rooted outside the archive and `process.dlopen` are not covered – none takes an outside path today.

### History

From v0.6.0 until v0.22.0 ASAR was off (v0.21.0 was never released). The recorded failure (`Cannot find module 'call-bind-apply-helpers'` through isomorphic-git) came from **partial** unpacking: a package moved to `app.asar.unpacked/` resolves its own dependencies from there, and they were still inside the archive. With every JavaScript file inside the archive, isomorphic-git loads and runs from `app.asar` (verified in the v0.22.0 spike). Detail, evidence and the Windows checks: [docs/spikes/2026-10-22-asar-integrity.md](spikes/2026-10-22-asar-integrity.md).

### Cookie encryption

`EnableCookieEncryption` is `true` since spec 025 ([ADR 0010](adrs/0010-turn-on-cookie-encryption.md)). The built-in browser keeps a persistent per-project Chromium profile under Erfana's own data folder (`<sessionData>/browser-profiles/<name>/chromium/`, [ADR 0009](adrs/0009-browser-profile-in-the-project-folder.md) as amended 2026-11-03 – the macOS network-service sandbox writes nowhere else), with Erfana's own signed profile files in `<project>/.erfana/browser/`, and its sign-in cookies are worth protecting, so Chromium encrypts them with the OS key store (Keychain on macOS, DPAPI on Windows, the Secret Service keyring on Linux). HTML previews still run in in-memory partitions, and API keys and the project-lock secret still use `safeStorage` directly. The fuse is one-way: once it is off again, Electron cannot read the encrypted cookies, so it must never be turned back off. The start-up cost of the key-store read is measured by 025-NFR-010; on Linux without a keyring, the browser shows a notice (025-FR-018).

---

## Context Isolation

**Status**: ✅ ENABLED (required)

```typescript
// src/main/index.ts
// src/main/services/session/mainWindowHardening.ts
  contextIsolation: true,    // NEVER disable
  nodeIntegration: false,    // NEVER enable
```

### What Is Context Isolation?

Creates separate JavaScript execution contexts for:
- **Main World**: Renderer process (user content, web code)
- **Isolated World**: Preload script (privileged APIs)

### Why It Matters:

Without context isolation:
- Malicious web content can access Node.js APIs
- XSS attacks can escalate to arbitrary code execution
- Prototype pollution can compromise entire app

### contextBridge Pattern:

All IPC communication uses `contextBridge.exposeInMainWorld()`:

```typescript
// src/preload/index.ts – one bridge module per domain, composed into `api`
const api = {
  file: fileBridge, // e.g. readFile: (request) => ipcRenderer.invoke(FILE_CHANNELS.readFile, request)
  // ... more bridges
}
contextBridge.exposeInMainWorld('electron', electron) // `shell` only
contextBridge.exposeInMainWorld('api', api)
```

Renderer can ONLY access exposed APIs, never raw `ipcRenderer` or Node.js. The main window gets exactly two globals, `api` and `electron`, and `window.electron` carries only `shell` – `src/preload/surface.test.ts` pins both. (In an unpackaged E2E run a third, `__ERFANA_FORCE_CRASH__`, can appear – see [Crash Injection](#crash-injection-erfana_e2e_force_crash).)

---

## Content Security Policy (CSP)

**Status**: ✅ STRICT

```html
<!-- src/renderer/index.html -->
<meta http-equiv="Content-Security-Policy"
      content="default-src 'self';
               script-src 'self';
               style-src 'self' 'unsafe-inline';
               font-src 'self' data:;
               img-src 'self' https: data:;
               object-src 'self';
               frame-src 'none';" />
```

### Policy Breakdown:

| Directive | Value | Rationale |
|-----------|-------|-----------|
| `default-src` | `'self'` | All resources from app origin only |
| `script-src` | `'self'` | No inline scripts, no external JS (prevents XSS) |
| `style-src` | `'self' 'unsafe-inline'` | Inline styles needed for dockview dynamic styling |
| `font-src` | `'self' data:` | App fonts + data URIs (Monaco editor) |
| `img-src` | `'self' https: data:` | App images + HTTPS external + data URIs (ImageViewerPanel base64, DOCX export SVG-to-PNG) |
| `object-src` | `'self'` | Written out, never `'none'`: on Erfana's own engine `'none'` blanks every browser tab (engine plan S2) |
| `frame-src` | `'none'` | The main window has exactly one frame, which the `<webview>` attach gate relies on (engine plan S2, G-12) |

**Main window, one frame (engine plan S2).** Besides `frame-src 'none'`: the Markdown sanitize schema allows no frame-like or custom element (guard test in `src/shared/markdown/previewPipeline.test.ts`); no renderer file may create `object`, `embed`, `iframe`, `frame`, `frameset`, `webview`, `portal`, `fencedframe` or `applet`, by DOM call or JSX (lint, `RENDERER_NO_SUBFRAME_SELECTORS` in `eslint.config.mjs`); every `webContents` that is not the main window refuses `will-attach-webview`; and the main window refuses a sub-frame `will-frame-navigate` (`src/main/services/session/mainWindowHardening.ts`). Measured on Electron 44: a scripted `src` frame (`data:`, `file:`) is blocked by the CSP and ends empty with an opaque origin, and Electron sends no `will-frame-navigate` for it. `frame-src` does not cover `about:srcdoc` (or an empty frame), and Electron sends no `will-frame-navigate` for it, so the main-window frame watch closes that gap ([#614](https://github.com/qodeca/erfana/issues/614), plan S11): on `frame-created` it removes every sub-frame element of the main window before the frame's document runs (`src/main/services/session/mainWindowFrameWatch.ts`). `e2e/main-window-hardening.e2e.ts` checks that a scripted `src` frame and a scripted `srcdoc` frame are both removed.

### Why `'unsafe-inline'` for Styles?

Dockview (tab/panel library) generates inline styles dynamically. This is **safe** because:
- Only CSS, not JavaScript
- No `eval()` or code execution
- Controlled by trusted library code

### HTML Rendering Notes:

Markdown preview allows HTML rendering with strict sanitization:

- `<img>` tags can load from HTTPS sources (Unsplash, CDNs, etc.)
- HTTP images are blocked by CSP (security)
- `data:` URI images are allowed – required by ImageViewerPanel (renders local images as base64 via `FileService.readImage`) and DOCX export (SVG-to-PNG canvas pipeline in `svgToImage.ts`). The sandboxed renderer cannot access `file://` URLs, so base64 data URIs are the secure transport mechanism for local image data from the main process.
- Local images referenced from a Markdown file (`![logo](./assets/logo.svg)`) are read through `markdown-image:read`, which is sender-gated and confined to the open project in main. Images outside the project, absolute paths and `file:` addresses are not loaded and show their alt text (#71).
- Dangerous tags/attributes sanitized by `rehype-sanitize` + `hast-util-sanitize` (allowlist schema); Mermaid sanitizes its own SVG output with DOMPurify. App code does not import DOMPurify directly.

### Sub-frames in the main window (#614)

`frame-src 'none'` stops a frame that loads a URL, but not a scripted `<iframe srcdoc>` or an empty `<iframe>` (`about:blank`): both load with the app's origin, and the parent can run a `'self'` script in them. Creating one needs script already running in the main window, so this is defence in depth. A main-side watch ([`mainWindowFrameWatch.ts`](../src/main/services/session/mainWindowFrameWatch.ts)) logs every sub-frame of the main window on `frame-created` (origin class only) and removes it: one fixed script, run in the new frame with the frame's own built-ins, takes its element out of the page before the frame's own scripts run (measured on Electron 44, stock 46 and the erfana-engine 46 build; `e2e/main-window-frame-watch.e2e.ts`). A `<webview>`'s inner frame is kept. This is an owner-approved exception (2026-12-20) to the #499 `executeJavaScript` guard. Residual: the parent can reach the frame's first, empty document in the task that created it, with its own powers only. Trusted Types was assessed and not adopted for now: [Trusted Types assessment](./security/trusted-types-assessment.md).

### One DOMPurify copy, at a pinned minimum

Mermaid and Monaco both bundle DOMPurify, and as `devDependencies` neither shows up in `npm audit --omit=dev`, so the build checks the output instead:

- The `dompurify` override in `package.json` (`^3.4.17`) lifts every npm copy, Mermaid's included.
- Monaco 0.55.1 vendors its own DOMPurify 3.2.7, which the override cannot reach and which misses several fixed advisories. `electron.vite.monaco-dompurify.ts` redirects that vendored import to a module that builds Monaco its **own instance** from the npm code (`purify(window)`), in the build, the test runner and the dev server. One copy of the code ships, and Monaco's `removeAllHooks()` can no longer wipe Mermaid's hooks.
- `assertSingleDompurify` in `electron.vite.config.ts` fails the renderer build when the bundle holds anything but exactly one DOMPurify copy, or one older than 3.4.17.

### The rasterize harness has its own, stricter CSP (#73)

`src/renderer/imageExport.html` is a second renderer entry – the hidden window that decodes an image for export – and it carries its **own** policy, deliberately not the one above:

```
default-src 'none'; script-src 'self'; img-src blob:; style-src 'unsafe-inline';
connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'
```

Two differences are load-bearing. `img-src blob:` (the app policy has no `blob:`) is what lets an SVG decode at all, since the SVG path loads through `URL.createObjectURL`. `object-src 'none'` closes the `<object>` / `<embed>` route, which loads an SVG **as a document** and does execute script – the harness loads untrusted SVG only as `<img src=blob:…>`, Chromium's secure static mode. That rule is enforced by CSP *and* by lint, so a future one-line change cannot quietly reopen it: an ESLint block scoped to `src/renderer/src/imageExport/**` bans `innerHTML` / `outerHTML` / `insertAdjacentHTML`, `document.write`, `DOMParser`, `eval` and any runtime import from outside the folder (type-only imports are exempt, being erased by the compiler). The matching ban on *creating* an `object` / `embed` / `iframe` element lives in the renderer-wide `no-restricted-syntax` block instead – flat config replaces a rule wholesale rather than merging, so a second `no-restricted-syntax` declaration in the folder block would silently disable that block's other selectors for this folder. The window additionally runs in its own in-memory session with a deny-all `webRequest` allow-list installed before the window exists – see [API services – features § ImageExportService](./api-services-features.md#imageexportservice).

See [HTML Rendering](./rendering/README.md) for details.

---

## Input Validation

### Filename validation (#161, Phase 2)

`src/main/utils/validateFilename.ts` provides cross-platform filename validation wired into `FileService.createFile`/`createFolder`/`rename` (throws `AppError(INVALID_FILENAME)`) and `PdfService`/`DocxService` (silent transform via `deriveSafeFilename`). Security-relevant rejections on **every platform** (not just Windows):

- **Unicode bidi-override chars** (U+202A–202E, U+2066–2069, U+200E, U+200F) – prevents Trojan-Source RTL extension spoofing (`cod‮gnp.exe` displaying as `codexe.png`)
- **C0 control chars** (0x00–0x1F)
- **Empty / whitespace-only** filenames

Windows-only rejections: reserved basenames (CON, PRN, AUX, NUL, COM1-9, LPT1-9), forbidden chars `<>:"/\|?*`, trailing dots/spaces.

**Separators are refused, not stripped (v0.22.0).** A new name that holds `/`, `\` or NUL, or is `.` or `..`, fails the IPC schema (`entryNameField` in `src/shared/ipc/file-schema.ts`), so the name the user typed is the name that is used. The older separator strip in `FileService.createFile`/`createFolder`/`rename` stays behind it as a second line, so a traversal string such as `../../etc/passwd` can never reach `join()`.

### Zod schema validation

The newer IPC domains validate inputs with **Zod schemas** (`src/shared/ipc/*-schema.ts`); some older handlers (for example `git-handlers.ts`, `settings-handlers.ts` and `shell-handlers.ts`) still check their arguments by hand. Pattern: parse args at handler entry – the newer domains use strict objects, so an unknown key is refused – then check every path argument in main before any FS operation. See `src/main/ipc/file-handlers.ts` for canonical examples.

### Validation rules

1. **Type validation**: Zod checks types where a domain has a schema, and strict objects refuse unknown keys
2. **Paths**: resolved and confined in main, never compared as strings (next section)
3. **Allowlists**: accept known good values (protocols, permission types, channel shapes) rather than block known bad ones
4. **Length limits**: names and paths are bounded – 255 characters for an entry name (`ENTRY_NAME_MAX_CHARS`, in the schema) and 32,767 for a path (`MAX_PATH_CHARS`, checked in main by `resolveConfinedPath`)

### Path confinement in main

Since v0.22.0 every `file:*` channel that takes a path is registered with `registerConfinedHandle` (`src/main/ipc/confinement/`). For each call the order is: the [sender gate](#sender-frame-gating), the argument schema, then `resolveConfinedPath` once per path argument, then the handler. The handler never sees an unchecked path and never runs a `stat` of its own first. A unit test walks every registered channel to make sure each path argument is listed.

`resolveConfinedPath` resolves the path against the open project's canonical root instead of comparing strings, because `..` segments, symlinks, junctions, drive aliases and letter case all change where a path lands. Paths are matched by whole folder names, so `my-project-old` is not inside `my-project`. It has three modes:

| Mode | Used for | What it checks |
|---|---|---|
| `project` | read, write, list, find, create, copy target, reveal, Markdown images, terminal `cwd`, the target of a copy or move from outside | The nearest existing ancestor of the whole path is canonicalised and must lie inside the root. Links are followed, so a **write through a link** that points outside the project is refused, as reads already were. A read, save or watch may also reach a file outside that the user opened from the terminal (below) |
| `project-entry` | delete, rename, move source; copy source (alongside a `project` check) | The same walk on the parent folder; the last segment is kept literal, so a link inside the project can be renamed or deleted **as a link** and nothing outside is touched |
| `external` | open project, `getStats`, `exists`, `validatePath`, `useFromTerminal`, `validateExternal`, the source of a copy or move from outside | Form checks only; `getStats`, `exists`, `validateExternal` and the outside sources also refuse a path that looks inside the project but resolves out of it. `validatePath` and `useFromTerminal` refuse a Windows network path outside the project before the disk is asked, because asking would send the user's credentials to the server the text names |

Every refusal happens before the caller's first `stat`, and an outside path gets the same answer whether or not it exists, so the check does not leak which outside files exist. A file the user may not read (Windows "Deny Read") is refused as "permission denied".

**Files outside the project, opened from the terminal** ([ADR 0015](adrs/0015-files-outside-the-project-opened-from-the-terminal.md)). A click on a printed path goes to `file:useFromTerminal`. Main shows a native warning before the first file outside the project, once per session (one window process), and refuses system folders without a question (`src/main/utils/systemPathBlock.ts`; files of the open project are exempt). What it then lets in is narrow (`src/main/services/outsideFiles.ts`):

- one file, never its folder: the pair of the path the user opened and the real path it led to. A link inside a project that leads to the same file stays refused, unless the user opened that link;
- only while that project session is open: a switch, a close or a window reload ends it;
- only on the channels that opt in (`outside: 'opened'`): `file:readFile`, `file:readImage` and the `file-watch:` channels `subscribe`, `probe`, `readText` and `writeText` (the last one only with the generation of the project the file was opened in). When the opened name is a link, the question shows the real file too, and a message names it each time. Write through `file:writeFile`, delete, rename, move, copy, create and folder listing stay closed.

Left over: a parent folder swapped for a link between the check and the access can redirect it ([technical debt F19](technical-debt.md)), here also in shared folders such as `/private/tmp`.

The same project check applies to `terminal:create`: its strict `{ cwd?, cols, rows }` request cannot name the shell or its environment, and a `cwd` it sends must be an existing folder inside the open project (with no project open, the terminal starts in the home folder). Each terminal answers only to the window that created it. This keeps the request honest; it does not confine the shell, which runs with the user's rights and can `cd` anywhere afterwards.

**Project roots.** `validateProjectPath` and `assertAcceptableProjectRoot` (`src/main/utils/pathSecurity.ts`) refuse as a project the top of a drive or volume (`/`, `C:\`), the top of a network share, system folders (since v0.22.0 on Windows too: the Windows, Program Files and ProgramData folders) and sensitive folders in the home folder such as `.ssh`, `.gnupg` and `.aws`. On Linux the list also has `/boot`, the `/lib` folders, `/sys`, `/root` (unless it is the user's own home, as in a container), the keyring folders, and the Chrome, Chromium, Edge, Brave and Firefox profiles, their snap and Flatpak folders included; the sensitive folders are looked for under the home folder's real path too; `/var/home` stays allowed, because Fedora Silverblue and Bazzite keep the users' home folders there. `assertAcceptableProjectRoot` runs on the canonical path, so a link or junction that leads to such a place is refused as well – every file under such a root would count as part of the project.

---

## Build Configuration

### electron-builder Version

**Current**: 26.18.0 (`package.json` devDependency, exact pin). The workaround below was recorded for 26.0.0; whether 26.18.0 still needs it has not been re-checked

**Known Issue**: electron-builder 26.0.0 has a [known bug](https://github.com/electron-userland/electron-builder/issues/8068) with npm's dependency flattening that causes builds to fail with:

```
ENOENT: no such file or directory, scandir 'node_modules/aproba'
```

**Root cause** (as recorded for 26.0.0 – `canvas` is no longer in the lockfile, so this chain no longer resolves today):
- `aproba` is a deep transitive dependency: `jsdom → canvas → @mapbox/node-pre-gyp → npmlog → gauge → aproba`
- npm flattens dependencies to top-level, but electron-builder 26 expects nested structure
- Dependency scanner fails when transitive devDependency isn't found in expected location

**Workaround**: automated. `npm run build` runs the `prebuild` script (`node scripts/prebuild.mjs`) first, which writes the stub `node_modules/aproba/package.json` with Node's own file API, so it also works in `cmd.exe` on Windows – nothing to run by hand.

**Why electron-builder 26**:
- ✅ Full support for Electron 46.x (`46.0.0-beta.8` in `package.json`, pinned exactly, 46.0.0-beta.8 in the lockfile)
- ✅ Applies fuses correctly with `afterPack` hook
- ⚠️ Still runs the stub step above on every build

**Note**: The stub directory only needs to exist during build and can be safely deleted afterward. It's not included in the final app package.

### Architecture Builds

**Current strategy**: macOS ships a single Apple Silicon (arm64) DMG. Intel (x64), the `.zip` target, and the Windows portable `.exe` were dropped in v0.11.2.

**Why arm64 only?**: Apple Silicon is the sole macOS target; the `.zip` only fed the disabled Squirrel.Mac auto-updater (`publish: null`). A universal binary was never adopted because per-architecture fuses (applied in `afterPack`) rewrite each slice's code signature, and electron-builder's universal merge requires byte-identical files across slices.

**Artifacts**:
- `erfana-{version}-arm64.dmg` – Apple Silicon DMG – end-user distribution
- `erfana-{version}-setup.exe` – Windows NSIS installer – end-user distribution

See [`build/architectures.md`](./build/architectures.md) for the full rationale.

---

## IPC Security Checklist

Shipped: contextBridge on all IPC; a process-wide sender gate on every global handler (`registry.ts`, below); Zod input validation on every handler that accepts a payload (the payload-free `system:openScreenRecordingSettings` and `system:relaunchApp` have nothing to validate and rely on sender-frame gating instead – see below); every `file:*` path confined in main ([Path confinement in main](#path-confinement-in-main)); one checked route for every URL handed to the OS ([External links](#external-links)); TypeScript + Zod type safety; error messages sanitised at the IPC boundary. Pending: rate limiting; permission system for destructive operations.

---

## Sender-frame gating

Zod answers "is this payload well-formed?". It cannot answer "did this call come from our own window?". For channels that reach OS-level capabilities, the second question is the one that matters – and for the payload-free `system:*` channels it is the **only** guard, because there is no payload to validate.

### The process-wide gate (`registry.ts`)

Every handler on the global `ipcMain` is registered through `registerHandle` / `registerHandleOnce` / `registerOn` / `registerOnce` in [`src/main/ipc/registry.ts`](../src/main/ipc/registry.ts), which checks `isTrustedAppSender` before the listener runs. An untrusted `invoke` is rejected with an error and logged; an untrusted `send` is dropped and logged. No library keeps a listener of its own there: the log library is loaded through its `node` entry, which has none, and the one of `electron-store` is removed as soon as the settings store is built (`removeUngatedLibraryListeners`); `e2e/app-launch.e2e.ts` checks both. An ESLint `no-restricted-imports` rule keeps `ipcMain` from being imported anywhere else in `src/main/`, so a new handler cannot skip the gate by accident. `isTrustedAppSender` is the same decision as `isTrustedSender` below, except that it ignores the URL's fragment and query, so the screenshot overlay windows (the same bundled entry with a route hash) still reach `logging:log`.

Not covered, on purpose: frame-scoped listeners on `webContents.ipc` / `webContents.mainFrame.ipc` – the image-export harness, the screenshot overlay's selection channels and the preview page's link channels. They never touch the global `ipcMain`, and each carries its own per-call token or frame check.

The handlers listed below add the stricter `isTrustedSender` on top of this gate.

### `isTrustedSender` (shared predicate)

`isTrustedSender(event)` in [`src/main/ipc/senderValidation.ts`](../src/main/ipc/senderValidation.ts) accepts a call only when all three hold:

1. **One of Erfana's own windows.** `event.sender` is a `webContents` registered in [`src/main/ipc/appWebContents.ts`](../src/main/ipc/appWebContents.ts) where the window is created – the main window and the screenshot overlays – and its id is dropped when it is destroyed. A URL only says what a frame loaded, so a page that loads the renderer entry file in any other `webContents` is refused (spec 025, 025-NFR-001). Rules 2 and 3 still apply on top; neither replaces this one. `isTrustedAppSender` and the session permission handlers apply the same identity rule.
2. **Top-level frame.** `event.senderFrame` exists and `frame.parent === null` – any iframe or sub-frame is rejected.
3. **Exact expected origin.** In development (`is.dev && ELECTRON_RENDERER_URL`) the sender's origin must equal the electron-vite dev-server origin. In production the sender URL must equal `RENDERER_FILE_URL` – `pathToFileURL(join(__dirname, '../renderer/index.html'))`, mirroring the exact `mainWindow.loadFile` call in `src/main/index.ts`. An arbitrary `file://` URL is **not** accepted, and the dev branch is unreachable in a production build because it is gated on the same condition that decides which URL the window actually loads.

Consumers: `clipboard-handlers.ts` (`clipboard:readText` / `clipboard:writeText`), `file-handlers.ts` (`file:revealInFileManager`), `claude-status-handlers.ts`, `system-handlers.ts`, `image-export-handlers.ts` (`image-export:run`, #73 – the gate runs **first**, before the payload is even parsed, so an untrusted sender never reaches the Zod parser, the filesystem or the save dialog), `browser-handlers.ts` (`browser:openFile`, #124, gate first in the same way), `markdown-image-handlers.ts` (`markdown-image:read`, gate first), `import-handlers.ts` (`import:toolStatus`) and `comments/file-comment-handlers.ts` (`file-comment:list`, `openDraft`, `save`, `release` – spec 024, gate first). The preview handlers run `isTrustedPreviewSender`, which delegates to `isTrustedSender` (entry #44 in [technical-debt.md](./technical-debt.md)); of those, `preview:navigate` and `preview:focusPage` (#124) also run it before the payload is parsed.

**Not** consumers: `pdf-handlers.ts` and `docx-handlers.ts`. The two document-export channels validate their payload and rely only on the process-wide gate above, not on the stricter `isTrustedSender`; adding it is recorded as entry #32 in [technical-debt.md](./technical-debt.md).

One known limitation, recorded rather than fixed: in **development** rule 3 compares the dev-server *origin*, not the full URL, so any page served from that origin satisfies the predicate – including the image-export rasterize harness. It is not reachable in practice (the harness preload exposes three verbs – `ready`, `onRender`, `postResult` – and no `ipcRenderer` handle, so it has no bridge to a gated channel) and production pins the exact file URL. Entry #33 in [technical-debt.md](./technical-debt.md).

### Why `system:*` needs it most

`system:relaunchApp` notes the restart and calls `app.quit()`; `app.relaunch()` runs in `before-quit` when the shutdown starts, and a cancelled quit forgets the restart. That is a renderer-triggerable process restart – without the gate, an injected frame could drive a boot loop. `app.quit()` (not `app.exit()`) is used deliberately so `before-quit` still runs and releases the project lock, watchers and PTYs.

`system:openScreenRecordingSettings` calls `shell.openExternal` on a **fixed module-level constant**:

```
x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture
```

No part of that URL comes from the renderer, so there is no arbitrary-URL or protocol-injection surface. The handler also no-ops off `darwin` (Screen Recording is a macOS TCC concept). Note that only *this* handler is platform-gated – `system:relaunchApp` runs on every platform.

### Screenshot: a stricter local variant

`screenshot-handlers.ts` defines its own `validateMainRendererSender`, which delegates to `isTrustedSender` and guards every public screenshot channel (`capture`, `getDisplays`, `getCapabilities`, `getScreenPermission`, `enumerateWindows`). It must also exclude the app's **own** per-display area-select overlay windows: they are registered Erfana windows, but they load the renderer entry with a route hash, so the exact-URL rule keeps them out of the public capture API. Rejections fail closed (empty display list, `supported: false`, `'unknown'` permission, `SCREENSHOT_FAILED`) and are logged.

The overlay windows have their own, tighter channel path: `screenshot:areaSelected` / `screenshot:areaCancelled` are attached per capture to each overlay's `webContents.mainFrame.ipc` (never global `ipcMain`) and every payload must carry that round's freshly minted UUID token – with one deliberate exception, the overlay's one-way `logging:log` forward (#60), which is untokenised because it carries a log record rather than a capture command and is re-validated main-side by the same `LogEntrySchema` as the editor window's entries.

### macOS usage-description strings

`electron-builder.yml` declares the TCC purpose strings under `mac.extendInfo`, including `NSScreenCaptureUsageDescription` ("Erfana captures screenshots you insert into notes and terminals.") alongside `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSDocumentsFolderUsageDescription` and `NSDownloadsFolderUsageDescription`. Without the screen-capture entry macOS shows an unexplained prompt, and a missing purpose string is a notarisation/UX liability rather than a bypass.

---

## External links

`src/main/utils/openExternalSafe.ts` is the **only** module that calls `shell.openExternal`; ESLint syntax selectors refuse any other call site, including a destructured or aliased one. Clicks, middle-clicks, links in the terminal opened with Cmd/Ctrl-click (a plain click opens an Erfana browser tab, spec 025), the HTML preview's external links and pages that try to open a new window all go through it. Before anything opens, `parseExternalUrl` (`src/main/utils/externalUrl.ts`) requires:

- a string of at most 2,048 characters that parses with `new URL()`;
- a protocol in `EXTERNAL_PROTOCOLS` (`src/shared/linkProtocolPolicy.ts`): `http:`, `https:`, `mailto:` and `tel:` only – so `file:` and `ftp:` links no longer open;
- no user name or password in the URL, and no network-share shape (`\\host\share`, `//host/share`, a backslash in the host).

A `mailto:` link is rebuilt from its parts and keeps only `to`, `cc`, `bcc`, `subject` and `body`, because mail clients act on extra fields such as `attach`. What was checked is what gets opened: the handler opens the normalised `href`, not the raw input. A refusal is logged by type and length, never by the URL itself.

The fixed `x-apple.systempreferences:` URL that `system:openScreenRecordingSettings` opens is a module constant, not renderer input (see above).

### Links a program marks in the terminal (OSC 8)

A program can mark any text in the terminal as a link (the OSC 8 escape sequence), so the text can differ from where the link goes. Only `http`, `https` and `file` links are followed; any other scheme is dropped: its text stays plain and is not a link.

- **Web links.** Before the first one opens, main shows a native dialog with the address and, on its own line, the website (`terminal:confirmHyperlink`, `src/main/ipc/terminal-link-handlers.ts`). Cancel is the default. It asks once per session (one window process); a Cancel is not remembered. An accepted link opens like any other terminal link.
- **`file` links.** Main turns the address into a local path (`terminal:resolveFileLink`) and refuses one that names another computer. The path then takes the same way as a printed one, with the question before a file outside the project.

Both channels are gated with `isTrustedSender`, and no address is logged. An address printed as plain text opens without a question: what the user sees is where it goes.

## Browser permissions and navigation

- **Permissions.** Without a handler Electron grants every permission request. `installDefaultSessionPermissions` (`src/main/services/session/defaultSessionPermissions.ts`) installs request and check handlers on the default session that allow exactly one thing: `media` for **video only** (the photo-capture camera), from the app's own top-level page. Audio-capable media requests, sub-frames and every other permission are refused. Clipboard goes through main and screen capture through `desktopCapturer`, so neither needs a page permission. The preview, PDF-export and image-export sessions install their own deny handlers.
- **Navigation and pop-ups.** `registerWebContentsBaseline` (`src/main/utils/webContentsBaseline.ts`) runs for every `webContents` at creation: a window-open request is always denied, and a navigation away from the current document is cancelled. A window that wants links to reach the OS (the main window) sets its own handler, which goes through `openExternalSafe`.

## Prompts to the terminal (#530)

Every prompt Erfana sends to the agent – from the editor, both previews, the built-in browser, Mermaid and the diagram chat – goes through one main-side write, `terminal:sendPrompt` (`src/main/services/terminal/promptSend.ts`). The renderer never writes a prompt's Enter.

| Control | What it does |
|---|---|
| Sender gate and owner check | `isTrustedSender` before the payload is read; a terminal of another window is answered like no terminal, with nothing read |
| One guard rule (`promptGuard.ts`) | Main reads the terminal's foreground process itself and refuses a **bare shell** or **no terminal** with nothing written |
| Two reads | The foreground is read before the paste and again before Enter; when it changed, Enter is held back and the answer is `pastedEnterFailed` |
| One paste | Control characters are stripped and the text goes in as one bracketed paste, so it cannot end the paste itself |
| No prompt in logs | A refusal logs kind, process name, start-up window and platform – never the prompt |

**Retired: the HTML preview's paste-only rule (D33, QG-7).** Until #530 the HTML preview's prompts were pasted but never sent with Enter, because they carry page text. The owner retired that rule on 2026-12-14 (design decision D9): HTML preview prompts are pasted **and sent**, like every other tab's, and the bare-shell guard above is the stop for the one case where Enter certainly does harm.

**Owner-accepted risk (2026-12-14, SEC-2): a target the read cannot see into is always sent to.** A wrapper in front (tmux, screen, ssh, sudo) or a foreground the read cannot name, or a read that failed, passes the guard. A prompt can therefore reach a shell running behind a wrapper and run there as commands. The owner chose "always send" so the agent flow keeps working under tmux and ssh; only a bare shell or no terminal blocks. The wrapper names the read knows (`WRAPPER_NAMES` in `promptGuard.ts`: ssh, mosh, mosh-client, sudo, su, doas, tmux, screen, zellij, script, byobu, docker, podman, kubectl, distrobox, distrobox-enter, vagrant, poetry) do not change the send; they make the dialog's target line warn that Erfana cannot see inside the wrapper (#530 QG-7 S1).

**Part of the same accepted risk: line breaks act as Enter wherever bracketed paste is not honoured.** A prompt goes in as one bracketed paste with every line break turned into `\r` (`src/shared/terminal/bracketedPaste.ts`). A program that honours bracketed paste – the agents, and modern shells with the mode on – keeps those line breaks as text until Erfana's single Enter. A program that does not – a shell or TUI with bracketed paste off, or whatever runs behind a wrapper – takes each `\r` as Enter, so a multi-line prompt can submit, or run, line by line before the final Enter. The bare-shell guard does not see behind a wrapper, so this is not stopped there; the send behaviour is unchanged (owner-accepted, SEC-2).

**Owner-accepted risk (2026-12-31): Windows cannot tell a program in front from a background job.** Windows has no foreground process group, so main looks for programs that the terminal's shell started ([how](terminal/README.md#the-running-program-on-windows)). In Git Bash one background job (`server &`) at an empty prompt reads as the program in front, and two or more read as unknown, or as the one Erfana last saw there alone. All of these pass the guard, so a prompt is sent, and the shell can run its lines as commands. PowerShell and cmd already worked this way for background programs of the shell.

The owner accepted the same risk on the same day for **a program the user did not put in the background**: in Git Bash, a script that starts a program, ends and leaves it on the terminal's console has the same effect until that program ends. A hostile script in a project can do this on purpose. In PowerShell and cmd a script does not cause this by accident; a hostile program can, by naming the shell as its parent. Git Bash cannot name the program in front (its `/proc` gives no foreground group, measured 2026-12-31), so main cannot tell the two apart. An empty Git Bash prompt with nothing left on its console is still refused; an `ssh-agent` started from it does not stay on the console (measured the same day).

**A child that looks older than its shell is not counted on Windows**, nor one whose start time this user may not read (`cutReusedParents`): Windows gives the pid of an ended process to a new one, and a shell then seems to run old system processes. One known limit: when the PC's clock is put back while a PowerShell or cmd terminal is open, a program started in the meantime can look older than its shell. Its prompts are then refused, and **Restart terminal** may end it without a question.

**Open owner item (UAT U1): the HTML preview pastes page text.** Explain, Ask, Change and Prompt from the HTML preview paste the picked element's HTML (raw `outerHTML`, up to 4,000 characters) into the agent's input, now with Enter, so text from an untrusted page reaches the agent directly. The templates fence it as a value, not as instructions, and the bare-shell guard applies; nothing else stands between them. The alternative on the table is the browser's way – write the capture to a file in main and paste only `@path` plus the reader's words – as a follow-up if the owner chooses it.

## Menu layer (#530)

Since the switch to Erfana's own engine (2026-12-24) a tab the user opens is a `<webview>` inside the window, so its menus, toasts and find bar are ordinary DOM on every OS and the layer is not used there. The layer serves the pages that are still native views: a tab a page opened, a popup window's page and the HTML preview.

On macOS and Linux, menus, dropdowns and toasts that reach over such a page are drawn in a **menu layer**: transparent `WebContentsView`s of Erfana's own, kept above the page view by `WindowViewStack` and sized exactly to each surface, so the page stays live around them ([ADR 0011, amended](adrs/0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md)). Windows, a layer that is not ready, and full-window surfaces keep the still-picture fallback. `ERFANA_MENU_LAYER=0` / `1` overrides the platform default (`menuLayerSupport.ts`).

| Control | What it does |
|---|---|
| Only Erfana draws there | A layer view loads only `menuLayer.html` and its own bundle; items arrive as data (labels, states, icon names), never markup |
| Locked-down session (`menuLayerSession.ts`) | Its own in-memory partition; a deny-all `webRequest` filter installed before the first view exists; every permission refused; sandbox, context isolation, no Node, no `<webview>`, no WebGL; navigation and `window.open` refused; strict page CSP |
| Frame-scoped IPC | The layer's two channels are on its own `webContents.ipc`, accepted only from its top-level frame at the URL it answered `ready` from, and parsed with a strict schema; it is not an app window, so it reaches nothing on the global `ipcMain`. The window's `menu-layer:*` channels are sender-gated to the main window |
| Input only at its own pixels | The view is sized to the open menu or toast; outside it, input goes to the page as before. A page cannot draw over the layer |
| Clickjacking guard (SEC-6) | Pointer presses are ignored for 500 ms after a layer is shown or its items change (`POINTER_GUARD_MS`), the window of ADR 0011 decision 16 |
| No consent prompts | Permission and approval prompts are never drawn in the layer; they stay in Erfana's toolbar |
| Find layer (interim, #530 UAT U11/U14) | A third layer view per window, in the same locked session, draws a **pointer-only copy** of the find bar over the page (`FindLayer.ts`, channel `menu-layer:find`). Typing and keys never go to it: they stay in the main window's own find field, and a press that focuses the view hands focus straight back. The 500 ms pointer guard is armed on every show. Exists only because the page is a native view; retired with the move to `<webview>` |

**Pinned read function `PICK_PATH` (#530, interim).** One more pinned DevTools-protocol function in `src/main/services/browser/cdp/cdpPickFunctions.ts`, registered with the others in `PICK_PAGE_FUNCTIONS`: it runs with `throwOnSideEffect: true` and only reads. It returns the element's place in its document as numbers only – the child-element index at each step down from the document element, a step into an open shadow root written as a negative number – and `null` when the element has left its document, sits in a closed shadow root, or a bound is passed (`PICK_CHAIN_MAX`, `PICK_ANCHOR_SIBLINGS_MAX`). It returns no page text. Main checks every number before using it. It serves the in-page Select mark below (`pick/pickPageMark.ts`).

## Select mark in the page (#530 U19, interim)

Spec 025 and [ADR 0007](adrs/0007-pick-overlay-engine-drawn-through-cdp.md) keep Erfana's code and surfaces out of the page. **One exception stands until the browser tab moves to the Surface Embed engine with a Chromium outline change** (owner decisions 2026-12-17, #530 D5 and D5 interim; ADR 0007 amendment 2026-12-17; 025-FR-054, 025-NFR-001): Select mode's **selected mark** – the selected element's line and its "…" bubble, or the bubble alone after selected words – is drawn **inside the page**, so it stays glued to the element while the page scrolls. Drawn outside the page, it trails the page's scrolling and jumps, which the owner did not accept. **Ended on Erfana's own engine:** its overlay draws the outline and nothing is added to the page. The in-page mark is only the fallback for an engine build without that change.

**End condition (engine plan S5).** The exception ends per engine, not at the move: it ends where the **outline patch is present**, and the in-page mark stays as the fallback where it is not. The patch (fix 4) is droppable, so Erfana asks once per CDP session: the pinned `Overlay.clearPersistentOutlines` with no parameters, sent through the allow-list while pick mode is on. An answer means the engine draws the outline; Chromium's "method not found" (JSON-RPC `-32601`) means it does not. Electron passes on only the message, so the code also matches Chromium's exact text `'Overlay.clearPersistentOutlines' wasn't found` (`src/main/services/browser/cdp/cdpOutlineSupport.ts`). Any other failure keeps the in-page mark for that call and asks again next time. `e2e/browser-outline-support.e2e.ts` checks the real answer on the engine under test; on stock Electron 44 it is that text. **Status (A6): ended on the own engine.** Where the check answers `present`, Select mode draws the hover and the selected element's line as the engine's `hover` and `selected` persistent outlines (`src/main/services/browser/pick/pickEngineOutline.ts`), the in-page mark refuses to show (`pickSelectedMarks.ts`), and the "…" bubble stays on Erfana's band (host-drawn, the first-release default O-12). A capture stops the painting with `Overlay.setPersistentOutlinesHidden` before its screenshot and until its menu closes; Select mode's end clears every outline and lifts the hiding while pick mode still lets the commands through. `e2e/browser-select-outline-engine.e2e.ts` proves it on the own engine, on the native view and on `<webview>`: the outline is in the page's own `capturePage` image, a MutationObserver set before Select mode sees 0 records, the capture's still image has no line, and the outlines are gone after Select mode; on stock Electron the same test sees the in-page mark's records (the fallback). The three outline commands and their pinned parameters are in [Gate as built](#gate-as-built-engine-plan-s4-s5).

| Control | What it does |
|---|---|
| One node, only while something is selected | One plain node under the document element, added when an element or words are selected and removed when the selection goes, at the end of Select mode, and on its own when main stops asking about it (`pickPageMarkScript.ts`) |
| What the page can see | That the node exists, and its position and size – so it can tell that something is selected and where. It can hide, move or remove it. It cannot read the node's parts (a **closed** shadow root) or the script's state (Erfana's **isolated world**) |
| What goes in | The script is built only from numbers and `#rrggbb` colours main checked; the element is named by `PICK_PATH`'s child indexes, never by page text. No markup is parsed; styles are set through the CSSOM |
| What comes back | Geometry only – the element's box and the bubble's place, each a checked finite number. Main decides what is selected, what a press on the bubble opens and what is captured; a page that moves the bubble can only make a press there select, as anywhere else |
| Not in a capture | The node leaves the document before every screenshot and the capture's element reads (`PickPageMark.conceal`, called from `pickCaptureTake.ts`) and comes back after |
| Fallback outside the page | An element in a frame or a closed shadow root, or a script that fails or does not answer, gets the mark on the band outside the page, as before. The hover outline is never in the page |
| Not put back by itself after a capture | Once a Select menu closes and the page runs again, the mark stays on the band outside the page until the next pointer move, press or wheel in the page, and only then goes back into the document (owner decision 2026-12-18, "delay the mark"). A node added with no pointer event made the engine work out the hover again at a stale point, which closed a page's own hover menu (`pickSelected.ts`) |

**Accepted cost.** A page can detect that Erfana is selecting on it, and spec 025-AC-073's "nothing in the page" check fails for the mark until the Chromium change; the owner accepted both (2026-12-17). The decision log asks for a security review of `pickPageMark*.ts` in the final review of #530.

**Selecting freezes the page (#530 D9).** The click or key that selects also freezes the page with the existing freeze ([ADR 0008](adrs/0008-freeze-with-debugger-pause-after-capture.md) amendment 2026-12-17), behind the same page-call gate, and keeps pointer moves and the wheel from it until the selection is cleared or Select mode ends. No new channel or page function is involved.

## Logs and redaction

Log files live under `~/.erfana/logs`, and a user may attach them to a bug report, so they must not carry what a user typed or where their files are:

- **User-typed names.** `redactUserInput(message, code)` (`src/main/utils/redactUserInput.ts`) replaces a user-supplied value such as a filename with `[redacted-filename]` before `logger.error`. The toast the user sees keeps the full value.
- **Paths.** `redactPath()` keeps only the last segment (`[redacted]/secret-project`), and quoted absolute paths inside error messages become `[redacted-path]` (`src/shared/redactQuotedPaths.ts`). Since v0.22.0 this also covers a failed save and a folder that disappeared while the tree was read.
- **Content.** Terminal output is logged by size only, and opening a document no longer logs its first 100 characters.
- **Crash fallback.** Unhandled main-process errors also go to `crash.log` (rotated at about 1 MB, two files kept) with absolute paths removed, so a crash is recorded even when the main logger could not start.
- **Log injection and floods.** Line breaks and other control characters cannot fake extra log lines, overlong messages are shortened, and the renderer's log records are capped per sender in each 10-second window, with a note about what was dropped.

The HTML preview's diagnostic signals follow the same rule: length-bounded and control-character-stripped (see [HTML preview](#html-preview)).

---

## Known vulnerabilities

Run `npm audit` to check. **Policy**: zero high/critical production advisories at release. Pre-release: `npm audit --omit=dev --json` and diff against the previous release's table of accepted exceptions (the `### Accepted exceptions for v<version>` heading below). A release with no such table shipped with no accepted exceptions, so every advisory the audit reports is new.

**Current state** (audited 2027-01-01, after the library updates of that day): **5 high** production advisories block v0.30.0, unless they are fixed or recorded as accepted exceptions ([#61](https://github.com/qodeca/erfana/issues/61)). All five come through the Word export library; [#759](https://github.com/qodeca/erfana/issues/759) tracks its replacement. `npm audit --omit=dev` reports **8** in total: 5 high and 3 moderate. Four of the high ones are accepted for v0.30.0-beta.1 only ([table below](#accepted-exceptions-for-v0300-beta1-owner-decision-2026-12-30)). `css-select` is newer than that table and is not accepted. The highest-rated advisories per package:

| Package | Severity | Advisory | Fixed in | How it gets in |
|---|---|---|---|---|
| `@turbodocx/html-to-docx` | high | Through `htmlparser2` and `html-minifier-terser` | As those two | Direct |
| `htmlparser2` | high | Through `domutils` | As `domutils` | Through `@turbodocx/html-to-docx` |
| `domutils` | high | GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr | after 4.0.2 | Through `htmlparser2`; `@turbodocx/html-to-docx` 1.25.0 still pins 3.2.2 |
| `css-select` | high | Through `domutils`; its `css-what` has GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942 and GHSA-9j36-46c5-8qff (moderate) | As `domutils`; `css-what` after 8.0.0 | Through `@turbodocx/html-to-docx`, new in 1.25.0 |
| `html-minifier-terser` | high | GHSA-8hjf-fpv2-qp3w, GHSA-fqqw-8w82-9whr | No fixed release; 8.0.0 is the latest | Through `@turbodocx/html-to-docx` |
| `semver` | moderate | GHSA-rfgr-cjwv-66j6 | 7.8.6 | Through `electron-store` and `electron` |
| `terser` | moderate | GHSA-6jpm-p5cq-9q44 | 5.51.3 | Through `@turbodocx/html-to-docx` |

Whether an attacker can reach any of these flaws through Erfana has not been analysed.

**At v0.23.1** (audited 2026-10-28, at the tag): `npm audit --omit=dev` reports **0** production advisories, and the full tree (`npm audit`) reports 0 as well. All three v0.22.0 advisories below are cleared: at that tag the tree resolved `electron` 44.9.3, `zod` 4.6.7 and `fast-uri` 3.1.9, each at or past its fixed release.

**Later** (audited 2026-11-01): `npm audit --omit=dev` reports **1** high advisory – `follow-redirects` 1.16.0–1.16.1, GHSA-mrwp-f3q8-3g9p. The full tree (`npm audit`) reports 37 (4 high, 31 moderate, 2 low). Fixed in v0.24.1 (`follow-redirects` 1.16.2).

**At v0.22.0** (audited 2026-10-25, at the `v0.22.0` tag): `npm audit --omit=dev` reported **3** production advisories – **2 high** and **1 moderate** – all published before the tag was pushed, so v0.22.0 shipped with them open. No accepted-exception table was recorded for v0.22.0. Each has a fixed release:

| Package (shipped) | Advisory | Severity | Fixed in | Where Erfana reaches it |
|---|---|---|---|---|
| `electron` 44.9.0 | GHSA-jr5w-w6x2-84p9 – mitigation for compromised eMudhra intermediate certificates | high (CVSS 7.4) | 44.9.1 | The runtime's TLS certificate trust, for every HTTPS request the app or a preview makes |
| `zod` 4.6.5 | GHSA-mrhx-c7xc-m3w5 – memory exhaustion while validating oversized constrained collections | high (CVSS 7.5) | 4.6.6 | The IPC schemas in `src/shared/ipc/*-schema.ts`, which parse every handler payload |
| `fast-uri` 3.1.8 | GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp – URI scheme, host and path parsing flaws | moderate (CVSS ≤ 6.1) | 3.1.9 | Transitive: `electron-store` → `conf` → `ajv`. Erfana creates its store without a `schema` option (`SettingsService.ts`) |

**On `develop` since PR #239** (2026-10-25): `zod` is 4.6.7, which clears GHSA-mrhx-c7xc-m3w5, so `npm audit --omit=dev` there reported **2** (1 high `electron`, 1 moderate `fast-uri`). Both were tracked in [#409](https://github.com/qodeca/erfana/issues/409).

The reachability column says where the package runs, not that a flaw is exploitable there – that analysis has not been done. The full tree (`npm audit`, same day) reported 14 (2 critical, 5 high, 5 moderate, 2 low).

**After v0.20.1** (audited 2026-10-18): `npm audit --omit=dev` reported **0** production advisories. The four v0.20.1 highs were cleared (see below), `chokidar` 5.0.0 took `braces` (GHSA-vfj7-8cjw-p6xm) out of the production tree, and `fast-uri` moved to 3.1.8 (GHSA-hrr3-gc8f-f4qj, a lock-only update inside `ajv`'s range). The full tree then reported 28 (2 critical, 11 high, 12 moderate, 3 low); all of them ran only while dependencies install or the app builds, or under the test runner, and never shipped.

**At v0.20.1** (audited 2026-10-01): **4 high** production advisories – `electron`, `extract-zip`, `@llamaindex/liteparse` and `sharp` – accepted under the dated exception below, plus **1 moderate**, `fast-uri` (GHSA-hrr3-gc8f-f4qj, host case normalization, CVSS 4.8). The former `mermaid → langium → chevrotain` moderate advisories no longer count against production because Monaco and Mermaid moved to `devDependencies` in v0.11.0 (#206 – pre-migration PR, no longer resolves on the public repo); `axios` and `fast-uri` high-severity advisories were patched in v0.11.2.

### Accepted exceptions for v0.30.0-beta.1 (owner decision 2026-12-30)

A dated exception to the policy above, for this beta only: it ships with these seven production highs open. `npm audit --omit=dev` on 2026-12-30 reports 10 advisories – 7 high, 2 moderate, 1 low. Whether an attacker can reach the flaws through Erfana has not been analysed.

| Package | GHSA id(s) rated high, or the path | What clears it |
|---|---|---|
| `parse5` | GHSA-wp8c-jm64-5g84 | 8.1.1 |
| `axios` | GHSA-6746-99mh-37fc | 1.21.0, through `@turbodocx/html-to-docx` |
| `probe-image-size` | GHSA-gvwc-5hr5-44p8 | A release after 7.4.0, through `@turbodocx/html-to-docx` |
| `domutils` | GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr | A release after 4.0.2; `@turbodocx/html-to-docx` 1.25.0 still pins 3.2.2 |
| `html-minifier-terser` | See `npm audit`; every version up to 8.0.0 is affected | No fixed release on 2026-12-30 |
| `htmlparser2` | Through `domutils` | As `domutils` |
| `@turbodocx/html-to-docx` | Through `htmlparser2` and `html-minifier-terser` | As those two |

### Accepted exceptions for v0.20.1 (owner decision 2026-09-26)

A dated exception to the policy above: v0.20.1 shipped with these four production highs open, to be fixed after the release.

| Package | GHSA id(s) | Where Erfana reaches it | Guard that limits it | Follow-up that clears it |
|---|---|---|---|---|
| `extract-zip` 2.0.1 | GHSA-jmr9-qjv8-65gv, GHSA-7pqw-9j4j-h8q3 | `src/main/utils/zipArchive.ts:21,45` (`extract()`), called from `src/main/services/WhisperModelManager.ts:373`. **Windows only**: extract-zip runs only for `archiveFormat === 'zip'` (`WhisperModelManager.ts:372`) | The guard that holds is the SHA-256 pin checked at download (`WhisperModelManager.ts:356`) and against the signed manifest (`WhisperModelManager.ts:339-345`), so the residual risk is the pinned archive itself (`whisper-assets.ts:103-106`). The name-only pre-pass (`validateEntries`/`assertSafeEntry`, `zipArchive.ts:48-113`) rejects absolute, drive-letter, UNC, ADS-colon and `..`-traversal entry names but does **not** cover the symlink-entry escape these GHSAs describe | Clears only when `zipArchive.ts` stops using `extract-zip` or adds its own symlink-entry check (tracked in #165); the Electron 39 → 44 upgrade does not clear this row |
| `@llamaindex/liteparse` 1.4.1 | via `sharp` | `src/main/services/import/converters/LiteParseConverter.ts:131,153` on user-selected PDF/Office/image imports | No guard beyond the byte cap (`LiteParseConverter.ts:114-117`, `validateFileForImport`) applies to the decoder flaws; exposure is limited to documents the user chooses to import. The cap bounds input bytes, not decoded pixels (see [Document import security](#document-import-security)) | `@llamaindex/liteparse` 1.x → 2.x |
| `sharp` 0.34.5 | GHSA-f88m-g3jw-g9cj (libvips), GHSA-rgj7-g3m4-5g8c (libheif) | transitive of `@llamaindex/liteparse` on the same parse path; build-time only in `scripts/capture/legibility.mjs:29` | No guard beyond the same byte cap applies to the libvips/libheif decoder flaws; reached only through liteparse, on a document the user chose to import. The cap bounds input bytes, not decoded pixels (see [Document import security](#document-import-security)) | `@llamaindex/liteparse` 1.x → 2.x (pulls a fixed `sharp`) |
| `electron` 39.8.10 | GHSA-jmr9-qjv8-65gv, GHSA-7pqw-9j4j-h8q3 (via `extract-zip`) | Electron is the runtime, but the flagged code is Electron's install-time `extract-zip` dependency, used only to unzip the binary at `npm install`; no Erfana runtime path calls it | Binary downloaded over TLS from the official release and checksum-verified by `@electron/get` | Electron 39 → 44 |

**Cleared after v0.20.1:** the `@llamaindex/liteparse` and `sharp` rows. #164 (PR #167) moved liteparse to 2.14.7, a Rust/NAPI package that no longer depends on `sharp`, so neither appears in `npm audit --omit=dev` any more. `sharp` stays a `devDependency` for the documentation-capture scripts only and is not shipped. The rows stay above as the record of what v0.20.1 shipped with. The `extract-zip` row's runtime path is closed too (#165): `src/main/utils/zipArchive.ts` now extracts with `yauzl` 3.4.0 directly and rejects symbolic-link and other non-regular entries in its pre-pass, and `extract-zip` is no longer a direct dependency. `npm audit` still lists it until the Electron upgrade, because Electron 39 itself depends on it at install time. The `electron` row is cleared by the move to Electron 44.9.0 (#165): it also fixes GHSA-hq2x-r82h-9wj4 and GHSA-gr2m-v5gq-v685 (popups that do not inherit a sandbox – not reachable in Erfana, whose main window, preview view and image-export window all deny popups and whose preview CSP grants no `allow-popups`), and Electron 44 no longer depends on `extract-zip`, so that row and the install-time `http-cache-semantics` advisory leave `npm audit --omit=dev` too.

### Dependency overrides (package.json)

| Package | Pin | Reason |
|---|---|---|
| `lodash`, `lodash-es` | **exact** `4.18.1` | GHSA 1115805/6/9/10 (`_.template` code injection + `_.unset`/`_.omit` prototype pollution). Vulnerable range `<=4.17.23`. |
| `chokidar` | **exact** `5.0.0` | Keeps chokidar 3 and its `braces` dependency (GHSA-vfj7-8cjw-p6xm, high, no patched release) out of the production tree; with chokidar 5, `braces` is dev-only. The `Guard - chokidar 5 pinned, no braces in production` step in `checks.yml` fails the build unless the installed chokidar is exactly 5.0.0, and fails if `npm ls braces --omit=dev --all --parseable` prints anything. |
| `dompurify` | `^3.4.17` | Forces every npm copy of `dompurify` onto 3.4.17 or later; the renderer build fails on an older or second copy (see [One DOMPurify copy](#one-dompurify-copy-at-a-pinned-minimum)). The originating advisory is not recorded in the repo – check `npm audit` history before relaxing. |

**Lodash 4.18.x is a community fork, not OpenJS**: `4.18.0`/`4.18.1` were published by maintainer `magic-akari` in Oct 2025 after the upstream OpenJS branch went dormant. We pin **exact** (no caret) so a future 4.18.2 from any maintainer can't auto-flow into the lockfile; `package-lock.json` integrity hashes additionally pin the tarball. On Mermaid/electron-builder major bumps, retest the override chain – transitive resolution may shift.

---

## Security Incident Response

If a security vulnerability is discovered:

1. **Assess severity**: Critical, High, Medium, Low
2. **Scope impact**: Which versions affected?
3. **Develop patch**: Fix on a branch off `develop` (or `graph` for graph-engine code), keeping details out of public issues until the fix ships; `main` takes released code only, through the develop-first push described in [`build/release.md`](./build/release.md#branch-protection-phase-i--done-2026-04-25)
4. **Test thoroughly**: All tests must pass (run `npm run test:cov`, the same suite as the required `Unit tests` job plus the coverage floors)
5. **Release emergency patch**: Use semantic versioning (PATCH bump for security)
6. **Notify users**: GitHub Security Advisory + release notes

---

## Build signing hooks

Released builds are signed with a real identity – Apple Developer ID on macOS, Azure Artifact Signing on Windows (see [Release signing](#release-signing-v095-174)). The Linux packages are not signed; the signed `SHA256SUMS` covers them. Local developer builds on macOS have no Developer ID and are signed ad hoc. Two hooks handle both:

1. **`afterPack`** (`scripts/fuses.js`) – runs the packaging guards, flips the Electron fuses, reads them back and resets the ad-hoc signature on the main binary.
2. **`afterSign`** (`scripts/resign.js`):
   - **macOS, real identity** (CI: any signing env var such as `CSC_IDENTITY_AUTO_DISCOVERY=true`) – leaves the Developer ID signatures intact and only runs `codesign --verify --deep --strict`. A deep ad-hoc re-sign here would destroy the Developer ID signature.
   - **macOS, local ad-hoc build** – deep re-signs the whole `.app` with one ad-hoc identity, then verifies it. Without this, macOS Sequoia+ rejects `@rpath` library loads between the main process and helper processes because their ad-hoc code directory hashes differ. See [`build/troubleshooting.md`](./build/troubleshooting.md).
   - **Windows** – no re-signing; `verifySignedWindowsBundle` re-checks the fuse wire and the asar integrity hash on the signed `Erfana.exe` (see [Packaging guards](#packaging-guards)).

---

## Document import security

- **Local OCR only** – OCR runs inside LiteParse on this machine (the English Tesseract data ships in `resources/tessdata`); no document is sent to an external API
- **File validation** – LiteParseConverter validates file type, checks for encryption, enforces 1000-page limit and 60s timeout
- **Hard size cap** – files above `IMPORT.SIZE_HARD_LIMIT` (250 MB) are rejected with `IMPORT_EXCEEDS_SIZE_LIMIT` before any converter runs, bounding memory-bomb input to the image/PDF parsers; `LiteParseConverter.convert()` re-checks this because the document-import IPC path bypasses `ImportService` validation. This bounds input bytes, not decoded pixels – see [technical-debt.md](./technical-debt.md) for the pixel-bomb follow-up
- **Temp dir cleanup** – Screenshot temp directories cleaned in `finally` blocks (including abort paths)
- **No program from the project runs** – LiteParse finds LibreOffice itself, so `src/main/services/import/conversionToolGuard.ts` replays its lookup (`libreoffice-fresh`, `libreoffice`, `soffice` on PATH, then fixed install paths, plus the bare-name `which` / `powershell` helpers it spawns) without spawning anything, and `LiteParseConverter` refuses an Office conversion when the answer is unsafe. A candidate in the open project, a temporary folder, a network share or a relative or empty PATH entry, or one whose real path cannot be resolved, is never run (#250). Settings shows such a tool as unsafe rather than found. Not covered: a later LiteParse that changes its lookup, and the moment between the check and the spawn
- **Detection runs nothing on Windows** – Windows detection only checks the file the lookup found (#329); the old `--version` check ran the very file it meant to vet and left a LibreOffice process behind. On macOS and Linux the liveness probe runs only an absolute path, headless, from `os.tmpdir()` with a minimal environment and a private profile, killed on timeout. `e2e/document-import-libreoffice-headless.e2e.ts` checks the conversion LiteParse starts itself
- **No ImageMagick** – images are read and OCR'd by the converter itself, so no external image tool is spawned (#250)
- **Zod validation** – All import IPC inputs validated via Zod schemas (`import-schema.ts`)

## Document export security

- **Remote-image SSRF strip** – `@turbodocx/html-to-docx` fetches any `http(s)` image `src` at export time (bundled axios). `docxImageStrip.ts` removes remote `<img>`/`<source>` (any URL scheme or protocol-relative source) with a real parser (parse5) before conversion; `data:` and local/relative images are kept. Fail-closed: anything that is not empty, `data:`, or a relative path is stripped. The renderer shows a warning toast with the count.
- **No network in the DOCX process** – the library reads the HTML with its own parsers, which can see an image where parse5 sees text. So `refuseNetwork.ts` closes the two ways out of the conversion process: every socket connection fails before the host name is looked up, and a style sheet cannot `@import` a file, because a Windows path can name another computer. An image that gets past the strip is left out of the file, without a toast.
- **PDF export window** – renders in its own in-memory partition (`src/main/services/pdfExportSession.ts`), with a request filter that admits only its one temp page and, for images only, a short list of schemes; a CSP `<meta>`; and popups, navigation and permissions denied on that window. Each step has a time limit, so a stuck export fails cleanly instead of blocking the queue
- **Process isolation** – DOCX conversion runs in a killable Electron `utilityProcess` child (`DocxConvertProcessAdapter` → `docx-convert.process.ts`), so a synchronous hang (malformed image) is terminated at the timeout and cannot freeze the main process, and a decompression bomb is capped to the child's memory. See [API services – features](./api-services-features.md#docxservice) § DocxService.

## HTML preview

The HTML preview (#74) executes a project's real CSS and JavaScript in a live page. Shipping execution is a one-way door, so the feature is built as a **sealed box**: the page runs in its own process on its own in-memory session partition, with no channel to Erfana in either direction. This section transcribes the design threat model (`docs/designs/html-preview/sd-074-html-preview.md` §2.8). The user-facing feature page is [HTML preview](./html-preview/README.md).

> **Planned change to this boundary – approved, partly built.** Built: dot folders and dotfiles preview and load like any other project file, except the secret block list, `.erfana` and a second list of sign-in files (026-FR-001 to 026-FR-004, for dot paths only). A link in a Markdown preview still opens HTML as source, in every folder. The rest is not built. [Spec 026](../specs/spec-t4-026-open-preview-limits/requirements/01-overview.md) widens what a page can read and where it can come from. Risk 1 below changes again: a page will read build folders too, with the same secret block list ([026-FR-003](../specs/spec-t4-026-open-preview-limits/requirements/02-requirements.md#026-fr-003-secret-block-list)). Outside-project HTML will be served from user-confirmed folders; those folder approvals are kept in memory only and end at quit. Approved web frames will load all their own resources. Its 026-FR-029 lists what this section must state once it ships. The rules are 026-FR-001 to 026-FR-030 in [02-requirements.md](../specs/spec-t4-026-open-preview-limits/requirements/02-requirements.md). Until then, the controls and risks below describe the current build.

### Assets protected

- **A1** – files inside the open project, outside the excluded set.
- **A2** – files outside the project root.
- **A3** – Erfana's IPC surface and the main renderer.
- **A4** – the user's OS account.
- **A5** – the integrity of `.erfana/settings.json`.
- **A6** – the user's trust in what the preview pane shows.

### Trust boundaries and attackers

- **T1 – a malicious `.html` in the project** (the primary attacker). It arrives by clone, agent, or download and runs arbitrary JavaScript, including `unsafe-eval`.
- **T2 – a malicious repository.** It controls `.gitignore`, `.git/config`, `.erfana/`, symlinks, short-name-aliasable filenames and the directory layout *before* the user previews anything.
- **T3 – a network attacker on an approved host.**
- **T4 – a compromised approved CDN.**

The load-bearing boundary is that **Erfana exposes no scripted API to the page**: no `postMessage` endpoint, no bridge into `window`, no write path from the page (HTML Preview comments add one write path, driven by a user gesture in Erfana's own window – see [HTML Preview comments](#html-preview-comments)). The page's only outward influence is a bounded set of diagnostic signals (console messages, load failures, request metadata, find-in-page counts, one CSS-swap boolean, nine enumerated keystrokes – four since #74, Back and Forward since #124, the comment-mode toggle since HTML Preview comments, Alt+F9 and Alt+Shift+F9 for the comment stepper since spec 024 – and one link-click report; with comments on, also the hello, pick and anchors signals described below), each treated as untrusted data – never executed, never reflected into a response header, always length-bounded and control-character-stripped.

**Revised for in-page links (sd-074b).** The page now carries a preload, so the sentence above no longer reads "no preload". What it does and does not change:

- The preload calls no `contextBridge`, so the page's own JavaScript still cannot see or reach it – `contextIsolation` keeps them in separate worlds, and a source-level test (`previewPage.contract.test.ts`) pins the absence of `contextBridge`, `webFrame`, `postMessage` and any `ipcRenderer.invoke`.
- Its link and CSP reporter is **send-only**, on channels main listens for on `webContents.ipc`. Electron also emits every renderer send on the global `ipcMain`, but nothing there listens on a `preview-page:` channel (pinned by `src/main/ipc/noGlobalPreviewPageListener.test.ts`), and every global listener is behind the `registry.ts` sender gate (`isTrustedAppSender`), which refuses every frame of a preview page. Nothing else in the app can be addressed through it, and it carries exactly two message shapes: an activated link, and a CSP violation report (which is what populates the permission band).
- **Revised for HTML Preview comments ([ADR 0005](adrs/0005-sub-frame-preload-one-receive-channel.md)).** Behind `htmlPreview.comments.enabled` – passed to the preload as the `--erfana-hpc` renderer argument, without which it installs nothing of the overlay – the preload also runs in every frame, and it has exactly one receive path: `ipcRenderer.on` for the literal `preview-page:commentState` (mode, pin keys, tokens, counts – never comment text). What it sends – hello, picks, pin visibility – only asks main to open something; nothing on that path writes a file. The link and CSP reporter stays main-frame-only, and main refuses any report whose sender frame is not the main frame, `undefined` included (fails closed). The full threat-model rewrite for comments is a later phase (plan P8).
- **HTML Preview comments, service and IPC (plan P5).** Erfana's own window drives comments through five `preview:comment*` channels ([IPC patterns § HTML Preview comments](ipc-patterns.md#html-preview-comments-previewcomment-handlersts-constants-in-preview-comment-channelsts)): sender-gated before the payload is read, strict schemas, the panel looked up in the sender's own window, and every write named by a main-minted key bound to that window, panel and view session – never a path or an author, which main reads from its own settings. The page's picks are checked against main's own record of each frame's file (from `did-frame-navigate`, never from the page) and rate-limited per frame and per view. A file's bytes are parsed only in the comment parse worker (list, pick and save alike – main reads, splices and writes); a list reads at most 64 files. The comment events carry comment text and paths, so they go only to the window that owns the view, and comment logs carry codes and path digests only. One key widens the keyboard bridge: the Select mode toggle (Ctrl+E / Cmd+E, one rule in `shared/selectModeKey`, matched on the typed key with Alt up so AltGr never triggers it; Ctrl+Alt+M / Cmd+Option+M stays a second toggle key for one more release, and AltGr+M keeps typing), taken only while comments are on; while Select mode is on, Esc stays with the page, whose preload leaves the mode.
- Main re-parses and re-confines every path before acting. The page's href is a request, never an instruction.
- The real delta is at the process level: a Chromium or V8 compromise inside the preview now has an IPC path where it previously had none. That is why the **global `ipcMain` sender gate** (`src/main/ipc/registry.ts`, which replaced the original `ipcSenderGate.ts` monkey-patch) landed first, in its own change: every handler in the app is now gated on the app's own top-level renderer by default, instead of the handful that opted in.
- **External links** are handed to the OS browser only after Erfana shows the destination - the origin, or the scheme plus the addressed target for `mailto:`/`tel:` and the user confirms. A trusted click proves a human clicked; it does not prove they knew where the link went, and the preview has no address bar, status bar or hover-URL of its own.
- Several previews now run at once, each in its own in-memory partition, capped by `PREVIEW.MAX_LIVE_VIEWS`. Each still asserts `storagePath === null` on creation. Since v0.19.0 a partition NAME is reused after the page is destroyed and a bounded purge has succeeded (`PreviewSessionFactory`), because Electron cannot destroy a session and every new name costs handles for life; a purge that fails or overruns drops the name, and a project switch forgets them all. The isolation between previews is the opaque origin, not the partition; what the purge cannot clear (HSTS state, the GPU shader cache) is accepted risk 16.

### Sealed-box controls in place

| Control | Assets | Effect |
|---|---|---|
| Own process + in-memory session partition, frozen `sandbox`/`contextIsolation`/`nodeIntegration:false` preferences asserted on the **constructed** value, and a preload that exposes nothing to the page (send-only, plus one comment-state receive channel behind the comments flag – [ADR 0005](adrs/0005-sub-frame-preload-one-receive-channel.md)) | A3, A4 | Keeps T1 from reaching Erfana IPC or node |
| `sandbox allow-scripts` opaque origin (a header-only CSP directive) | A4 | `localStorage`/`sessionStorage` throw, `indexedDB` is unavailable – T1 persists nothing |
| No persistence: in-memory partition (`storagePath === null`), no service workers, purge (`clearStorageData` over the six data-bearing storages + `clearCache` + `clearAuthCache` + `clearHostResolverCache` + `clearCodeCaches` + `closeAllConnections`) before any Erfana-driven reload and on both sides of a partition reuse | A4 | Nothing survives a reload, a reuse or an app restart |
| `erfana-preview://<opaque-token>/<path>` serving, realpath-confined to the project root, `O_NOFOLLOW` + dev/ino identity check + post-resolve exclusion re-check; no filesystem path ever enters a URL | A1, A2 | Defeats symlink escape and the Windows 8.3 short-name alias bypass |
| Closed paths: the secret block list (`.env*`, `.git`, `.aws`, `.ssh`, `.npmrc`, `.yarnrc.yml`, `.netrc`, `id_rsa*` and the key and certificate endings `.pem`, `.key`, `.p12`, `.pfx`, `.crt`, `.cer`, `.der`), sign-in files that are not on the spec's list and that the owner decided to keep closed on 2026-12-28 (`.git-credentials`, `.pypirc`, `.pgpass`, `.vault-token`, `.mcp.json`, `.kube`, `.azure`, `.gnupg`, `.dev.vars`, `.htpasswd`, `.my.cnf`, `.s3cfg`, `.boto`, `.dockercfg`, `.terraformrc`, `.sentryclirc`, `.docker/config.json`, `.claude/settings.local.json`, `.claude/.credentials.json`, `.codex/auth.json`, `.vscode/mcp.json`, `.vscode/sftp.json`, `.cursor/mcp.json`, `.cargo/credentials` and `.toml`, `.composer/auth.json`, `.gem/credentials`, `.m2/settings.xml`, `.streamlit/secrets.toml`, `.terraform.d/credentials.tfrc.json`, `.config/gh`, `.config/gcloud`, `.config/git/credentials`; after the review of PR #725 also the sign-in files of Terraform, Bundler, Gradle, Pulumi, Databricks, dbt, Kaggle, Fly, Hugging Face, Gemini, Codex, Continue, Roo, Kiro, Amazon Q, aider and JetBrains data sources, more tools below `.config`, `.gitconfig`, `.claude.json`, and the start files of a shell such as `.zshrc`; shell history, and `id_dsa*`, `id_ecdsa*`, `id_ed25519*` except `.pub`), and `.erfana`, at any depth below the root (`src/shared/previewClosedPaths.ts`). One check for the protocol handler, links, frames and the watch set, on the path as asked and on the real path | A1 (partial) | Keeps T1 from reading secrets. It fails closed: letter case, accents, look-alike and invisible characters, NTFS streams, trailing dots and spaces are folded first, and an 8.3 short name on Windows, a broken escape or a path encoded twice is refused. Every refusal of the two lists is in the failure badge as "Blocked secret file" |
| Protocol-layer exclusion of `node_modules`/`dist`/`out`/`coverage` | A1 (partial) | Build output and packages are not served |
| Erfana-set CSP built from the project allowlist, applied at a single site, **plus** an independent unfiltered `onBeforeRequest` gating remote egress; per-hop redirect decisions; the local `erfana-preview:` scheme is passed through to the confining protocol handler (the real local-read gate), while every remote **origin** – scheme, host and port – is allowlist-checked | A1 | Two chokepoints gate remote subresources; local reads are gated by the protocol handler's realpath confinement, not by this filter |
| **Origin** allowlist for remote subresources: the CSP host-source list and the `onBeforeRequest` filter are both built from one re-serialised `URL` origin – scheme, host and port | A1 | One vocabulary at two chokepoints, so neither can admit what the other refuses. It no longer refuses IP literals, `localhost`, `.local`, `.internal` or `http:` – see risks 12 and 13 |
| Watch-set realpath confinement (same gate as the protocol handler) | A2 | Keeps T2 from planting a watch outside the root |
| `erfanaDirGate` + non-recursive `mkdir` | A5, A2 | Defeats T2's symlinked `.erfana` |
| Hardened `git check-ignore` (absolute binary path, safe cwd, env allowlist, `core.fsmonitor=`, `core.hooksPath=<null>`) | A4 | Defeats T2's `.git/config` command-execution vector |
| `setWebRTCIPHandlingPolicy('disable_non_proxied_udp')` | A1 | Narrows WebRTC local-IP exposure only – see accepted risk 3 |
| `X-DNS-Prefetch-Control: off` | A1 | Suppresses `dns-prefetch`; does **not** cover `preconnect` – see risk 3 |
| Enumerated keyboard forwarding – `f` / `s` / `w` / `Escape`, plus Back and Forward (#124), plus the comment-mode toggle and the comment stepper's Alt+F9 and Alt+Shift+F9 when comments are on | A3 | Bounds the input bridge to a closed list |
| Page→main reporting limited to send-only, `webContents.ipc`-scoped channels (`preview-page:linkActivated`, `preview-page:linkNote`, `preview-page:cspViolation`; with comments on also `preview-page:commentHello`, `…commentPick`, `…commentAnchors`), never on global `ipcMain`, each re-parsed and re-confined main-side | A3 | The page has a reporting path, not a control path. It cannot address anything else in the app, and no payload is trusted as an instruction – a link note can only delay a navigation the page attempted, never route one |
| HTML Preview comments: sub-frame preload with one receive channel, per-load element tokens, draft-token and key gate on every save, strict atomic byte write, escaping plus post-write verification – detail in [HTML Preview comments](#html-preview-comments) | A1, A3 | The page can ask for a comment window; only Erfana's own Save, from a user gesture, writes, and only a block that re-reads as exactly the intended data |
| Bounded link scan for auto-refresh, off the main thread (#124 security audit): the page and each frame document (each read up to `PREVIEW.MAX_ENTRY_HTML_BYTES`) are scanned in the link scan worker – a `worker_threads` worker of its own (`out/main/preview-link-scan.worker.js`, client `PreviewLinkScanWorkerAdapter.ts`), independent of the comments flag – with parse5's tokenizer alone: no tree, one linear pass (`htmlElementScan.ts`), at most 1,024 attributes per tag behind a constant-time duplicate check; `url()` and `srcset` are read by linear scanners. The bytes move to the worker without a copy, a document hands back at most 4,096 links, and one walk scans at most 16 MiB of markup (a document past that is skipped and counted). The worker runs under a 512 MB heap ceiling, a per-request time limit and a bounded queue, and restarts after a back-off – after a fifth death in 10 minutes the scan is off for the session. A document the worker cannot answer for yields no links and one log line by failure name; it is never scanned on the main thread instead. A bound reached keeps the links found and is logged once, by name | A3 | Keeps T1 from freezing Erfana's main process with a page. Before #124, parse5's tree builder turned an 83 KB page into millions of elements (2 GB), one tag of 40,000 attributes took 6.6 s, and 160 KB of CSS `url(` took 6.2 s. The tokenizer-only scan brought every such page, up to the 4 MiB read bound, under 0.7 s – but on the main thread, for up to 51 documents per walk. In the worker, a walk over a 4 MiB page stalls Erfana's event loop by about 30 ms at most on the emulated Windows box, against 0.2–0.4 s for each document scanned on main (`previewLinkScan.perf.test.ts`, gate 60 ms). The ceiling is more than twice the worst need measured – 128–192 MB for a 4 MiB page of one long attribute or `url(` run – because near it V8 can abort the whole process instead of stopping the worker. The scan follows the tree builder only where links depend on it; the few differences are pinned in `linkExtract.parity.test.ts` and can only add, drop or reorder a watch candidate, each still confined before it is watched or read |

### Risks knowingly accepted

These are accepted, not mitigated. The design chose to ship execution with them documented rather than block on closing them.

1. **Any previewed page can read most of your project.** After the exclusion checks, everything under the root that is not a closed path (the secret block list, the sign-in files and `.erfana`, see the controls above) and not under `node_modules`/`dist`/`out`/`coverage` is readable – all source, docs, notes and data, dot folders such as `.claude/` and git-ignored files included. A page can send what it reads to a host you allowed. The lists go by name: a secret in a plain `config.json` or in `.claude/settings.json` is readable; one in `.env` or `.claude/settings.local.json` is not. A hard link to a secret file under another name is not detected.
2. **Exfiltration over an approved host.** The allowlist controls *which* origins, never *what* is sent. A compromised approved CDN (T4) turns any approved host into a channel.
3. **Exfiltration over channels no chokepoint sees.** `setWebRTCIPHandlingPolicy('disable_non_proxied_udp')` is a local-IP-exposure policy only; it does **not** stop an `RTCPeerConnection` reaching an attacker-controlled TURN server over TCP/443 – no permission gates a data channel, `onBeforeRequest` never observes ICE/TURN traffic, and Chromium does not enforce `connect-src` on WebRTC, so this is a real, unmitigated general-purpose exfiltration channel. `<link rel=preconnect>` opens a real TCP/TLS connection with no HTTP request, so `onBeforeRequest` never fires; ~60 bytes leak per hostname via subdomain labels. DNS prefetch is suppressed by `X-DNS-Prefetch-Control: off`, but a DNS resolution for an allowlist-blocked host may still occur before cancellation. The allowlist is therefore not written as an unqualified guarantee.
4. **DNS rebinding is not defended.** A name that *resolves* to a private address is not detected – no IP pinning between resolution and connection. The grammar no longer refuses literal IPs or `localhost` either, so a loopback or LAN target need not be disguised at all. The residual is blind, fire-and-forget write-side SSRF to loopback/LAN services: the opaque origin means the page cannot read any response, so this is not a read primitive.
5. **The allowlist is a speed bump, not a wall.** It lives in `.erfana/settings.json` inside the project, so a cloned repository or an agent edit can pre-approve hosts before a human ever sees the prompt. Risk 13 is the sharp edge of this.
6. **Hardlinks defeat path confinement.** `realpath` resolves symlinks but not hardlinks.
7. **A residual `realpath`→open race.** Narrowed by the post-resolve re-check, not closed – Node has no `openat`.
8. **UI spoofing (structurally mitigated, with a widened residual).** The view rect is clamped to the window content area and the panel keeps its tab and toolbar chrome, so the page cannot paint over Erfana's own frame (this row is about the HTML preview; a `<webview>` browser page is clipped to its box – T24 below); Erfana never asks for credentials or API keys inside a preview panel. Above every live preview sits a **toolbar** of Erfana's own always-DOM chrome – a flow sibling above the page area rather than an overlay on it, so the page has nowhere to paint that could cover it – carrying a Find button and the permission chip. (That layout replaced a fixed `PREVIEW_CHROME_INSET_PX` which duplicated the bar's CSS height in TypeScript; the guarantee is now structural rather than a maintained agreement between two numbers, and the bar may grow without outgrowing its own reservation.) The position matters, because an untrusted page stays on screen while Erfana asks a security question ("Approve this host?"), which is asked **inside** that bar rather than in a toast beside it – a stronger position, because the question is drawn in the one region the page provably cannot reach. **And a control is never drawn into space the page might still hold**: opening the host list reserves its height, asks the page to confirm it repainted below it, and gives it 300 ms; silence means "assume it is still covering you", so the page is hidden rather than trusted and the bar says why. The hide itself is confirmed by `preview:visibilityApplied` rather than assumed, because `setVisibility` is a fire-and-forget `send`. The hide path itself is synchronous main-side – `PreviewViewService.setVisibility` passes straight to `PreviewLiveView.setVisibility(false)`, whose visibility owner (`previewLiveVisibility.ts`) calls `setVisible(false)` in the same tick and starts no capture (still frames are taken while the view is drawn, never on the way out; see `src/renderer/src/components/Panels/HtmlPreviewPanel/CLAUDE.md`). An earlier version awaited a `capturePage` before hiding, and for the length of that capture the native view kept eating clicks meant for the dialog above it.

    **What was withdrawn, and what that costs.** The bar used to carry a permanent **"Preview – content below is not Erfana"** label and a 2px accent seam along its lower edge. Both were removed in favour of a conventional toolbar matching the Markdown preview's: the label is gone with nothing standing in for it – no replacement wording, no tooltip, no icon – and the seam is now a 1px `var(--color-border-default)` rule. Everything structural above is unchanged; what is gone is the naming. **Residual, as accepted:** nothing on screen tells a reader where Erfana stops and the page starts, and a 1px neutral line is weak against a light page, so a page that draws a convincing fake Erfana dialog inside its own rectangle has one fewer cue working against it. The bar still proves the *panel* is a preview to a reader who knows what the bar is; it never proved that a given dialog elsewhere on screen is genuine, and it now proves the first only by convention rather than in words.
9. **Git config keys beyond the overridden set.** The hardened invocation (`hardenedGit.ts`, see [Worker thread security](#worker-thread-security-v090)) overrides `core.fsmonitor`, `core.hooksPath` and `include.path` on the command line and passes an environment allowlist, bounded by fail-open and by `check-ignore` being the only subcommand run. A key not yet known to execute a command is not covered.
10. **Windows short-name aliases beyond the tested set.** The full-path re-resolve is general, but the alias Windows assigns to a leading-dot name is an unverified implementation-time confirmation item.
11. **A permanent Chromium attack surface.** Shipping execution makes Chromium advisories a recurring, indefinite obligation for this project.
12. **`http://` is approvable everywhere.** Every origin a page tried to reach gets an Allow button, plaintext included, and approving one works: measured in Electron 39, an `http://` subresource inside a preview is **not** refused as mixed content, because the document sits at an opaque origin and mixed content is decided against the origin's scheme rather than against `isSecureContext` ([decision record](designs/html-preview/108-http-and-ipv6-in-the-preview.md)). Two consequences. An approved `http:` origin is cleartext, so T3 reads and rewrites every byte without the host itself being compromised, and risk 2 applies to it unconditionally – the confirm step says so in those words. And an `http:` CSP host-source also matches `https:` on the same host and port (the insecure-to-secure allowance), so an http grant is **wider at the CSP layer than at the network filter**; the two-chokepoint claim above holds for it only because the filter is the narrower of the two.
13. **An inherited allowlist is live before the first frame is drawn.** The allowlist is baked into the CSP at `PreviewSessionFactory.create` – before the permission band renders, before any click, and with no per-machine confirmation. So `origins: ["http://localhost:3000"]` in a cloned repository fires requests at whatever is listening on the developer's machine the moment a preview opens, and the grammar that used to refuse loopback no longer does. **This is the only risk here that needs neither a human click nor an already-hostile page.** It is made visible in the band's "Allowed in this project" list; it is not gated on being seen. Since v0.19.0 a block the loader REJECTS is also badged on the tab rather than only logged: `PreviewAllowlistStore` buffers the `allowlist-invalid` badge and `PreviewSessionFactory.create` drains it into the panel's failure record (`drainBadges()`, immediately after `allowlistStore.load()`), so a corrupt inherited allowlist no longer looks exactly like an absent one. Deliberate, and the alternative (a confirmation recorded outside the repository) was considered and declined so that a grant travels with the project.
14. **A downgrade silently drops `http://` and non-default-port grants.** The allowlist block is written whole, and `origins` is the only key that can express them – `hosts` is a projection carrying just the default-port https origins, which is all a host entry could ever have meant. An older Erfana opening the project reads `hosts`, cannot see `origins`, and rewrites the block from what it understood; returning to this build then resolves from `hosts` and the rest is gone. This fails CLOSED – grants are lost, never invented – which is the safe direction for a one-way door, and it is the cost of deliberately not bumping the schema version (a bump makes an older build lose every host AND refuse to re-approve any). Unknown keys inside the block are now preserved across a round trip, so the same trap does not extend to fields added later.

15. **Panel-id digest collisions.** A panel id past 180 sanitized characters is a 150-character head plus a 16-hex FNV-1a digest of the raw path (`buildPanelId`, `stablePathDigest`), which is not collision-resistant: two files over the budget that share their first 150 sanitized characters could be crafted so that clicking one focuses the other's already-open tab. Both files are in the untrusted repository already, so nothing is disclosed that the reader could not open; the cost is a wrong tab. Accepted over an async `crypto.subtle` digest, which dockview cannot wait for. Since #124 the same digest also names a panel in log lines, in place of the readable id. It is an **unkeyed** 64-bit FNV-1a hash (two 32-bit runs, `src/shared/stablePathDigest.ts`) whose algorithm is public: it keeps user and folder names out of a log and lets main and renderer lines correlate, but anyone holding the log can confirm a path they guessed by hashing it. It is never used where a value must be unforgeable or unguessable; keying it was rejected because it must stay synchronous and dependency-free, and a seed would have to be shared across processes.

16. **What a partition purge cannot clear.** A partition name is reused after a bounded purge; the purge also closes every warm socket/TLS connection (`closeAllConnections`), but HSTS state is per network context and cannot be cleared from the session API, so a reused partition may carry a host's HSTS pin from the previous preview. The GPU shader cache is also left in place on purpose: clearing it never completes inside the app on Windows (Electron 39, probed per storage type on 2026-09-04), and it holds compiled GPU programs, not page data. Neither discloses content; the opaque origin still seals storage. A purge that fails or overruns drops the name; a project switch bumps an epoch so every name acquired before it is dropped on release, never pushed – including names still draining when the switch happens. The cage (network filter, protocol handler, permission denials) is detached only after the page is destroyed, so a page never runs uncaged.

17. **Frames run pages the preview would not open (#124).** A frame on the page's own token is served like any other request: the protocol handler confines it to the root and applies the exclusion rule, but the gitignore rule belongs to the eligibility check for the page a tab opens, so a frame can show a gitignored page. Contents stay project-confined (risk 1 already covers them). With HTML Preview comments on, such a framed page is also commentable: the write rules are the comment confinement rules (no folder rule since spec 024 OD-07, and no gitignore rule), and the write still needs the user's Save.

18. **`srcdoc` frames past the caps still run (#124).** `will-frame-navigate` never fires for a `srcdoc` frame, so one deeper than `MAX_FRAME_DEPTH` or past `MAX_FRAMES_PER_PAGE` cannot be cancelled; it is shown and listed on the badge instead. The caps are a robustness limit, not a security boundary: `srcdoc` content is written by the page itself and inherits its sandbox and CSP.

19. **A page opened in a browser runs unsandboxed, with network (#124, RX1).** "Open in default browser" hands a project `.html` file to the real browser – no opaque origin, no allowlist. The tree offers it for every `.html` / `.htm` file, even with HTML execution off, and the preview's excluded-folder and gitignore rules do not apply, so a file the sealed preview refuses (inside `node_modules` or a secret folder such as `.git`, or gitignored) is one click from running there. The user starts it from Erfana's own UI, never from a page. Settled product decision; a confirm step was judged out of scope.

20. **The browser's context menu opens a new tab as a request you typed (T13; owner decision A8-Q1, 2026-12-21).** **Open link in new tab** and **Open image in new tab** load the address afresh in main (`BrowserTabService.openLinkTab`), with no page as initiator – Electron's `loadURL` cannot name one. So a page can get a site's `SameSite=Strict` cookies sent, with `Sec-Fetch-Site: none`, if the user chooses that menu item on a link it planted: cross-site request forgery that needs one deliberate click. Measured on 2026-12-21 in both the `<webview>` and the native view; since 2026-12-24 the test runs from a `<webview>` tab only (G-20, `e2e/browser-page-opened-provenance.e2e.ts`, whose context-menu test is marked `test.fail` until the fix). Page opens – links, `window.open`, popups – are not affected: they adopt the `webContents` Chromium created, so they are cross-site. Accepted for now and to be fixed later; the options are in engine plan 04 § 4.9 step 3.

### HTML Preview comments

A reviewer clicks an element in the running page and leaves a comment. Erfana stores it as an HTML comment block inside the `.html` file ([format v1](html-comments/format-v1.md)). This is the one feature where a page the user is looking at can lead to a write into the project, so every step between the page and the disk is gated. Behind `htmlPreview.comments.enabled` (default on); off restores the sealed box exactly as it was. Design: [html-preview-comments.md](designs/comments/html-preview-comments.md) §9, changed by [comments-v2.md](designs/comments/comments-v2.md) (spec 024). Decision records: [ADR 0005](adrs/0005-sub-frame-preload-one-receive-channel.md), amended for the shared overlay core by [ADR 0006](adrs/0006-overlay-core-in-the-sealed-preload.md). Spike evidence: [spikes/html-preview-comments.md](spikes/html-preview-comments.md). The same write path also serves Markdown Preview comments – see [Markdown Preview comments and the `file-comment:*` channels](#markdown-preview-comments-and-the-file-comment-channels).

**Every page is instrumented while comments are on (spec 024, OD-01).** Up to v0.23.1 a page was served with element tokens only when comments were expected for it (Select mode on, or the file already held comments). Since spec 024 every eligible page load is served instrumented while the switch is on, so a right-click outside Select mode can start a comment on a page that has none yet. The other gates in `commentInstrumentation.ts` are unchanged – a GET document load of an `.html` / `.htm` file, at most 25 MB and its start-tag cap, a lossless UTF-8 decode, no `data-erfana-el` already in the file, and an answer from the parse worker – and the file on disk never changes. What this widens: the preload overlay and the token strip run on every page while comments are on, not only on pages being commented. Tokens stay non-authoritative (main re-reads and re-locates at Save), so a page that reads one gains nothing.

**Every pick that opens something needs real input (security review L-1).** A `context`, `menu`, `open` or `icon` pick comes from the page's renderer, so main does not take its word for the gesture. Main records real input itself on the view: a mouse or touch press in `input-event` (`previewStillFrameFreshness.ts`), the picker's keys in `before-input-event`. No page API reaches either, and neither carries a page-supplied value. One recorded press lets one pick through, within 1 second of the press or of its release (a click and a Windows right-click reach the page at the release), by its own route: a mouse press never pays for a keyboard pick, nor a key for a pointer one (`ContextKeyGate`, `commentContextGate.ts`). A pick with none is dropped as `no-press` or `no-menu-key`. A press is forgotten when the main frame commits a new document and when Select mode changes, and nothing is recorded while comments are off. This is also what stops a compromised renderer flooding drafts until the one in the reader's open window is forgotten: minting a draft costs a real press.

**What this proves, and what it does not.** It proves the reader pressed something on this view, or a key, in the last second, and that the press was spent once. It does not prove the press was on the element the pick names, or that it was meant for a pick: main sees that a press happened, and the renderer still chooses the element and the point. A compromised renderer can therefore wait for a real press and spend it on one pick of its own, before the reader's own pick arrives. That pick still passes the token and tag checks, and it opens a menu or a window that writes nothing until the reader acts.

**The right-click outside Select mode (`context` pick).** The page's preload sends it only for a right-click the page did not cancel. Main keeps it only with Select mode **off**, only after a real press as above, and only when the **real** cursor is where the page says the click was: main reads the cursor itself (`screen.getCursorScreenPoint`) and requires it over the view's rectangle and within 4 DIP of the reported point (`commentContextGate.ts`, `CONTEXT_CURSOR_SLACK_DIP`). No reported point, no view rectangle or no cursor source drops the pick – the gate fails closed. A compromised page renderer therefore cannot pop Erfana's menu at a moment of its own choosing, or at a place other than the cursor. The menu itself never writes.

**The Comment button outside Select mode (`open` pick; owner decision 2026-11-01, differences table D-10).** The page's preload sends it from a click on Erfana's own button, which it draws only after a real drag or double-click that left words selected. Main keeps an `open` pick with Select mode **off** only when all of these hold: it is a pointer pick; it carries selected words (`sel`) and a token; main saw a real press (one press, one pick, as above); and the **real** cursor is at the reported point, by the same check as a right-click. The other element checks then stand: the frame, the load, the file and the recorded tag. A keyboard `open`, a whole-element `open`, and a `menu` pick all stay refused outside the mode (`mode-off`). The press rule alone would not do: it proves the reader pressed, not on what. **What a compromised page gains:** after one real press, with the cursor at the point it reports, it can open a new-comment window on an element it names, without the menu step. Main then looks the words up in its own parse of the file on disk (`commentWordsCore.ts`): when they are not there it opens nothing and mints no draft, so the page cannot open a window with words of its own, while Select mode still opens the window and says they are missing. Nothing is written without Save. A refusal that has nothing to do with the words (a read-only file) still shows its menu, with every item disabled. Words are taken as the release starts, before the page's own `mouseup` turn, and the button is dropped if the selection differs by the time it would show.

**A click on an underline outside Select mode (`icon` pick; owner decision 2026-11-01, D-09).** It uses the `icon` pick, which main already accepted outside the mode after a real press, so main did not change. The preload acts only after the page had its turn, only when the click's `composedPath()` runs through the marked element, so a page part drawn over the underline keeps its click, and never on a link, `role="button"`, a control, a custom element, a shadow host or pointer-cursor text, on a click the page cancelled, or when the page changed at once. A window opened this way, or from an icon, opens on its title, never on a write button, so a stray Space or Enter writes nothing (state table, first-focus exception). A forged click, a script selection or a script `mouseup` sends nothing, because the preload reads trusted events only. Neither route adds a channel, a message field, a listener or a `preventDefault` to the sealed preload (ADR 0006, PIN-S), and neither stops a page event. Limits: the first button on a page with no comments adds the overlay's host element, which the page can see; a plain element with a closed shadow root cannot be told from any other, and a click on plain text whose only reaction is inside some shadow tree is not seen as a reaction; and the real-cursor check is covered by unit tests, because e2e input does not move the system cursor.

**The keyboard's route to the same menu (`context` pick, `via: 'keyboard'`; owner decision 2026-11-01, K-1).** A key press has no cursor, so the rule above would refuse it. The exception is narrow: main records a real Shift+F10 or Menu key press in the view's `before-input-event` (`previewInputForward.ts`), which runs before the page sees the key and which no page API reaches, and only while comments are on, Select mode is off, and the key is a fresh press, not a held repeat. In Select mode main records Enter, Shift+F10 and the Menu key the same way, for the picker's keyboard picks. A keyboard pick passes only within 1 second of that record (`ContextKeyGate`, `commentContextGate.ts`), and an attempt that reaches the gate spends it, so one press opens at most one menu and a page cannot bank presses or replay one; a pick dropped before the gate, for its budget, frame or mode, leaves the press unspent. A forged pick with no real press is dropped as `no-menu-key`. A pick that claims `via: 'pointer'` is still held to the cursor rule, whatever key was pressed. The key stays the page's: nothing is forwarded or cancelled, and the page is told nothing. What a compromised renderer can do is choose the element and the point of the one menu the reader really asked for at that moment: the token and tag checks still hold, the point is clamped to the panel (`commentMenuPoint.ts`; with no view rectangle, or an empty one, the pick is dropped), and the menu writes nothing until the reader picks an item and saves.

**With comments off.** A view that stays open after `htmlPreview.comments.enabled` is turned off refuses `reveal`, `keep-draft` and saves with `COMMENT_KEY_INVALID`, and drops element and pin picks as `comments-off`. Esc still leaves Select mode.

**What the page can do.** The preload runs in every frame of the view, with one receive path (`preview-page:commentState`, never comment text) and three send-only signals (hello, pick, anchors). A signal only asks. Nothing on it writes, and it never carries a file path, an offset or an author.

| Control | What it does |
|---|---|
| Sub-frame preload, one receive channel | `--erfana-hpc` (renderer argument) is the kill switch: without it the preload installs nothing of the overlay. Flag off is today's exact `WebPreferences` literal. The contract tests pin one `.on(` on the literal state channel and ban `invoke`, `sendSync`, `postMessage`, `contextBridge` and `webFrame` |
| Trusted events only | The preload ignores any event with `isTrusted` false. A page that fakes a click cannot open a draft |
| Per-load element tokens | Main serves an instrumented copy; the file on disk never changes. Each element gets an opaque token. A token counts on its **first sighting before the preload's own `DOMContentLoaded`**; seen twice in one load, it is void. The preload strips the attribute before page scripts run. Tokens are not authoritative: at Save, main re-reads the file and re-locates the element from disk |
| Sender-frame check | Each signal must come from a frame whose file main recorded itself (`did-frame-navigate`, by frame tree node id), never from a URL the page reports |
| Page signal limits | Per frame: picks 5 a second, hellos 5, anchor reports 8. Per view: **64 hellos and 128 anchor reports a second**, exit and parent picks 3 each. Over the limit is dropped and counted, never queued |
| Draft tokens and keys | A save names a main-minted draft token or `fileKey` / `threadKey` / `blockKey`, bound to window, panel and view session. A draft is single use, lives 10 minutes, at most 64 are held, and one with a save in flight is never evicted. Keys are kept by list generation (8,192 soft, 65,536 hard). Anything else is `COMMENT_KEY_INVALID` |
| Overlay without text | The overlay in the page receives numbers, keys, tokens and the marked words of `icons[].words` (see Selected words). Comment text, names and emails reach Erfana's own window only; the comment events go only to the window that owns the view |
| Size and work bounds | A commentable file is at most 25 MB and 640,000 elements, the elements counted as start tags before any parse, so a hostile page cannot make Erfana build a tree past its means. A start tag does not count every element: the parser also builds elements no tag names (a stray `</p>` builds a `<p>`, and a paragraph re-opens every formatting element left open, so 17 KB can build 2 million). So each parse also counts the elements as they are **created** (cap: 640,000 plus 65,536) and the parser's tree work (1 million steps plus 16 per character; real pages measured about 1 per character, a page nested 512 deep 12), allows at most 10,000 elements open at once (Chromium nests 512), and a start tag with more than **1,024 attributes** – or tags whose attributes make the tokenizer's duplicate checks add up past 1 million plus 4 per byte – is refused by a byte scan before the parse. Past any of these the file is "page too large", read-only (`src/shared/htmlComments/parseBounds.ts`). Every parse runs in the comment parse worker, under a 2,048 MB heap ceiling and a per-request time limit. The worker names the SHA-256 of each request's bytes before it starts; when it dies on one (a crash, out of memory, or the time limit), that content is **poisoned** – the next worker answers it "comments unavailable" without parsing it, so one hostile file costs one worker and every other file keeps its comments. A new worker starts after a back-off of 1 s, doubling per death in 10 minutes up to 30 s; a fifth death in 10 minutes leaves comments unavailable for the session. One list reads at most 64 files and 64 MB, and says how many it left out. All quote reads in one parse share a budget of 40 million characters |
| Selected words (`sel`, spec 024) | A pick made on a text selection carries the words with their context (`sel`, capped like `anchor.sel`). That is page text, so it is never trusted: main looks the words up in the target's readable text **as main parsed it from disk** (`commentWordsCore.ts`) and keeps them only when they are a valid `anchor.sel` found exactly once in that text; otherwise the comment is saved on the whole element and the window says the words were dropped. To draw the underline the page receives each comment's words on `commentState` (`icons[].words`: `exact`, `prefix`, `suffix`, strings from the stored `anchor.sel`, at most `PIN_WORDS_MAX` per pin). That is text the comment quotes from the file itself, not what anyone wrote in the comment, so the one receive channel still carries no comment text, author or email ([ADR 0006](adrs/0006-overlay-core-in-the-sealed-preload.md)) |
| Spoken excerpts (C-10) | What the keyboard picker says about an element ("its first words") is read by **main** from its own parse of the served bytes, in the worker's `excerpt` job, only while those bytes still hash to what was served – at most 60 code points, never logged and never page text |
| Stack picks (C-17) | A click on a stacked pin names the other pins' keys (at most 20, `COMMENT_PICK_STACK_MAX`); main de-duplicates them and builds the answer from one read and one worker job |
| No raw HTML in the UI | Comment text and names are attacker-controlled (anyone who can edit the file writes them). The comments UI renders React text only; ESLint `react/no-danger` is an error under `HtmlPreviewPanel/comments/` – and, since spec 024, under the shared `components/Comments/` and the Markdown Preview's `Editor/markdownComments/` – and a source test bans `innerHTML` and friends. File names are drawn the same way as comment text: bidi controls and invisible characters show as visible tokens, in headings, banners and confirmations |

**Identity.** The reviewer's name and email come from `~/.erfana/settings.json`, which main reads itself; a request never carries an author. Project `.erfana/` is never a source, so a cloned repository cannot preset who comments; the name form's git suggestion reads only the reader's global or system `user.name` (`git config --show-scope`), never a project's `.git/config`. A name or email may not contain a control, format (bidi marks, overrides, isolates, zero-width), surrogate, private-use, unassigned, line or paragraph separator or default-ignorable code point (`src/shared/comments/identity.ts`, one rule for the writer and the settings). The writer refuses such an author; the settings store refuses to save one and treats one read from disk as unset. Authorship is **not** verified – see Known residuals.

**Escaping.** Nothing inside a block may end the HTML comment. `@data` escapes `<`, `>`, `-`, `&` and invisible characters inside JSON strings; readable text breaks every `--` as `-\-`. After the splice the writer re-parses the result and fails closed unless the block reads back with exactly the intended data and nothing outside it moved. Main checks the worker's answer itself too, because the worker parses hostile pages: the bytes it would insert must be nothing (a delete) or strict UTF-8 holding exactly one comment with no `--` inside, that does not start with `>` or `->` and does not end with `-`, followed at most by a line break and indentation (`isSafeInsert`); anything else is refused before the write.

**The write path (`CommentWriter`, `atomicWriteBytesStrict`).** The only page-driven disk write. Every write names the real path main confined earlier as `expectedRealPath`, so a folder on the path swapped for a link since then is refused, in single saves and bulk actions, in both families. For each save:

1. **Confinement.** The path is confined with `realpath` containment inside the project, must carry an extension a registered comment file kind claims (`.html` or `.htm` for this preview; `.md` or `.markdown` for the Markdown Preview), with the real name mapping to the same kind as the requested one (`kind-mismatch` otherwise), must not name an NTFS alternate data stream or an 8.3 alias below the root, and keeps every escape rule of the preview's `confinePath`. **No folder is refused** (spec 024, OD-07: "if a file can be opened, it can be commented"): a file in a dot-folder, `node_modules`, `dist`, `out` or `coverage` is commentable, because a comment is written only to a file the reader already has open and only to a name a kind claims – so a secret such as `.env` stays unreachable by its name, not by its folder (`commentPathConfine.ts`). The preview's never-served list still decides what a page may load. Gitignore is not a write rule. A lexical "inside the project?" check runs first, as an early reject only: on Windows and macOS it ignores letter case, and the exclusion rules read the part of the path below the project folder under that same case rule. What decides is an exact, character-for-character compare of the two `realpath` results, so a path naming the project folder in another letter case is written under the on-disk spelling when the disk resolves it to that folder, and refused as outside when the disk resolves it anywhere else.
2. **Link refusal.** `lstat` refuses a symlink or a file with other hard links (`nlink > 1`); the read opens with `O_NOFOLLOW` and requires the opened inode to be the name's.
3. **Two locks.** One on the real path and one on `dev:ino`, taken together, so two spellings or two mounts of one file meet on a lock. They order Erfana's own saves only.
4. **Fresh read.** The file is re-read from disk under the lock. The parse, splice and verification run in the comment parse worker; main builds the new file from **its own** bytes plus the worker's splice, and refuses a splice that falls outside them.
5. **Strict atomic write.** The bytes go to a `.erfana-tmp-` file in the same folder with the original mode bits, then fsync. Just before the rename the target is read again: it must be the same file (**dev/ino**) holding the same bytes, and its folder must still resolve where it was confined. Any difference is `changed` and the save is retried once from the fresh read. The rename uses a bounded `EPERM`/`EBUSY`/`EACCES` back-off. There is **no fallback to an in-place write**; a file system that cannot rename or fsync (`EXDEV`, `ENOTSUP`) is `COMMENT_WRITE_UNSUPPORTED_FS`. The temp file is removed on every failure.

**Trade-off – the Windows ACL write probe and the mark of the web.** The rename puts a **new** file in place, so permissions and alternate data streams of the old file do not follow it by themselves. Two Windows-only steps in `atomicWriteBytesStrict` soften that. Both are best effort and neither is a full copy of the file's security state.

| Step | What it protects | What it does not protect |
|---|---|---|
| **ACL write probe** – before writing, open the target for writing once and close it. `EPERM` or `EACCES` is `read-only` | A file that an ACL denies writing to. A deny-write ACL leaves the read-only attribute clear, so the mode check passes, and a rename only needs rights on the folder; without the probe a comment save would replace a file the user had locked | It is a check, then an act: an ACL changed between the probe and the rename is not seen. A sharing violation or any other open failure is ignored and left to later steps. It proves the user may write the file, not that nobody else may. It does not carry the ACL over |
| **Zone.Identifier copy** – read the target's `:Zone.Identifier` stream (at most 4 KB) and write it onto the temp file before the rename | A downloaded page keeps its mark of the web, so SmartScreen and Office protected view keep treating it as from the internet. A comment save does not strip that mark | Best effort: a missing, oversized (over 4 KB) or unreadable stream is skipped silently and the write goes on. Only `Zone.Identifier` is copied. Other alternate data streams, extended attributes, macOS quarantine and Finder tags stay with the old file. Nothing is added to a file that had no mark |

After a save, the new file takes the **folder's inherited permissions**: an explicit ACL on the old file, a grant or a deny, is gone. The same holds for `atomicWriteText`. Only the mode bits and the Windows mark are carried over. On macOS and Linux there is no probe (the mode check covers write permission) and no stream copy.

**Unsaved-source path rule.** The renderer reports which files have unsaved editor changes (`preview:commentSetUnsavedSources`) so a comment write cannot race an editor save. Main accepts a reported path only when it is fully qualified, lexically **inside the open project**, and free of a Win32 device or namespace prefix (`\\?\`, `\\.\`, `\??\`). A UNC path is resolved only when the project itself is on that share. Anything else is dropped before main resolves it; dropping is safe because comments never write outside the project. The list is capped at 500 paths and is per window. Since spec 024 (C6) every window reports every commentable file it holds unsaved (`.html`, `.htm`, `.md`, `.markdown` – `useUnsavedSourcesFeed`), whichever preview's comments are on, and the writer asks about **every** window: it refuses before it reads, and asks once more under the lock right before the final byte-and-identity re-check and the rename. That last lookup waits at most 250 ms (`UNSAVED_LOOKUP_MAX_WAIT_MS`) and then fails closed – the save is refused, never let through.

**Logs.** Comment logs carry the operation, a refusal reason, an errno code and a `stablePathDigest` of the path. They never carry comment text, an author, an email or a file name. SEC-20 scans every line of every log file for every spelling of the project path.

**Known residuals.**

- **A page can read the comments.** The page can `fetch()` its own HTML and read every block, names and emails included. This cannot be closed; the first-run notice says so and the email is optional.
- **Authorship is not verified.** The name is whatever the settings hold. Git history is the audit trail.
- **Comment text is an input to agents.** A hostile author, or a page snapshot, can carry instructions meant for a coding agent that later reads the file. Every block starts with a fixed note to agents, and snapshots are labelled "captured from the page", but a human decides what to act on.
- **Parse-to-rename race is narrowed, not closed.** An outside write landing between the final re-read and the rename is replaced. Node has no `openat`.
- **Tokens can be read by a page in a few cases.** A custom element defined before it is parsed, and a page `MutationObserver` with `attributeOldValue`, can read a token. Harmless, because tokens are re-validated from disk at Save.
- **A page can sit above or fight the overlay.** A page `<dialog>` or popover shown later sits above the overlay in the top layer. `document.open()` erases the preload's listeners; the preload puts them back and reports comments unavailable for that load. Re-attach is capped at 3 a second.
- **Nine existing log lines write the absolute project path.** These predate comments and are not comment logs. They are documented, not fixed in this feature: the git polling and git watcher start lines, the directory watcher's start, ready and "Directory changed" lines, and the renderer's project switch, git-status (two) and "Opened new panel" lines. SEC-20 allow-lists them by text; whether they become digests is open.
- **Files in another window.** Closed by spec 024 (C6) for Markdown and text files: their unsaved-editor guard asks every window. The HTML Preview's guard asks about its own window only (differences table D-61), so a tab in another Erfana window is not seen there; the disk re-hash at Save prevents a stale overwrite either way.

### Markdown Preview comments and the `file-comment:*` channels

Spec 024 adds comments to the Markdown Preview tab and moves both previews onto one shared comment base: the format core in `src/shared/comments/`, the write path and parse worker in `src/main/services/comments/`, the comment window and drawer in `src/renderer/src/components/Comments/`. The Markdown Preview is drawn by Erfana's own renderer, not by an untrusted page, so its comments use a separate IPC family, `file-comment:*` ([IPC patterns § File comments](ipc-patterns.md#file-comments-commentsfile-comment-handlersts-constants-in-file-comment-channelsts-spec-024)), and the same `CommentWriter` as HTML. Behind `markdownPreview.comments.enabled` (default on). Requirements: [spec 024](../specs/spec-t3-024-unified-comments/requirements/02-requirements.md) 024-NFR-005 and 024-NFR-008; architecture note [001](../specs/spec-t3-024-unified-comments/architecture/001-shared-comment-base.md) § 8 C17–C20.

**Who can call it.** `window.api.fileComments` exists on the **main-window** preload only; the previewed HTML page can reach none of these channels, and the page-reachable preload surface is unchanged (`previewPage.surface.pin.test.ts`). In the renderer only `services/comments/fileCommentGateway.ts` may touch the bridge (ESLint rule).

| Control | What it does |
|---|---|
| Sender gate first | Every request passes `registerHandle`, then `isTrustedSender` – the app's own top-level frame, as `image-export:run` – **before** the payload is read. An untrusted sender gets a refusal, never a parse |
| Strict, capped schemas | Every object is `.strict()` and every field has a named cap shared with the HTML schemas (paths, tags, quotes, keys, message text, the view); the text of a file is never sent, and a request that has it is refused; lines, ordinals and `baseHash` have fixed ranges (`file-comment-schema.ts`). Answers are re-validated before they leave; no handler throws |
| Confinement | A named `filePath` goes through `resolveConfinedPath` in project mode (inside the open project, an existing file, from the window that owns the project), then the comment file rules above: a kind's extension on the requested **and** the real name, the same kind for both, no link, one hard link. A window that closes, or a project that changes, while the path is being confined records nothing |
| Fixed kinds | The family serves only the kinds in `fileCommentKinds` (Markdown today) – never the HTML kind, never the `.txt` conformance kind used by tests |
| The list registers the panel | Main keeps no record of editor tabs, so `file-comment:list` is what records "this window's panel P shows real path R" (`fileCommentPanels.ts`, at most 64 panels per window, least recently listed out first). `openDraft` and every save are refused unless that record exists in the **sender's** window and, for a named path, resolves to the same real file. `file-comment:release` (`{ panelId }` only, strict) forgets a closed panel's record, keys and watch – looked up in the sender's own window, so no window can release another's panel |
| Single-use draft tokens | `file-comment:openDraft` mints a token bound to the window, the panel and the file (C17). An `add` must name one; thread operations name main-minted keys only, never a path. Same key store as HTML: a draft lives 10 minutes, at most 64 are held, keys are kept by list generation (8,192 soft, 65,536 hard) |
| Keep-alive cap | While a new-comment window is open the renderer mints a fresh draft every 4 minutes and saves with the newest one (C-14.2), but never past a day from the pick (`hostWindow.ts`, security review I-3). The HTML family's `preview:commentCommand` `keep-draft` has the same one-day cap main-side (`DRAFT_MAX_AGE_MS`) |
| Watch caps | One file watch per real path, whatever number of panels listed it; at most 64 watched files for the whole process (`fileCommentWatches.ts`). Past the cap a list is still answered, only without live updates. A watch closes with its last panel – another file listed, the panel closed (`file-comment:release`), the window closed, the project changed |
| Events to the owner only | `file-comment:changed` goes only to the windows whose panels listed the file, re-validated before it is sent |
| Comments off refuses | With `markdownPreview.comments.enabled` off, `list`, `openDraft` and `save` all answer `comments-off`: the list parses nothing, watches nothing and drops the panel's earlier record and watch, as the HTML family's sealed box when its comments are off. A kind without a Settings row is off |
| Write bound to the panel | The write goes to the real path the panel recorded at list time; a folder swapped under it since then refuses as `changed`. A save that finds the file changed after the rename uses up its draft, so a retry cannot add the comment twice (security review L3, L6) |
| Unsaved-edits veto | As for HTML: refused while any window holds unsaved edits for the file, asked again under the lock **before** the final byte-and-identity re-check and the rename, failing closed after 250 ms (L4) |
| Author from main | The reviewer's name and email come from main's own settings, never from a request |
| Logs | Channels, refusal reasons, schema issue codes, counts and path digests – never a path, comment text, selected words, an excerpt, a name or an e-mail (C20). Gate and corpus runs use a made-up identity |

**What may be parsed (Markdown limits).** The Markdown pipeline is not linear in every input – measured on the repo's pipeline, nested list items 1,000 deep take 52 s and deep quotes, raw `<div>`s or emphasis overflow the stack. So one linear scan of the text runs **before any parse** (`src/shared/markdownComments/markdownLimits.ts`), and a file past any limit is read-only "too large" – the parser is never called on it. The scan over-counts rather than under-counts (it does not know which lines are code), so a borderline file is refused as read-only, never damaged.

| Limit | Value | Constant |
|---|---|---|
| File size | 2 MiB (UTF-8 bytes) | `MARKDOWN_COMMENT_MAX_BYTES` |
| Lines (CR, LF and CRLF each end one) | 100,000 | `MARKDOWN_COMMENT_MAX_LINES` |
| Container nesting – block quotes and list items together, on any line | 32 | `MARKDOWN_COMMENT_MAX_NESTING` |
| Raw-HTML element nesting, over the whole file | 256 | `MARKDOWN_COMMENT_MAX_HTML_NESTING` |
| Emphasis delimiters left open at once in one paragraph | 64 | `MARKDOWN_COMMENT_MAX_EMPHASIS_NESTING` |
| Raw-HTML pieces (start, end, void and self-closing tags, `<!` and `<?` openers) | 5,000 | `MARKDOWN_COMMENT_MAX_HTML_NODES` |
| Places one save tries for the block | 4 | `MARKDOWN_COMMENT_MAX_SLOTS` |
| Rendered text a selection is searched in; past it the words are dropped | 100,000 characters | `MARKDOWN_SELECTION_SEARCH_MAX_CHARS` |

Every Markdown parse – the list, the buffer parse, locate, slots and the render check – runs in the comment parse worker under its heap ceiling, per-request time limit and poisoning (see [HTML Preview comments](#html-preview-comments)). Main never loads YAML. The pipeline packages are `devDependencies` because electron-vite bundles them into the main bundle, so they ship at runtime (architecture note C19).

**The render check.** Before a Markdown write, the writer renders the file before and after the insert through the preview's own pipeline (`src/shared/markdown/previewPipeline.ts`, with the same "preserve line breaks" setting as the preview) and compares the trees after parse and sanitize, with positions and comment nodes dropped and whitespace a browser does not render normalised (`mdRender.ts`). Parse and compare only: nothing in the document is executed. If the block would change how the file looks, the next place is tried (at most 4); if none passes, the save is refused with `COMMENT_RENDER_CHANGED` and nothing is written. This sits on top of the shared checks every kind runs (`verifySpliceBytes`, block count ±1, `@data` read-back, `isSafeInsert`): a kind chooses **where** the block goes and **whether** to refuse, never the bytes outside it. The block's indent must also match main's own read of the line (security review L4).

**Selected words in Markdown.** As for HTML, the renderer's words are never trusted: the Markdown kind keeps `sel` only when it finds the words exactly once, with their context, in its own parse of the file on disk; otherwise the comment is saved on the whole block and the window says so.

**Residual risks accepted in the spec 024 security reviews** (commit 9, `overlayCore`: 0 critical, 0 high; commit 12, `file-comment:*` and the Markdown kind: 0 critical, 0 high, 2 medium and 6 low, all fixed; commit 14, selection comments and comments-v2: 0 critical, 0 high, findings fixed):

- **The `overlayCore` scan catches accidents, not determined code.** The preview-page preload may import one pure folder; the contract scan rejects the known routes to a global, but someone writing code to defeat it on purpose could find one it does not model. Review of every change to that folder stays the control ([ADR 0006](adrs/0006-overlay-core-in-the-sealed-preload.md) § Known limits of the scan).
- **The compare-to-rename gap.** An outside write landing between the final re-check and the rename can be overwritten; the writer re-reads after the rename and reports "file changed during save" (owner decision, spec 024 overview § Accepted risks).
- **No backup copy.** A file outside git that is damaged despite the checks has no way back; the pre-save checks and git are the guard (owner decision).
- **The Markdown limits refuse some legitimate files.** The pre-parse scan over-counts by design – a fence full of `<div>`s counts as raw HTML – so such a file is read-only for comments. The limits are about ten times what a long hand-written document uses and are to be re-set from the corpus run.
- **The Markdown keep-alive cap is enforced by the renderer.** Main caps each draft at 10 minutes and holds at most 64, but the one-day cap on renewing a Markdown draft lives in `hostWindow.ts`, because a Markdown draft carries no target and is renewed by minting a fresh one. A compromised renderer could keep minting; it gains nothing it could not get by picking again.
- **A page can read Markdown comments too.** A previewed HTML page in the same project can `fetch()` a `.md` file like any other project file (risk 1 above), names and e-mails included. The identity step's notice names this risk for HTML files only.
- **Comment text is an input to agents.** Unchanged from HTML: every block starts with a fixed note to agents (one wording per file kind), but a human decides what to act on.

### Frames, same-tab links and open in browser (#124)

**Frames.** The CSP's `frame-src` names the page's **own** root token and nothing else – never the bare `erfana-preview:` scheme, never a host (not even an approved one), never `data:` or `blob:` – so a frame on another view's token or a remote host is refused by Chromium itself (`buildPreviewCsp`, `src/main/services/preview/previewCsp.ts`). A token that is not 32 lowercase hex degrades to `frame-src 'none'`. The policy carries **no `frame-ancestors`**: a sandboxed, opaque parent can frame a child only when the child sends none. That is safe because the scheme is handled only on preview sessions (`previewSchemeScope.test.ts` fails on any other `protocol.handle` site), so the only documents that can frame a preview page are preview pages, whose `frame-src` is this line. Behind the CSP, the frame guard (`previewFrameGuard.ts`, on `will-frame-navigate`) refuses any other token or scheme, a `src` frame deeper than `MAX_FRAME_DEPTH` (3) and, on a first load, past `MAX_FRAMES_PER_PAGE` (50); a frame it cannot judge is cancelled (fails closed). `nodeIntegrationInSubFrames` stays `false` (`previewSessionPolicy.ts`) unless HTML Preview comments are on; then it is the one key that changes, and under `sandbox: true` it runs the sandboxed, isolated preload in frames, not Node ([ADR 0005](adrs/0005-sub-frame-preload-one-receive-channel.md)). Frame documents are read for live reload only inside the project root, through the same `confinePath` gate as the protocol handler (`previewFrameSources.ts`). A leaf symlink used as a frame is refused by the handler's `O_NOFOLLOW` open (a missing file, 404) on macOS and Linux, whether it points inside the project or out; on Windows, which has no `O_NOFOLLOW`, the design expects the escape check to refuse it instead – not yet run there.

**Same-tab navigation.** `preview:navigate` takes a panel id plus a project file path and anchor, or Back / Forward with main's own history generation – never a URL or a token. A move target and a Back or Forward entry pass one gate in `previewViewNavigation.ts`: re-confined on the view's real root, `.html` / `.htm` on the real target, and eligible; a missing check fails closed. A resume opens on main's history entry only if that entry passes the gate. Otherwise it opens on the tab's own page, checked for `.html` / `.htm` and eligibility when it can be located (a page that fails, or cannot be judged, opens nothing); one that cannot be located (gone, or outside the root) is loaded at the renderer's path as a first open is, and the protocol handler's re-confinement makes it fail there. `preview:pageChanged` names the page from main's gated history entry, never from the URL that committed. A page's own in-page step (a hash change, `pushState`) becomes a new history entry only when a user gesture reached the view within `HISTORY_GESTURE_WINDOW_MS` (1 s), and the gesture is spent on the first read, so a script cannot fill the list and evict where the reader came from; otherwise it replaces the current entry. Back and Forward step with `goToIndex`, which does not honour Chromium's history-manipulation intervention – accepted, because the history is local to one sandboxed view. The **first** open of a tab still checks no page type and no eligibility main-side (the renderer checks eligibility before it makes the tab) – entry in [technical-debt.md](./technical-debt.md).

**Open in default browser** (`browser:openFile`, `BrowserLaunchService.ts`). After `isTrustedSender` and the strict schema, in order: a project is open; the requested name ends `.html` / `.htm`; it is lexically inside the project; it is canonically inside (`resolveInsideProject`); the **real** name passes the extension check too (a link `a.html` → `x.sh` is refused); the real path is a regular file. On Windows both name checks also refuse an NTFS alternate data stream – a `:` after the drive prefix, a leading `\\?\` stripped first – because `C:\p\tool.exe:x.html` ends `.html` but names a stream of `tool.exe` (`namesAlternateDataStream`). The launcher gets the real path it checked, never a `file://` URL, `#` or query, as one argv element with no shell; macOS runs `/usr/bin/open` by absolute path, Linux `/usr/bin/gtk-launch` with a checked `.desktop` id. A lookup failure falls back to the system's `.html` app (`shell.openPath`); a failed launch does not. Refusals and failures come back as a code plus fixed text, and logs carry `redactPath` names and short causes, never a Node error message.

**The browser-launch e2e seam.** `resolveLauncher` (`browserLauncher.ts`) checks `app.isPackaged` **first**, so a packaged build gets the real launcher before the environment or the global is read. Only an unpackaged build with `ERFANA_E2E_BROWSER_SEAM=1` and a function at `globalThis.__erfanaE2eBrowserLaunch` calls that function instead of `execFile` / `openPath`, and it receives only `{ via, appPath, filePath }`. The same unpackaged-only, environment-gated pattern as `ERFANA_E2E_FORCE_CRASH`.

**`preview:focusPage`** moves keyboard focus into the page for a reader on the panel's placeholder. It is sender-gated before the payload is read, takes a panel id only, looks the view up in the sender's own window, and answers `{ ok }` – it never throws. Nothing in the page can call it.

**`preview:copySelection`** (#463) is the menu's **Copy selection**. The same gates as `preview:focusPage` – sender-gated before the payload is read, a panel id only, the sender's own window – then main runs the page's own Copy command (`webContents.copy()`). The selection goes from the page to the system clipboard inside main; the renderer gets back `{ ok }` and never the text. It is not gated on a real press (`commentContextGate.ts`): that gate guards picks from the page's renderer, and this call comes from the trusted app renderer, which can already write the clipboard. Nothing in the page can call it. **`preview:selectAll`** is the menu's **Select all**: the same gates and answer, and main runs `webContents.selectAll()`. The page's `selected` flag on a right-click only decides whether Copy is enabled; it carries no text and is not trusted for anything else.

Two operational breakages are also accepted for this feature: projects on **external or network volumes** (see #60) and the **same project open in two Erfana windows**. Per repository policy, any vulnerability found in this feature after release goes to private advisory reporting, not a public issue.

## Worker thread security (v0.9.0)

Git status runs in a `worker_threads` Worker – same process memory space, no new sandbox boundary. Security: `validateProjectPath()` in IPC handler before worker; worker also rejects non-absolute paths (defense-in-depth). Native git uses `execFile` with array args (no `shell: true`). Git binary resolved via a hardcoded allowlist first (`/usr/bin/git`, `/usr/local/bin/git`, `/opt/homebrew/bin/git` on macOS and Linux), then an absolute `which` / `where.exe`, so a planted binary in the current folder cannot answer the lookup.

**The project's own git settings cannot make git run a program (v0.22.0).** A repository controls its `.git/config`, `.gitattributes` and hooks, and several keys make git start a command on its own. `src/main/utils/hardenedGit.ts`, shared by the git-status worker and the preview's `check-ignore` evaluator, narrows every spawn:

- the spawn's working folder is `os.tmpdir()`, never the repository; `-C <root>` selects it;
- the child gets an environment **allowlist** (`PATH`, `HOME`, `USERPROFILE`, `SystemRoot`, `TEMP`, `TMP`, `LANG`, `XDG_CONFIG_HOME`, `PATHEXT`) plus `GIT_CONFIG_NOSYSTEM=1`, `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, `GIT_NO_LAZY_FETCH=1` and `GIT_ALLOW_PROTOCOL=none`, so no other `GIT_*` variable reaches it;
- command-line overrides, which outrank any config file: `core.fsmonitor=false`, `core.hooksPath=<null device>`, `include.path=/dev/null` (a form Git for Windows accepts too), and for each filter driver the repository declares, empty `clean` / `smudge` / `process` and `required=false`.

The status run first lists the repository's filter drivers and partial-clone keys. A malformed name, a promisor remote or a partial clone fails closed: native git is not run and the worker falls back to the built-in isomorphic-git reader. Git for Windows' system line-ending settings are read once and passed back explicitly, so CRLF checkouts do not show as modified.

## Project-lock authenticity (HMAC-signed lock body)

Lens-review F6 – addressed in commit `19d9827` (Phase D Task D3b).

### Threat model

A process running as the same user on the same machine can write a forged lock file (denying us the project, or planting a fake "stale" lock to trigger an incorrect steal). The lock file's `pid`, `lastHeartbeat`, and `hostname` were previously trust-on-first-read – any same-user process could fabricate them.

### Mitigation

Every lock body is HMAC-SHA-256 signed with a per-user key: a random 32-byte secret generated once and stored encrypted with `safeStorage` in `~/.erfana/lock-hmac-secret.enc` (`src/main/utils/lockHmac.ts`). Every launch, and every Erfana instance of the same user, decrypts the same secret, so two windows on Windows – where `encryptString` output is randomised – recognise each other's lock (v0.22.0). The decrypted secret is cached in-process. The file is published by hard-linking a fully written temp file, so a second instance never sees a partial file and an existing secret is never overwritten.

Earlier builds used the ciphertext of `encryptString('erfana-lock-hmac-v1')` itself as the key. `verifyLock` still accepts that legacy key for verification only, never for signing; it can only match where `encryptString` is deterministic (macOS), so on Windows an older lock verifies as `invalid` and is re-acquired once. The key is loaded once per run with the async `safeStorage` methods (the sync ones are removed in Electron 46). On Electron 46 the legacy key can only come from `encryptStringAsync`; whether that reproduces the old macOS bytes is unverified, and if not, an older lock is re-acquired once there too ([docs/engine/electron-46-breaking-changes.md](engine/electron-46-breaking-changes.md#safestorage-changes)).

**How strong this is depends on the platform.** Only on macOS is the secret tied to the app (a Keychain item owned by Erfana). On Windows (DPAPI) and Linux (secret-service) any other program running as the same user can decrypt the secret, so there the HMAC catches corrupted locks and naive forgeries, not a determined same-user program.

- **Write path (5 sites):** `acquireLock`, `acquireLockRetry`, `requestFocus`, `writeHeartbeat`, `handleFocusRequest`.
- **Read path:** `readLockFile` verifies after Zod validation, BEFORE the parsed-lock cache populates. `'invalid'` → log warn + return null (lock is treated as if it didn't exist, so the next acquire proceeds normally).

### Verification outcomes

| Result    | Meaning                                        | Behavior                                                            |
|-----------|------------------------------------------------|---------------------------------------------------------------------|
| `valid`   | HMAC present and matches                        | Accept the lock as-is                                               |
| `missing` | HMAC absent (legacy lock from older build)      | Accept for backward compat; lock gets re-signed on next write       |
| `invalid` | HMAC present but doesn't match                  | **Treat as absent** – log warn at info level; next acquire proceeds |
| `no-key`  | safeStorage unavailable, or Linux without a running keyring | Accept; log warn once per process; HMAC disabled in this session    |

### Backward compat

The `hmac` field is `z.string().optional()` on `LockInfoSchema`. Existing lock files written by pre-D3 builds parse cleanly with no `hmac` (verification returns `'missing'` → accepted). When the lock is next refreshed by a heartbeat tick, the new write attaches an HMAC.

### What this does NOT defend against

- An attacker with **read access to the running Erfana process memory** (debugger attached, malware injected into the process) can extract the cached key and forge locks.
- A process running as a **different user** is already excluded by filesystem permissions on `%APPDATA%\Erfana\locks\` (the locks directory inherits user-private inheritance from `%APPDATA%`). The HMAC is defense-in-depth for the same-user attacker.
- On **Linux without secret-service**, Chromium encrypts with a public password, which has no real protection, so signing is turned off there (`no-key`). Electron can still name a keyring as the backend in that case, so Erfana looks at the encrypted data itself: the `v10` mark means the public password (`src/main/utils/linuxKeyring.ts`). API keys and browser sign-ins are not saved then either. On Windows and Linux with secret-service, treat the HMAC as best-effort against a same-user program (see above).

### Residual risk: honest-challenger stale-steal race

After A4 (`powerMonitor` resume), B1 (symlink TOCTOU), and D3 (HMAC), the major attack vectors are closed. But two healthy peer instances can still race between "this lock is heartbeat-stale" and "I just stole it" without an OS-level handshake. Tracked in `docs/technical-debt.md` as the F3 residual.

## Local Whisper trust chain (Phase 4, v0.9.4)

4-layer client-side trust model for the whisper.cpp subprocess (manifest Ed25519 sig + artifact SHA pin + per-spawn re-hash for TOCTOU + monotonic revision floor). Composition + attacker model: [`windows/whisper-trust-chain.md`](./windows/whisper-trust-chain.md). Decisions: [ADR 0001](./adrs/0001-self-host-whisper-binaries.md)–[ADR 0004](./adrs/0004-per-spawn-toctou-rehash.md). Operator runbook: [`windows/whisper-support-runbook.md`](./windows/whisper-support-runbook.md).

## Release signing (v0.9.5+, #174)

End-to-end signed multi-platform release pipeline. Full operator reference: [`build/release.md`](./build/release.md).

Trust anchors:

- **macOS**: Developer ID Application certificate + notarytool (user-auth mode: Apple ID + app-specific password + Team ID). Ticket stapled.
- **Windows**: Azure Artifact Signing (formerly Azure Trusted Signing) via app-registration X.509 certificate auth (electron-builder 26's `WindowsSignAzureManager` does not support OIDC `AZURE_FEDERATED_TOKEN_FILE`, so we use a rotatable cert instead – public key lives on the app registration, private key is a GitHub Secret). The NSIS installer `.exe` is signed and timestamped via `http://timestamp.digicert.com`.
- **Aggregate `SHA256SUMS`**: signed with the **same minisign keypair as the whisper-binaries manifests** – both `release.yml` and `whisper-binaries.yml` sign with the `MINISIGN_SECRET_KEY_BASE64` secret, and the published primary and rotation keys below are the two keys embedded in `src/main/services/whisper-pubkeys.ts` – covering every release artifact for macOS, Windows and Linux.
- **Linux**: the `.deb` and the `.rpm` have no signature of their own. The signed `SHA256SUMS` is their only anchor, and no package tool checks it at install time: the user does. `finalize` signs it only when both files are the ones that `build_linux.yml` tested (`scripts/release-files.mjs`).
- **Per-artifact provenance**: SLSA Build L2 attestations are currently **not enabled** – GitHub gates `actions/attest-build-provenance` to Enterprise Cloud for private repos. That gate no longer applies – the repo went public on 2026-06-16 – so attestations are now simply **not wired into the pipeline**; enabling them is a deliberate change to `release.yml`, not a plan upgrade. The minisign signature on the aggregate `SHA256SUMS` + per-platform Developer ID / Azure Artifact Signing already provide artifact authenticity without requiring GitHub as a trust anchor.

### Release minisign public keys (dual-key, ADR-0003 style)

Two keys are published. End-user tooling should accept a signature from either. This lets us rotate the active signer without re-signing historical releases.

**PRIMARY (active signer):** `4AEBCE8499845646`

<!-- minisign-pubkey-primary-begin -->
```text
RWRGVoSZhM7rShmOHr5lmt6v6wH8Tjm/nXItCg46Co+hxgvJFLWkv0fC
```
<!-- minisign-pubkey-primary-end -->

**ROTATION (standby successor, private half held offline):** `E8E4B205269790F1`

<!-- minisign-pubkey-rotation-begin -->
```text
RWTxkJcmBbLk6J2eWEDWHYcAmgpKfRqO5PR8oRRLUpgn5rgCaWmTvd9w
```
<!-- minisign-pubkey-rotation-end -->

The fence markers above are load-bearing – `.github/workflows/checks.yml` **Guard 5** (release-pubkey drift detector) `awk`s every key out from between them and asserts byte-equality against `docs/release-pubkey.txt`. That is the only comparison Guard 5 actually enforces today: it has a third leg for `README.md`, but the leg is wrapped in `if [ -n "$README" ]` and `README.md` contains no `RW…` key lines (it links to `docs/release-pubkey.txt` instead of mirroring the values), so the leg silently no-ops. **Two** copies are enforced – `docs/release-pubkey.txt` and this file. The `releasing-erfana` skill does **not** read this file: Phase 4.3 reads the canonical `docs/release-pubkey.txt` directly (`phases/phase-4-verify.md` §4.3). Do NOT remove or rename the markers without updating Guard 5 accordingly.

Canonical copy for offline retrieval: `docs/release-pubkey.txt` (the fenced blocks above are the second enforced copy). `README.md` § Release verification only *links* to that file – it does not mirror the key values, so there is no third copy to keep in sync. These are the **same** two keys that sign the whisper-binaries manifests (see the aggregate `SHA256SUMS` bullet above), so a compromise of the signing key affects both.

### End-user verification

```bash
# Integrity + aggregate signature (all platforms). `minisign -P` takes ONE
# base64 key and docs/release-pubkey.txt is a COMMENTED file publishing two,
# so extract the keys instead of cat-ing the file into -P. Either key is valid.
PRIMARY=$(grep -m1 -E '^RW[A-Za-z0-9+/=]+$' docs/release-pubkey.txt)
ROTATION=$(grep -E '^RW[A-Za-z0-9+/=]+$' docs/release-pubkey.txt | sed -n 2p)
minisign -V -P "$PRIMARY" -m SHA256SUMS -x SHA256SUMS.minisig \
  || minisign -V -P "$ROTATION" -m SHA256SUMS -x SHA256SUMS.minisig \
  || { echo "SIGNATURE VERIFICATION FAILED — do not run this download." >&2; exit 1; }

# --ignore-missing: SHA256SUMS lists the installers of EVERY system and you probably
# downloaded one. macOS without coreutils: shasum -a 256 --ignore-missing -c.
sha256sum --ignore-missing -c SHA256SUMS
```

Full verification recipes (macOS `codesign`, Windows `signtool`) are in [`build/release.md` § End-user verification](./build/release.md#end-user-verification).

## Browser tab on Surface Embed (engine plan S1, S4, S5)

The engine plan (`engine/PLAN.md` stream S, design in `engine/plan/04-security.md`) moves the browser tab's page out of a native view and into a `<webview>` in Erfana's main window, on Erfana's own Electron build ("erfana-engine": Electron 46 + Chromium's Surface Embed + Erfana's fixes). That gives Erfana's window a handle on signed-in pages for the first time, so this section lists every threat the move adds, what stops each one, the test that proves it and what is left over. The design text, the gate layers L1–L11 and the test register G-01…G-32 live in the plan (§ 4 and § 6); this section is the record of where each control stands.

**Status words.** *Implemented* – on `develop`. *On branch* – written and tested on an open branch, not merged. *Planned* – a plan task names it; no code yet. Since 2026-12-24 every window on Erfana's own build runs browser tabs in a `<webview>` (`src/main/services/browser/surface/engineSelector.ts`), so these rows apply to the app from its first release on that build. v0.24.1 and older do not run a `<webview>`.

### Threat model (engine plan S1)

#### Assets

| ID | Asset | Why it matters |
|---|---|---|
| A1 | Signed-in sessions in the per-project browser profile | Cookies for the user's real accounts (mail, GitHub, cloud consoles) |
| A2 | Terminal and the running agent | A prompt that reaches a shell runs as commands (owner-accepted SEC-2, [Prompts to the terminal](#prompts-to-the-terminal-530)) |
| A3 | Project files and Erfana's bridge | Full user-level file access |
| A4 | Erfana's process as a whole | Unsaved work and every terminal session die with a browser-process crash |
| A5 | The engine binary | The root of every other control |

#### Attackers

| ID | Attacker | Entry point |
|---|---|---|
| X1 | Hostile web page in a tab | Guest renderer, its frames, workers, pop-ups, navigations |
| X2 | Hostile content inside Erfana's window | Untrusted Markdown, Mermaid, HTML-preview text, page titles or text Erfana displays; any XSS in the window |
| X3 | Compromised window renderer (memory-bug exploit) | Mojo to `SurfaceEmbedHost`, Electron's internal `<webview>` IPC |
| X4 | Supply chain of the own build | Build machines, release assets, toolchain downloads |
| X5 | Time | An unpatched Chromium hole while Erfana lags, or upstream attention that fades |

#### Trust boundaries

```text
 Guest page (sandboxed renderer, project session)
     │  ①  navigation / pop-up / permission requests      → main handlers (today)
     │  ②  forwarded events (title, console, menus, URLs) → WINDOW   ← new, cut by L7
     ▼
 Window = Erfana main window (sandboxed renderer, default session, webviewTag on own build only)
     │  ③  Electron internal IPC (72 guest methods/properties) → main  ← new, Erfana's IPC gate does not see it
     │  ④  Mojo SurfaceEmbedHost (attach by token)             → browser process ← new
     │  ⑤  Erfana IPC (sender-gated, registry.ts)              → main  (today)
     ▼
 Main (Node, full trust) – attach guard, tickets, CDP, sessions
```

Today only ① and ⑤ exist; ②, ③ and ④ are the new surface.

#### Threats and controls

| ID | Threat | Asset | Attacker | Path | Control (file) | Test | Residual risk | Status |
|---|---|---|---|---|---|---|---|---|
| T1 | Page reaches the window or main (`parent`, `top`, `opener`, `postMessage`, the bridge) | A2, A3 | X1 | ① | Guest preferences are the frozen browser literal, no preload, Surface Embed process isolation (`browserWebPreferences.ts`; written by `writeGuestPreferences` in `src/main/services/browser/webview/attachGuard.ts`) | G-01, G-22 (`browser-hostile-pages`, `-hostile-terminal`, `-tab-isolation`) | Chromium sandbox escape in the guest – same as today | Implemented |
| T2 | Window asks for unsafe guest settings (`preload`, `nodeintegration`, `webpreferences`, `plugins`, `partition`, `allowpopups`, `useragent`, `httpreferrer`, `blinkfeatures`) | A3, A1 | X2, X3 | ③ | Deny by default: any attribute but `src` refuses the attach (`unexpectedParam`), then every preference key is deleted and the literal written by name (`attachGuard.ts`) | G-01 (`attachGuard.test.ts`) | None known | Implemented |
| T3 | Window loads a URL straight through `src` (`file:`, `javascript:`, `data:`) | A3 | X2 | ③ | `src` must be a live ticket; it becomes `about:blank` before the guest loads, and main loads the ticket's URL through the navigation policy (`attachTickets.ts`, `browserNavigationPolicy.ts`) | G-03 (`attachGuard.test.ts`) | None known | Implemented |
| T4 | Unarmed or forged attach (no ticket, reused, other window, expired, pre-reload) | A1 | X2, X3 | ③ | One-use, short-lived tickets bound to the window (L1, `attachTickets.ts`); one registry expectation per attach (L5, `browserSessionRegistry.expectWebview`); unbound guests closed on the next turn | G-02, G-04 (`e2e/browser-webview-lifetime.e2e.ts`) | None known | Implemented |
| T5 | Window drives a signed-in page: `executeJavaScript`, `insertCSS`, `downloadURL`, `capturePage`, `sendInputEvent`, `loadURL`, `print*`, `setUserAgent`, `openDevTools` and the rest of the 72 names | A1 | X2 | ③ | Guest shield (L6, `shieldGuest` in `attachGuard.ts`): an own, non-configurable `hostWebContents` that is always `null` makes Electron's `getGuestForFrame` check refuse every window call, read and write, including names a later Electron adds; main calls the guest directly, with no flag and no gap across an `await`. Differs from the plan's 72-name shadow list (§ 4.4); same effect, fewer moving parts | G-05 – G-08 (`e2e/browser-webview-shield.e2e.ts`) | A future Electron path to a guest that skips `getGuestForFrame` – G-05 fails on a new name until it is classified | Implemented |
| T6 | Page data leaks to the window through forwarded events (console, context-menu selection, titles with markup, sub-frame URLs such as OAuth codes) | A1 | X1 → X2 | ② | Event strip (L7, `stripForwarders`): every forwarder Electron adds between guest creation and `did-attach-webview` on an event outside `FORWARDED_EVENT_ALLOW_LIST` is removed, deny by default; `load-commit` and `did-fail-load` are out because they carry sub-frame URLs | G-09 (`browser-webview-shield.e2e.ts`) | Element-side events Electron fires without a main forwarder – none known on 46 | Implemented |
| T7 | Token theft: the window reads a guest's token from the open shadow root and attaches another tab's page to a rogue `<embed>` | A1 | X2 | ④ | Attach once (L11, `watchAttaches`): a second attach closes the guest on the next turn unless main armed one remount (`AttachTickets.armRemount`; no IPC channel for it yet); on Chromium 162+ a `ContentIdFilter` patch | G-10, G-11 (`browser-webview-lifetime.e2e.ts`, `browser-webview-host.e2e.ts`) | Remount arming is per window, so a hacked window can re-show only its own tabs (accepted, plan § 0 S-X8) | Implemented; filter planned (U9 / 04-S14) |
| T8 | Hacked window crashes the browser process through the `CHECK`s in `AttachConnector` and `SetSurfaceEmbed` | A4 | X3 | ④ | `validate_renderer_messages` patch on Chromium 162+ | G-29 (Chromium browser test) | Accepted on Chromium 160 (Electron 46): needs a window-renderer exploit first | Planned (U9, with the 48 rebase) |
| T9 | A sub-frame in the window binds the embed host or creates guests (a null `embedderFrame` skips Electron's frame check) | A1, A3 | X2 | ③, ④ | One frame only: CSP `frame-src 'none'` with `object-src 'self'` written out; sanitizer-schema guard; renderer lint against frame-like elements; `will-attach-webview` refused outside the main window; sub-frame `will-frame-navigate` refused (`src/main/services/session/mainWindowHardening.ts`, `src/renderer/index.html`) | G-12, G-13, G-14 (`e2e/main-window-hardening.e2e.ts`) | **srcdoc frames ([#614](https://github.com/qodeca/erfana/issues/614)):** `frame-src` does not cover `about:srcdoc` or an empty frame, and Electron sends no `will-frame-navigate`; main's frame watch removes every script-made sub-frame on `frame-created` before its scripts run (`mainWindowFrameWatch.ts`, `e2e/main-window-frame-watch.e2e.ts`). Residual: the parent reaches the first, empty document in the creating task | Implemented (S2; #614 removal S11) |
| T10 | Typing meant for Erfana lands in the page (focus hand-back bug; `inert` not honoured under a modal) | A1 (privacy) | X1 (passive) | ① | Chromium fix 2 in the engine + main-side key guard (L10) + modal key drop ([Gate as built](#gate-as-built-engine-plan-s4-s5)) | G-16, G-17, K9 (`e2e/browser-webview-keys.e2e.ts`, real keys, Linux) | `before-input-event` fires on the guest on 160 (measured on Linux); macOS and Windows not measured with real keys | Implemented |
| T11 | Guest fullscreen grants the window user activation | A3 | X1 | ① | Default-session permissions allow video media only (`defaultSessionPermissions.ts`); the main window denies `window.open` (`webContentsBaseline.ts`) | G-18 | Low; activation exists but buys nothing | Implemented (controls); G-18 planned |
| T12 | Guests outlive a window reload or crash | A1 | X2 | ③ | Lifetime (L9): a main-frame navigation, a dead renderer or a destroyed window closes that window's guests and revokes its tickets (`installWebviewAttachGuard`); Electron fix 3 as the second line | G-19 (`browser-webview-lifetime.e2e.ts`) | None known | Implemented |
| T13 | CSRF through fresh-loaded page-opened tabs (`SameSite=Strict` cookies, `Sec-Fetch-Site: none`) | A1 | X1 | ① | Page opens are not fresh loads: in a `<webview>` and in a native view the tab adopts the `webContents` Chromium created (`popups/TabWindowOpen.ts`; the `<webview>` guest runs with `disablePopups: false`, `webview/attachGuard.ts`, owner decision A8-Q2), so the request is cross-site. The context menu's **Open link/image in new tab** is a fresh main load (`BrowserTabService.openLinkTab`) | G-20 (`browser-page-opened-provenance.e2e.ts`) | Context menu: the victim gets its `SameSite=Strict` cookie and `Sec-Fetch-Site: none` (measured in both kinds of page on 2026-12-21; G-20 now runs from a `<webview>` only) – **accepted by the owner** (A8-Q1, [Risks knowingly accepted](#risks-knowingly-accepted) item 20); its test is marked `test.fail` | Page opens: implemented, `<webview>` and native view. Context menu: accepted risk |
| T14 | Local-file origin laundering through fresh loads (025-FR-005) | A3 | X1 | ① | Every navigation carries a source; a local file opens only from the sources in `LOCAL_FILE_SOURCES`, through its served folder (`browserNavigationPolicy.ts`, `BrowserTab.navigate`); a page open to a served folder is refused (`TabWindowOpen.addressAllowed`), and so is the context menu's new tab (`BrowserTabService.openLinkTab`, owner decision A8-Q3); the folder's request gate serves a top-level load only when Erfana armed it (`LocalFileServers.allowsRequest`) | G-21 (`browser-page-opened-provenance.e2e.ts`), `browser-local-files.e2e.ts` | None known | Implemented, `<webview>` and native view (A8) |
| T15 | Stock fallback runs with `webviewTag` on (untested plumbing) | A1, A3 | X4 / config | – | Engine identity: `own` only when the build-time record says so **and** the running Electron version matches; anything else is stock, and stock always gets the native view; no setting, variable or switch changes it (`src/main/services/engine/engineIdentity.ts`, `engineSelector.ts`; [`engine/identity.md`](engine/identity.md)) | G-15 (`engineIdentity.test.ts`, `engineSelector.test.ts`) | A stock binary of the same version passes the version match; the package-time check (P3) and the run-time shadow-root self-test are not built | Implemented (build record + selector); self-test and package check planned (S3, P3) |
| T16 | Wrong or tampered engine binary | A5 | X4 | – | `electron-engine.lock.json` pins tag, asset and SHA-256 per platform; `scripts/install-engine.mjs` refuses a mismatch; `scripts/engine-lock.mjs` never resolves "latest" | G-26, G-30 | The lock pins a build on an upstream beta (accepted by the owner, 2026-12-24); no rebuild-and-compare yet | Implemented (install time, and `scripts/release-supply-chain.mjs` in `release.yml` `prepare`); rebuild-and-compare planned (E12) |
| T17 | Fuses or ASAR integrity broken on the own build | A5 | X4 | – | `scripts/fuses.js` pins and reads back every fuse, unchanged wire ([Electron Fuses](#electron-fuses-2025-critical-security)) | G-26 (`scripts/fuses.test.mjs`; packaging read-back) | NFR-007 cookie check on the own build not yet run | Implemented (stock); own-build run planned (S8) |
| T18 | Erfana late on a Chromium fix | A1–A5 | X5 | – | 7-day clock per stable tag of the shipped line (2 days if exploited), weekly train, release watcher, an earlier engine tag in the lock as the escape | AC-S10 ([`build/electron-security-log.md`](build/electron-security-log.md)) | The released v0.24.1 ships 44.9.3, missing GHSA-296p until the first engine release (accepted, PLAN risk 1); no auto-update | Planned (U3, U4, T4) |
| T19 | Drag from Erfana's window into the page hands over internal drag types (file paths) | A3 | X1 | ② | Strip custom types on drag into the guest | G-27 (record only) | Low | Planned |
| T20 | Clickjacking of Erfana's DOM menus over or beside the page | A1, A2 | X1 | ① | Keep the 500 ms pointer guard for the surfaces over a page that take a choice: `POINTER_GUARD_MS` in the menu layer, `usePagePointerGuard` for the DOM surfaces over a `<webview>` page (menus, address suggestions, find bar). Toasts and dialogs drawn in the DOM have no guard | G-28 | Low | Implemented |
| T21 | Hostile page reaches a debug-only `DCHECK` path in Erfana's Chromium patches (fix 5 race seen 2 of 5 runs) | A4 | X1 | ① | Release builds are `is_official_build`; fuzz-style e2e on the outline and touch paths; weekly Testing (DCHECK) build | G-31 | Low on release builds | Planned (U5, S6) |
| T22 | XSS in the window becomes "control of every signed-in site" | A1 | X2 | ③ | `script-src 'self'`; sanitizer guard (S2); guest shield (T5); Trusted Types assessed | G-12, G-32 | High impact, low likelihood; script-made sub-frames (#614) are removed by main's frame watch | Implemented (CSP, S2, S4, #614 removal S11); Trusted Types assessed, not adopted (S11) |
| T23 | New CDP outline commands misused (any node, any style, the test-only command) | A1 | X2 via a main bug | – | Pinned parameters in `src/main/services/browser/cdp/cdpAllowList.ts`, `tab` kind only; `getPersistentOutlinesForTest` never allowed | G-24 | Low | Implemented (S5) |
| T24 | Page passes itself off as Erfana UI (origin spoofing) | A1, A2 | X1 | ① | Existing origin strip; the page is clipped to its box | G-22 (`browser-origin-spoofing.e2e.ts`) | None known | Implemented (native view); re-run on `<webview>` in S8 |
| T26 | **Surface Embed has no consumer in Chrome.** Upstream security triage, fuzzing and backports for `components/surface_embed/` may be weaker than for code Chrome ships, and the component may change without deprecation care | A1, A4, A5 | X5 | ④ | **Watch:** release watcher U3 follows commits and security bugs under Chromium `components/surface_embed/`, with a weekly digest that also proves the watcher is alive. **Fuzz:** G-29 and G-31 run on the weekly tier-1 Testing (DCHECK) build (U5) and on every Electron bump. **Exit:** the lock's `stock` entry builds on stock Electron, but the release check refuses it for a shipped platform (`SHIPPED_PLATFORMS` in `scripts/lib/release-supply-chain.mjs`): a release on stock Electron needs that check changed too, and the owner's decision | G-29, G-31; U3 digest | INFERRED: bugs here may be found later than in Chrome-shipped code; the exit runs the old engine untested end to end until the day it is used (accepted, PLAN § 5) | Planned (U3, U5) |

There is no T25 row; screen-reader rows were dropped with screen-reader support (owner, 2026-12-20).

**Out of scope here.** Chromium renderer exploits in the guest (contained by the guest sandbox, as today); the HTML preview (it moves second and reuses this gate then); pop-ups that keep their opener (they stay native windows with `webviewTag: false`).

**Evidence rule.** A G-row counts only when it runs inside Erfana, on the own build from a stable tag, OS sandbox on; runs are recorded under `docs/testing/engine-switch/<tag>/security/` (plan § 6, task S8). The 2026-12-17 probe results do not count.

### Gate as built (engine plan S4, S5)

What the code does when a browser tab's page runs in a `<webview>` in Erfana's main window. The T-rows are in the table above; the design is `engine/plan/04-security.md` § 4; the tests, by G-row, are in the [attack suite register](testing/engine-switch/attack-suite.md).

**When it applies.** Only in a window whose engine is `webview` (`selectEngine` in `src/main/services/browser/surface/engineSelector.ts`, chosen once when the window is created). That needs the engine identity `own`: stock Electron always gets the native view. The own build always gets `webview`, packaged or not; no setting or variable changes it. A tab a page opened itself stays a native view inside such a window. The guard itself is installed app-wide on every engine (`installWebviewHost` in `src/main/services/browser/browserAppSetup.ts`), so a `<webview>` is refused everywhere it is not expected.

**The flow, per tab.**

1. The page host asks `browser-tab:prepareWebview` for a panel (sender-gated, main-kind window only). Main opens the project profile and issues a ticket: a random UUID, one use, bound to that window, panel and session. It expires unused after 5 s (`ATTACH_WINDOW_MS`, `src/main/services/browser/webview/attachTickets.ts`).
2. The page host creates `<webview src="about:blank#erfana-ticket=<ticket>">` and sets no other attribute.
3. `will-attach-webview` on the window (`onWillAttach`, `src/main/services/browser/webview/attachGuard.ts`) refuses, and logs the reason, unless all of these hold:
   - the window is a registered main-kind app window – identity, not URL;
   - the element set no attribute but `src`. This is deny by default: `preload`, `nodeintegration`, `nodeintegrationinsubframes`, `plugins`, `disablewebsecurity`, `allowpopups`, `webpreferences`, `blinkfeatures`, `disableblinkfeatures`, `useragent`, `httpreferrer`, `partition` and any later attribute;
   - `src` is a live ticket of this window.

   It then deletes every preference key and writes the browser literal by name (`BROWSER_WEB_PREFERENCES` with `webviewTag: false`, no preload, the ticket's session, `plugins: false`, `disablePopups: false` – a page's open reaches the tab's window-open handler, as on the native view, owner decision A8-Q2). It sets `params.src` to plain `about:blank` and deletes `partition`, `useragent` and `httpreferrer`. Electron reads `src` from that same object, so the ticket never loads or enters the page's history.
4. The guest's `web-contents-created` turn, which happens inside the same call (`onGuestCreated`), does four things before anything else can call the guest:
   - it **shields** it (`shieldGuest`);
   - it records its listeners;
   - it **holds** it: window opens denied, navigations refused (`holdGuest`);
   - it binds it to the armed ticket by identity. A guest created without an armed ticket is closed on the next turn.
5. `did-attach-webview` (`onDidAttach`) **strips** the event forwarders (`stripForwarders`). A guest attached outside the guard, or one whose creation the guard did not see, is closed instead.
6. `browser-tab:create` with the ticket takes the guest for the new tab, once. A guest nobody takes within 15 s of its creation is closed (`CLAIM_WINDOW_MS`).

| Control (plan layer) | As built | Where it differs from the plan |
|---|---|---|
| Tickets (L1), params (L2), preferences (L3), host (L4), registry slot (L5) | Steps 1–4 above; the slot is `browserSessionRegistry.expectWebview`, withdrawn on the next turn whether used or not | L2 refuses **any** attribute but `src`, not a fixed list |
| Guest shield (L6) | An own, non-configurable `hostWebContents` that always reads `null`. Every window call, property read or write and detach goes through Electron's `getGuestForFrame`, which then refuses ("Access denied"), including names a later Electron adds. Main calls the guest directly, so there is no flag and no gap across an `await`. `scripts/check-guest-view-choke.mjs <electron source root>` is run by hand at an engine update and fails if a guest-view handler stops going through that check | One choke point instead of 72 shadowed names, a `GuestHandle` and a lint rule (04 § 4.4). Same effect, fewer moving parts |
| Event strip (L7) | Every listener Electron adds between creation and `did-attach-webview` is removed, unless its event is on `FORWARDED_EVENT_ALLOW_LIST`. Allowed: `did-attach`, `destroyed`, `close`, `render-process-gone`, `-focus-change`, `did-start-loading`, `did-stop-loading`, `dom-ready`, `did-finish-load`, `focus`, `blur`. Removed: `-will-enter-html-full-screen` (on it the element covers the whole window; without it a page in full screen fills its own box, 025-FR-019), the console, context menu, titles, favicons, find, navigation and sub-frame events, `-ipc-message-host` and `will-frame-navigate`. Listeners present at creation (Electron's `-add-new-contents`, `-run-dialog`; the app's baseline and clipboard hooks) and the guard's own stay. The guest keeps one `-run-dialog` and one `-cancel-dialogs` listener, but they are Erfana's: message boxes are data for a row, cut to 2000 characters. An HTML preview shows no message box at all: its CSP sandbox has no `allow-modals`. A handler installed after the guard loses its listeners, so new `web-contents-created` handlers go before `installWebviewHost` | `load-commit` and `did-fail-load` are **not** allowed (they carry sub-frame URLs); `focus` and `blur` are kept for the app's own hooks |
| Lifetime (L9) | A committed main-frame navigation of the window (`did-navigate`, a reload too), its `render-process-gone` or its end closes every guest of that window and revokes its tickets (`AttachTickets.closeHost`). `did-start-navigation` does not: a navigation the window's own guard cancels keeps every page | – |
| Attach once (L11) | A guest's second `did-attach` closes it on the next turn (never inside Electron's callback), unless main armed one remount for that guest in that window (`AttachTickets.armRemount`, `BrowserTabService.armRemount`). An arm is spent by one attach and expires | **No `browser-tab:armRemount` IPC channel yet**: no app path arms a remount (only an e2e test hook does). The A3 page host avoids re-attaches by keeping pages in one layer (`browser-webview-host.e2e.ts`: 0 re-attaches) |
| Keys (L10), modal key drop | One guard per window (`WindowKeyGuard`, `src/main/services/browser/input/keyGuard.ts`): it starts claimed and drops guest keys in a prepended `before-input-event` listener. The window claims it (`browser-tab:claimFocus`, sender-gated, empty payload) whenever focus moves from a page to one of its own elements, a dialog included, so the modal key drop is the same claim. Only a real mouse press in the page – also one the engine gives to the window's page element, never one a script made (#721) – Erfana focusing the page, or a Tab into it releases it | The claim is per window, not per tab. A page's `focus()` loop releases nothing (G-17) |
| CDP outline commands (§ 4.7, engine plan S5) | Tab kind only, and only in pick mode, like every `Overlay` command (`src/main/services/browser/cdp/cdpAllowList.ts`). `Overlay.setPersistentOutline` takes `outlineId` `hover` or `selected` and a `backendNodeId` (integer > 0); `nodeId` and `objectId` are refused. The optional `style` has a `color` (integer channels 0–255, alpha 0–1), a `width` 1–4 and `inset`; there is no `fillColor`. The optional `bubble` has offsets within ±10,000, a `size` 12–32 and two colours. `Overlay.clearPersistentOutlines` takes no parameter or one of the two ids. `Overlay.setPersistentOutlinesHidden` takes `hidden` only. `Overlay.getPersistentOutlinesForTest` is never allowed. The engine check is `cdpOutlineSupport.ts` ([Select mark in the page](#select-mark-in-the-page-530-u19-interim)) | The bounds are this file's choice (04 § 4.7 marks them INFERRED); they are not tied to design tokens |

**Removing a page.** The shield also refuses Electron's own detach, which a `<webview>` element sends when it leaves the document while its guest lives ("Access denied to guestInstanceId" in the window). So main reports a `<webview>` tab closed only once its guest is destroyed (`BrowserTabService.closeTab`), and the page host keeps a removed page's element, hidden and unnamed, until that report (`pageHostLayer.gone`, at most `LEAVE_TIMEOUT_MS`). Electron drops a destroyed guest before that report, so the element's detach then asks for nothing. Tested by `browser-webview-lifetime.e2e.ts` "S4: a closed tab and a project switch…".

**Residuals, as built.** The window can still read a guest's Surface Embed token from the element's open shadow root. Attach once makes a theft close that page, so the window learns nothing from it and the page is lost (G-10). A token from another window is not tested. Every residual of the threat model (T8 on Chromium 160, T11, the `srcdoc` gap #614) stands.

## Future enhancements

Auto-updates via signed electron-updater (deferred – not shipped with #174 per non-goals). Encrypted storage via OS keychain. Confirmation prompts before destructive operations. SLSA Build L2 attestations – still off, pending a deliberate pipeline change rather than a plan restriction: the original blocker (attestations gated to Enterprise Cloud for private repos) expired when the repo went public on 2026-06-16. **Windows code signing is now covered by #174; #166 narrows to NSIS installer UX. Branch protection on `main` + protected `v*.*.*` tag ruleset are live as of 2026-04-25 – see [`build/release.md` § Branch protection](./build/release.md#branch-protection-phase-i--done-2026-04-25).**

## References

Electron: [Security](https://www.electronjs.org/docs/latest/tutorial/security) · [Sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox) · [Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses) · [Context Isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation). Packages: [@electron/fuses](https://www.npmjs.com/package/@electron/fuses) · [electron-builder](https://www.electron.build/).
- See also: [IPC Patterns](./ipc-patterns.md) | [Architecture](./architecture.md) | [Testing](./testing/README.md)
