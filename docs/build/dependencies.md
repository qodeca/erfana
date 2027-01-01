# Dependencies in the packaged build

**Last verified**: 2026-08-23 against v0.17.2 (the `files:` allowlist in `electron-builder.yml`, `package.json`, installed `node_modules`); the version pins and overrides were re-checked against the v0.22.0 `package.json` and lockfile on 2026-10-25.

This document covers what electron-builder excludes from the packaged app, and how the native and heavyweight dependencies that *do* ship are handled.

---

## Exclusions

### Current configuration

```yaml
# electron-builder.yml — the three size exclusions at the end of the `files` allowlist
files:
  # ...
  - '!node_modules/jsdom/**'
  - '!node_modules/canvas/**'
  - '!node_modules/@mapbox/node-pre-gyp/**'
```

### What is actually excluded

| Glob | Installed? | Effect |
|------|-----------|--------|
| `node_modules/jsdom/**` | Yes — `jsdom: ^25.0.1` in `devDependencies`, ~4 MB on disk | Real exclusion |
| `node_modules/canvas/**` | **No** | No-op |
| `node_modules/@mapbox/node-pre-gyp/**` | **No** | No-op |

Only `jsdom` is installed. It is the DOM environment for two Vitest projects — renderer and preload (`vitest.renderer.config.ts` and `vitest.preload.config.ts` both set `environment: 'jsdom'`; `vitest.main.config.ts` uses `node`) — and is never imported by `src/main/`, `src/preload/`, or `src/renderer/` at runtime, so excluding it is safe.

`canvas` and `@mapbox/node-pre-gyp` appear in neither `package.json` nor `node_modules`. jsdom 25 no longer pulls `canvas` in (it is an optional peer, not a dependency), and with `canvas` gone its `@mapbox/node-pre-gyp` installer went too. Their globs are inert.

> **Correction (August 2026)**: earlier revisions of this document claimed ~15 MB for `canvas`, ~5 MB for `@mapbox/node-pre-gyp`, and ~50 MB saved in total. Those figures described packages that are not installed. The real saving from this block is the size of `jsdom` — single-digit MB, not tens.

### The allowlist change did not change any of this

Issue #43 turned `files:` from a negation-only list into an allowlist (two positive patterns plus the negations — see [electron-builder.md](./electron-builder.md#files-allowlist)). Nothing about `node_modules` moved with it. app-builder-lib builds the node-modules matcher separately in `getNodeModuleFileMatcher()`. On the normalised FileSet form electron-builder actually hands the hook it copies **every** filter pattern out of the `files:` list — positives included — but prepends `**/*`, which makes the positives inert there, so in effect **only** the `!`-prefixed patterns change what ships from `node_modules`. The three exclusions above still bind exactly as before — and so does the new `!**/{.env,.env.*,.npmrc}` / `!**/*.map` pair, which the `**/` anchor now reaches into the packed dependency tree with. There is deliberately **no** positive `node_modules` pattern: adding one would not add files (electron-builder ships production `node_modules` unconditionally), it would relocate the `!**/node_modules/**` exclusion app-builder-lib splices in and change the list's semantics.

### Criteria for adding an exclusion

- Listed in `devDependencies`
- Never imported by `src/main/`, `src/preload/`, or `src/renderer/`
- Larger than ~1 MB installed
- **Verify it is actually installed first** — an exclusion for a package npm never placed on disk buys nothing and rots into a false claim, which is exactly how the two no-ops above happened.

---

## Native modules

The app is packed into `app.asar`; native addons and executables are listed file by file in `asarUnpack` and load from `app.asar.unpacked/node_modules/`. A new native or spawned dependency needs an `asarUnpack` entry. See [asar.md](./asar.md).

### node-pty (terminal)

`node-pty` ships prebuilt binaries. The rebuild happens at install time, not at package time:

```json
"postinstall": "patch-package && node scripts/install-engine.mjs && node scripts/install-app-deps.mjs"
```

`patch-package` applies the committed `patches/node-pty+1.1.0.patch` (two hardened-Windows-11 build failures) and the [Markdown parser patches](#markdown-parser-patches), `scripts/install-engine.mjs` downloads the engine build that `electron-engine.lock.json` pins for this platform and checks its hash ([own Electron build](#erfanas-own-electron-build-engine-lock)), then `scripts/install-app-deps.mjs` rebuilds native modules for that build's version and ABI ([own Electron build](#erfanas-own-electron-build-engine-lock)).

Because `electron-builder.yml` sets **`npmRebuild: false`**, the packager does *not* rebuild from source during packaging. Two consequences fall out of that, both handled in the `afterPack` hook:

- npm strips the execute bit from `prebuilds/<platform>-<arch>/spawn-helper`, so the hook restores `0755` — without it, every terminal spawn in a signed build fails with `posix_spawnp failed`. See [fuses.md](./fuses.md#afterpack-also-chmods-node-pty-spawn-helper).
- node-pty vendors a prebuild for every target (~63 MB installed). The hook keeps only the build target's prebuild and, on `win32`, strips its `.pdb` debug symbols.

### ffmpeg-static and ffprobe-static (media)

Both are runtime `dependencies` and both are large: `ffmpeg-static` ~44 MB, `ffprobe-static` ~335 MB installed (it vendors a binary for every platform/arch).

- `beforePack` (`scripts/ensure-media-binaries.js`) downloads a hardcoded per-platform arch set of `ffmpeg` into `release/.media-cache/` — `x64` **and** `arm64` on macOS, the host arch elsewhere. The set does not follow the configured build target, so a mac build caches an x64 `ffmpeg` that `electron-builder.yml` (arm64-only dmg) never packs. Each is verified against a ~1 MB size floor and, on the arches listed in `FFMPEG_SHA256`, a pinned SHA-256 — currently `darwin-x64` and `darwin-arm64` only, so Windows is size-floor-only until `win32-x64` is pinned. CI runs `npm ci --ignore-scripts`, so `ffmpeg-static`'s own postinstall download never happens.
- `afterPack` copies the matching arch into the bundle, re-runs that same verification at the packed path, chmods it and every `ffprobe`, then prunes the foreign-platform/arch `ffprobe-static` trees — roughly 260 MB off a macOS build.

Full detail in [fuses.md](./fuses.md#afterpack-also-prunes-foreign-arch-native-binaries).

### @llamaindex/liteparse (document import) and its native binary

`@llamaindex/liteparse` is pinned exactly (`2.26.0`). From 2.x it is a Rust/NAPI package: the
platform-specific native binary ships as an optional dependency (`@llamaindex/liteparse-<platform>`,
e.g. `@llamaindex/liteparse-darwin-arm64`) alongside `libpdfium`. It no longer drags in `sharp`
(with its `@img/*` platform binaries), `@hyzyla/pdfium` or `tesseract.js`; OCR is built into the
native binary. English traineddata is the only language shipped in `resources/tessdata`; any other
`ocrLanguage` downloads that language's traineddata on first use — from
`github.com/tesseract-ocr/tessdata_best` (1.x used the Tesseract.js jsdelivr CDN) — into
`tessdataPath`, the same source-and-cache contract FR-027 describes. `sharp` and `tesseract.js`
remain **devDependencies** because the documentation-capture pipeline (`scripts/capture/`) uses them
at build time.

This is why the main-process build **must** keep dependency externalization on:

```typescript
// electron.vite.config.ts
main: {
  build: {
    // externalizeDeps defaults to true for main process (electron-vite convention).
    // This is REQUIRED for @llamaindex/liteparse, whose platform-specific
    // native NAPI binary (@llamaindex/liteparse-<platform>) must stay external.
    // Do not set externalizeDeps: false here.
    minify: true
  }
}
```

Setting `externalizeDeps: false` for `main` would ask Rollup to inline native `.node` addons into the main bundle, which cannot work. The dependencies stay external and ship in `app/node_modules/`.

The deferred high advisories in this chain ([issue #39](https://github.com/qodeca/erfana/issues/39) — `@llamaindex/liteparse` 1.x and its `sharp`) are cleared by the 2.x upgrade; neither `sharp` nor `@llamaindex/liteparse` 1.x is a production dependency any more.

---

## Markdown parser patches

`patch-package` also applies four patches to the Markdown parser:

- `patches/micromark+4.0.3.patch`
- `patches/mdast-util-from-markdown+2.0.3.patch`
- `patches/vfile-location+5.0.3.patch`
- `patches/hast-util-raw++parse5+7.3.0.patch` (the parse5 inside `hast-util-raw`)

Each replaces a step whose time grew with the square of the text, which froze the preview of a long document. The output is the same. `scripts/markdown-parser-patches.perf.test.mjs` checks that the patches are applied, that they give the same tree as the original code, and that the work grows in line with the text.

The version is part of the file name. After an upgrade of one of these packages, make its patch again, or drop the patch and its test cases if the package fixed the step. The patched code is MIT.

---

## Deliberate version pins — do not "fix" these

### chokidar 5.0.0 (exact, plus an override)

```json
"dependencies": { "chokidar": "5.0.0" },
"overrides":    { "chokidar": "5.0.0" }
```

Pinned exactly **and** forced across the whole tree by an `overrides` entry. chokidar 3 pulled `braces` (GHSA-vfj7-8cjw-p6xm, high, no patched release) into the production tree; with chokidar 5 it is dev-only. **Do not go back to v3.** chokidar 4+ is ESM-only, has no globbing (glob characters in a file name are taken literally; `disableGlobbing` no longer exists) and has no FSEvents on macOS – it opens one file descriptor per watched file. That is the reason the old 3.6.0 pin existed: on a large project folder (>~10k files) it exhausts the process FD limit and crashes the PDF/DOCX export render window at sandbox init. So on macOS the **project directory watcher** no longer uses chokidar: it runs on `NativeRecursiveWatcher` (Node's recursive `fs.watch`, which libuv serves from FSEvents, ~0 FDs per file), as on Windows – see [File watching § Watch backends](../file-watching/README.md#watch-backends-211). Single-file watches stay on chokidar, where the FD cost is small. The `Guard - chokidar 5 pinned, no braces in production` step in `checks.yml` fails CI on any drift or on `braces` reappearing in production. Dependabot ignores chokidar, so bump it by hand.

### lodash and lodash-es 4.18.1 (overrides)

```json
"overrides": { "lodash": "4.18.1", "lodash-es": "4.18.1" }
```

These are **CVE pins**, forced onto transitive consumers. 4.18.1 is a real published version that postdates common training data, so it frequently gets "corrected" back to 4.17.21 — doing so reopens the advisories the pin closes, and `npm audit` will flag it. Leave them alone.

### Other overrides

`dompurify` is floored at `^3.4.17`, forced through the tree. The `@electron/rebuild` pin that used to sit beside it was lifted in [#163](https://github.com/qodeca/erfana/issues/163).

- **`@electron/rebuild`** — the `3.7.1` override was added in v0.8.0 ([changelog](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v08.md), commit `291caa02`) to fix a CI build failure. The lockfile refresh had pulled in `@electron/rebuild` 4.x, whose `node-gyp` 12 requires Node `^20.17.0 || >=22.9.0` (`@electron/rebuild` 4.0.4 itself requires `>=22.12.0`), while the e2e job still ran Node 18; the same commit moved that job to Node 24. Every CI job and local development now runs Node 24 (`.nvmrc`, the `setup-node-with-retry` action default), so the engine constraint no longer applies. The override was removed and `app-builder-lib` 26.16.1's `@electron/rebuild ^4.0.4` resolves normally (4.2.1 in the lockfile at v0.22.0). **Do not re-add the pin without downgrading Node below 22.12.**
- **`dompurify`** — nothing in the repo records why. What is verifiable from `package-lock.json`: `dompurify` is not a direct dependency; `monaco-editor` requests exactly `3.2.7` and `mermaid` requests `^3.3.3`, and the override lifts both to the installed `3.4.17` (lockfile at v0.22.0). v0.22.0 raised the floor to `^3.4.17` for five published DOMPurify advisories, and Monaco's own vendored copy is redirected to the npm code at build time – see [security.md](../security.md) (search for `dompurify`) and the 0.22.0 Security notes in the [changelog](../CHANGELOG.md#0220). The reason for the original `^3.4.1` floor is still not recorded.

---

## Electron upgrade checklist

Some features lean on Electron and Chromium behaviour that is documented only in part. After any Electron major or minor bump, re-check these before release. HTML Preview comments ([design](../designs/comments/html-preview-comments.md) R17, [spike results](../spikes/html-preview-comments.md)) add the following:

| Re-check | Why it can break | Where it is pinned |
|---|---|---|
| **Sub-frame preload injection** – with `sandbox: true` and `nodeIntegrationInSubFrames: true` the preload still runs in every frame, including opaque-origin `erfana-preview:` frames, and `window === window.top` still tells the main frame from a frame | The overlay, token capture and click swallowing all live in the preload; no preload means no pins and an unguarded page | `src/preload/previewPage.frame.test.ts`, `previewSessionPolicy.test.ts` (policy freeze, both variants), `e2e/html-preview-comments-instrument.e2e.ts` |
| **`--erfana-hpc` renderer argument** – `additionalArguments` still reaches a sandboxed sub-frame preload in `process.argv` | It is the kill switch: if frames stop seeing it, the overlay is silently off there; if the main frame ignores it, the flag-off variant is wrong | `previewSessionPolicy.test.ts`, `e2e/html-preview-comments-preload.e2e.ts` |
| **Token strip timing** – the preload still strips element tokens before the first inline, `defer` and module script, and a token is valid on its first sighting before the preload's `DOMContentLoaded` | The one-sighting rule and the known residuals (custom elements, `attributeOldValue`) were measured on one Electron | `e2e/html-preview-comments-preload.e2e.ts`, SEC-26 and SEC-30 |
| **Document loads carry no `user-agent` header** (fetches and subresources do) and `webRequest.onErrorOccurred` still drops a failed request's note | The request-kind ledger uses this undocumented class signal to decide whether a load is instrumented | `PreviewRequestKindLedger.test.ts`, `PreviewRequestKindLedger.classes.test.ts`, M-065 and M-066 |
| **Closed shadow root overlay** – constructable stylesheets and `el.style` apply under a page CSP, the host's popover stays in the top layer, `beforetoggle` and `toggle` are still guarded, `checkVisibility()` options still work | The overlay is drawn only this way; a change shows as missing or unclickable pins | `e2e/html-preview-comments-preload.e2e.ts` (SEC-28, SEC-31), `overlayStyles.test.ts` |
| **`webContents.sendInputEvent`** with `globalX` / `globalY` – a pointer event still reaches the right frame and carries the expected `screenX` / `screenY` | The menu point is computed from the trusted event's screen position; the e2e helpers drive the native view the same way | M-067 (`commentMenuPoint.ts` point math) and the `html-preview-comments*` e2e specs |
| **`white-space-collapse` in computed style** – the preload still reads the parent's value as `collapse` or `preserve` | It decides own-lines or mid-line block placement; a missing or renamed value falls back to mid-line, which is safe but changes `git diff` | `picker.test.ts`, U-042 and U-043, E-019 |
| **`forced-colors`** – the overlay's pins and outline still use system colours under `forced-colors: active` | The overlay carries its own forced-colour rules | `overlayStyles.test.ts`, `pins.test.ts` |
| **Frame order** – `WebFrameMain.frames` order and `window[i]` still match, and `WebFrameMain.send` reaches a single frame | The parent maps child frames to `<iframe>` elements this way | J-017, `frameFileMap.test.ts` |

Run `npm run test:e2e -- e2e/html-preview-comments*.e2e.ts` on every platform you ship, not only the one you upgraded on.

## Erfana's own Electron build (engine lock)

Erfana runs on its own Electron build from [qodeca/erfana-engine](https://github.com/qodeca/erfana-engine), and on nothing else (owner decision 2026-12-24). The `electron` npm package supplies the types and `require('electron')`; `node_modules/electron/dist` holds the engine build.

- **`electron-engine.lock.json`** pins the binary per platform (`darwin-arm64`, `darwin-x64`, `linux-x64`, `win32-x64`): `{ "engine": "stock" }`, or `{ "engine": "own", "tag", "asset", "sha256", "size" }` for a release asset. The format and its checks live in `scripts/lib/engine-lock.mjs`; `scripts/engine-lock.test.mjs` fails on an invalid committed lock.
- **Tags** are `v<Electron version>-erfana.<n>`. Only the Electron part decides whether a build is a pre-release: `v46.0.1-erfana.1` is a stable 46.0.1, `v46.0.0-beta.6-erfana.0` is a beta.
- **Update a pin** with `node scripts/engine-lock.mjs pin <platform> <tag>`. It reads the release by tag (never "latest"), takes the SHA-256 from that platform's `SHASUMS256-<os>-<arch>.txt` and checks it against GitHub's digest. `node scripts/engine-lock.mjs stock <platform>` goes back to stock, and `node scripts/engine-lock.mjs check` validates the file. Only the named platform's lines change, so a Windows-only update leaves the macOS lines byte-identical.
- **Install** with `npm ci`; `postinstall` runs `scripts/install-engine.mjs`. The script downloads the pinned asset and checks its size and SHA-256 before it unpacks anything: a mismatch fails and unpacks nothing. It then swaps the build in as `node_modules/electron/dist` and writes `node_modules/electron/path.txt`. A platform with a `stock` entry (`darwin-x64`) or no entry gets the normal Electron download, so lint and unit tests run there, but the browser tab has no `<webview>` host; Erfana ships for neither.
- **Native modules** (node-pty): the last `postinstall` step, `scripts/install-app-deps.mjs`, sees the own build's marker and rebuilds for its `dist/version` and the ABI the build reports (`process.versions.modules`), passed to @electron/rebuild as `forceABI`. Plain `electron-builder install-app-deps` would build for the stock package's version, and `node-abi`'s table lags new majors (it maps 46.0.0-beta.6 to ABI 150; the build's real ABI is 154), so node-pty would be built for the wrong ABI. After an engine install by hand, run `node scripts/install-app-deps.mjs`.
- **Trap: old types.** `scripts/install-engine.mjs` swaps only the binary. The types come from the `electron` npm package, which only `npm ci` updates. After you pull or switch to a commit that changes `electron` in `package.json`, run `npm ci`. With the old package still installed, the local type check passes on the old types while CI fails (seen 2026-12-24: 44.9.3 types beside the 46 engine hid three type errors). `npm ls electron` shows the installed version.
- **Trap: stock Electron comes back.** When `dist/version` differs from the version of the `electron` package, a plain `npx install-electron` replaces the own build with stock Electron. Run `npm ci` afterwards.
- **Packaging:** `electron-builder.yml` sets `electronDist: node_modules/electron/dist`, so a package holds the installed build, and the release workflows set `ERFANA_REQUIRE_ENGINE=own`, which stops a build without it.
- **Not done yet:** the script does not check the minisign signature.

## Verification

To confirm the exclusions took effect after a macOS build:

```bash
npm run build:mac

# The arm64-only build emits mac-arm64/, not mac/
npx @electron/asar list release/*/mac-arm64/Erfana.app/Contents/Resources/app.asar \
  | grep -E "^/node_modules/(jsdom|canvas|@mapbox/node-pre-gyp)/"
# Should return nothing
```

To confirm the foreign-arch prunes ran, check that only the target arch survives:

```bash
ls release/*/mac-arm64/Erfana.app/Contents/Resources/app.asar.unpacked/node_modules/ffprobe-static/bin/
# Should list darwin/ only, containing arm64/ only
```

---

## Benefits

### Smaller app size

The `jsdom` exclusion is worth single-digit MB. The `afterPack` prunes are the change that actually moved the number: the macOS `Resources/app` payload dropped roughly 56% (791 MB → 347 MB) in v0.11.2 when foreign-arch binaries and renderer-only sources were removed.

The issue #43 allowlist fix is the most recent measurement (local macOS builds, August 2026). On the fix branch's original `v0.16.3` base the `.app` dropped from 612 MB to 581 MB and `Resources/app` from 350 MB to 319 MB, with the top-level entry count under `app/` falling from 23 to 3. After the branch was merged up to `v0.17.0`, the post-fix bundle re-measured at 588 MB `.app` / 327 MB `app/` (still exactly three top-level entries) — a little larger only because v0.17.0 carries more application code, confirming the allowlist holds across the merge. Treat any figure older than these as historical.

### Cleaner production bundle

- Test-only tooling stays out of the shipped tree
- Smaller surface to audit for vulnerabilities

---

See also: [ASAR packaging](./asar.md) | [Fuses](./fuses.md) | [Electron Builder configuration](./electron-builder.md) | [Build README](./README.md)
