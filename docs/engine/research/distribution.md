# Packaging, signing and distribution with Erfana's own Electron

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo (local paths and where signing keys are kept). Signing keys: kept as today (owner decision D-08).

Date: 2026-12-19. Area: how Erfana packages and ships when it runs on its own Electron 46 build (Surface Embed). Read-only research: no builds, no installs, no git or GitHub writes.

Tags: **MEASURED** = I ran a command or read the code/file (source named). **SOURCED** = official web page (URL named). **INFERRED** = my reasoning, not proven.

## 1. Bottom line

- **Signing, notarization, fuses and ASAR integrity carry over almost unchanged.** The own macOS build is in the same state as stock before signing (ad-hoc, linker-signed), and its fuse wire is identical to stock 44 (9 fuses, same default values). Erfana's existing guards (`scripts/fuses.js`, `scripts/resign.js`) will check the new binary the same way. (MEASURED, section 4)
- **What breaks is getting the binary into the build, not signing it.** Five concrete breaks:
  1. **The `electron` npm package's install step verifies against stock checksums.** Our zip fails that check, and when it is bypassed, `require('electron')` silently falls back to the stock binary in `node_modules/electron/dist` unless an env var is set in every process. So dev, unit tests and Playwright e2e could silently test **stock** Electron. (MEASURED, `node_modules/electron/install.js`, `index.js`)
  2. **`electronDist` pointing at our zip skips electron-builder's clean-up.** `default_app.asar` and the `version` file stay in the packed app. On macOS, `scripts/fuses.js` treats an unknown file beside `app.asar` in `Resources` as fatal, so the first `.dmg` build should fail with the current guard. (MEASURED in code; build failure itself INFERRED, not run)
  3. **The "mirror" route cannot carry committed hashes in electron-builder 26.18.0.** When `electronDownload` has `mirrorOptions`, electron-builder flattens it to `{mirror}` and drops `customDir` and `checksums`. Our release also has no `SHASUMS256.txt` for `@electron/get` to fetch. (MEASURED, `app-builder-lib/out/electron/ElectronFramework.js:26-39`, release asset list)
  4. **Two of the three build-machine signing keys need minisign 2.x.** GitHub's `ubuntu-latest` (Ubuntu 24.04) apt package is minisign 0.11, which cannot verify them. (MEASURED key headers; SOURCED Ubuntu package list)
  5. **Dependabot will keep bumping the `electron` npm package.** Its version must match the own build exactly, but today it is a caret range (`^44.9.0`). A bump without a matching own build gives a version mismatch. (MEASURED, `package.json:129`, `.github/dependabot.yml`)
- **The ADR's distribution details are partly stale.** ADR 0014 decision 13 says the build outputs carry "a `SHASUMS256.txt` and its minisign signature". The real release has **three** files (`SHASUMS256-<platform>.txt`), each signed by **its own machine key**. Two of those keys are the new SLH-DSA type. (MEASURED, `gh release view v46.0.0-beta.5-erfana.1 -R qodeca/erfana-electron`)
- **Electron 46 is still beta today.** Stable is planned for 2027-01-05, end of life 2027-06-22 (both tentative). The existing own build is 46.0.0-beta.5, and beta.6 has already shipped. An Erfana release should not ship a beta Electron. (SOURCED, releases.electronjs.org)
- **No auto-update.** Erfana ships only hand-downloaded `.dmg`/`.exe` files (`publish: null`). The 3/7/14-day limits of ADR decision 6 measure when the **release** comes out, not when users have it. (MEASURED, `electron-builder.yml`, `release.yml` finalize step)

## 2. What I checked

| Input | How |
|---|---|
| `electron-builder.yml`, `scripts/fuses.js`, `scripts/resign.js`, `package.json` | Read (MEASURED) |
| `.github/workflows/release.yml`, `build_mac.yml`, `build_win.yml`, `.github/actions/setup-node-with-retry/action.yml`, `.github/dependabot.yml`, `checks.yml` | Read, grep (MEASURED) |
| `docs/build/release.md`, `docs/build/electron-security-log.md`, `docs/build/dependencies.md` | Read (MEASURED) |
| electron-builder 26.18.0, `@electron/get` 3.1.0 (inside app-builder-lib) and 5.1.0, `electron` 44.9.3 npm package | Read the installed source in `node_modules` (MEASURED) |
| The own build `electron-v46.0.0-beta.5-darwin-arm64.zip` from a local copy of the release (`<build root>/.local/build/release/v46.0.0-beta.5-erfana.1/`) | Unzipped into the scratchpad; `codesign -dv`, `codesign --verify`, `electron-fuses read`, raw fuse-wire read, `plutil` (MEASURED). Not run as an app |
| `qodeca/erfana-electron` | `gh release view/list`, `gh api` (read-only) (MEASURED) |
| ADR 0014 (origin/develop), research notes in `.local/browser-tab-direction/`, build kit in `.local/erfana-electron-backup/` | Read; every claim re-checked below |
| Electron release dates | releases.electronjs.org/releases.json and /schedule (SOURCED) |
| minisign versions | GitHub releases of jedisct1/minisign; packages.ubuntu.com (SOURCED) |

## 3. How Erfana ships today

| Item | Today | Basis |
|---|---|---|
| Electron | npm `electron` `^44.9.0`, installed 44.9.3 | MEASURED `package.json:129`, `node_modules/electron/package.json` |
| Latest stock 44.x | 44.13.3 (2026-12-18). Erfana's lock is about 4 minor versions behind | SOURCED releases.json; MEASURED installed version |
| Packager | electron-builder 26.18.0 (exact pin). npm `latest` = 26.18.0; a `v26` tag points at 26.18.1 | MEASURED `package.json:130`, `npm view electron-builder dist-tags` |
| Shipped targets | macOS arm64 `.dmg` (notarized, stapled); Windows x64 NSIS `.exe` (Azure Artifact Signing). No Linux, no `.zip` | MEASURED `electron-builder.yml`, `docs/build/release.md` § Runner strategy |
| Where it is built | GitHub-hosted `macos-latest` and `windows-latest`, behind the `production-signing` approval | MEASURED `build_mac.yml:46`, `build_win.yml:51`, `release.yml` |
| How Electron gets into CI | `npm ci --ignore-scripts`, then an allowlisted `npx --no-install install-electron` (stock download, checked against `checksums.json` inside the npm package) | MEASURED `setup-node-with-retry/action.yml`, `node_modules/electron/install.js` |
| How Electron gets into the package | electron-builder downloads stock Electron through `@electron/get` (no `electronDist`, no `electronDownload`) | MEASURED `electron-builder.yml` has neither key |
| Fuses | RunAsNode off, CookieEncryption on, NodeOptions off, NodeCliInspect off (on for test builds), EmbeddedAsarIntegrity on, OnlyLoadAppFromAsar on, V8 snapshot off, FileProtocolExtraPrivileges on, WasmTrapHandlers on; `strictlyRequireAllFuses: true`; wire read back after the flip | MEASURED `scripts/fuses.js:689-741, 1767-1840` |
| ASAR integrity | Embedded hash compared with `app.asar` after pack (macOS + Windows) and again after Windows signing | MEASURED `scripts/fuses.js` `assertEmbeddedIntegrityMatches`, `scripts/resign.js` `verifySignedWindowsBundle` |
| macOS signing | Developer ID, hardened runtime, entitlements plists, `notarize: true`, then DMG notarized with `notarytool` and stapled; `codesign --verify --deep --strict` + `stapler validate` | MEASURED `electron-builder.yml`, `build_mac.yml:132-290` |
| Windows signing | Azure Artifact Signing via certificate auth; `signtool verify /pa /all /tw` on `*-setup.exe` | MEASURED `build_win.yml`, `docs/build/release.md` |
| Release integrity | `SHA256SUMS` over all assets + minisign signature (Erfana key) in `finalize` | MEASURED `release.yml:273-301` |
| Auto-update | None. `publish: null`; finalize deletes any leaked `latest*.yml` | MEASURED `electron-builder.yml`, `release.yml:253-272`, `docs/build/release.md` § Non-goals |
| Build attestations | Off by choice | MEASURED `docs/build/release.md` header note |
| Native modules | `node-pty` 1.1.0 uses `node-addon-api` (N-API, version-stable); `npmRebuild: false`; CI runs `npm rebuild node-pty` | MEASURED `node_modules/node-pty/binding.gyp`, `package.json`, action.yml |
| Electron update alarm | Dependabot daily npm block, `electron` kept out of groups (025-FR-041) | MEASURED `.github/dependabot.yml:10-21` |

## 4. The own build as it exists today (measured)

Release `v46.0.0-beta.5-erfana.1` on `qodeca/erfana-electron` (public), pre-release, published 2026-12-18T06:41Z. (MEASURED `gh release view`)

| Fact | Value | Basis |
|---|---|---|
| Assets | `electron-`, `chromedriver-`, `mksnapshot-v46.0.0-beta.5-{darwin-arm64,linux-x64,win32-x64}.zip`; `BUILD-INFO-<platform>.json` ×3; `node-v46.0.0-beta.5-headers.tar.gz`; `node-v46.0.0-beta.5-win-x64.lib`; `SHASUMS256-{linux-x64,macos-arm64,windows-x64}.txt` + `.minisig` | MEASURED |
| Missing compared with the plans | No combined `SHASUMS256.txt`, no `electron.d.ts`, no `ffmpeg-*.zip`, no symbol zips | MEASURED asset list vs. `own-electron-build-plan.md` § 4 and `own-electron-update-process.md` step 7 |
| Tag points at | `09065a6e…` – the series commit named in `BUILD-INFO` | MEASURED `gh api …/git/ref/tags/v46.0.0-beta.5-erfana.1` |
| Licence file in the repo | None detected (`license: null`) | MEASURED `gh api repos/qodeca/erfana-electron` |
| macOS zip signature | `Signature=adhoc`, `flags=0x20002(adhoc,linker-signed)`, no Team ID – **identical** to stock 44.9.3 | MEASURED `codesign -dv` on both |
| `codesign --verify --deep --strict` on the raw zip | Fails the same way on both stock and own ("code has no resources but signature indicates they must be present") – normal before electron-builder signs | MEASURED |
| Fuse wire | version 1, length 9, `101100011` – **identical** to stock 44.9.3 | MEASURED raw read of the sentinel in `Electron Framework` (both) |
| Info.plist | `CFBundleIdentifier com.github.Electron`, version `46.0.0-beta.5`, `LSMinimumSystemVersion 13.0` (same minimum as stock 44.9.3) | MEASURED `plutil -p` |
| Identity | The version text equals stock (`override_electron_version`), so `process.versions` cannot tell the own build from stock | MEASURED `BUILD-INFO-darwin-arm64.json` gn args; build reports G7 |
| Contents beside the app | `LICENSE` (Electron MIT), `LICENSES.chromium.html`, `version`; `Resources/default_app.asar` and `electron.icns` | MEASURED unzip listing |
| ffmpeg | `libffmpeg.dylib` is a separate library in the framework, as in stock | MEASURED file listing (both) |
| Node in Electron 46 | 26.15.0 | MEASURED build reports G7; SOURCED releases.json |
| Keys | macOS: Ed25519 ("minisign public key"); Windows and Linux: "minisign2" SLH-DSA | MEASURED – the build repo's public key files |

## 5. What changes and what breaks, piece by piece

### 5.1 Getting the binary for development and tests

- **Today**: `postinstall` → `install-electron` → download stock zip → check against `node_modules/electron/checksums.json`. (MEASURED)
- **Break**: our zip has different bytes, so the stock check fails. Setting `electron_use_remote_checksums` makes `@electron/get` fetch `SHASUMS256.txt` from the same mirror folder, and our release has no such file. That route 404s. (MEASURED `install.js`, `@electron/get/dist/index.js:23-44`, asset list)
- **Silent fallback trap**: `node_modules/electron/index.js` returns `node_modules/electron/dist/<path>` unless `ELECTRON_OVERRIDE_DIST_PATH` is set in **that** process. If the dist folder is missing, it downloads stock Electron by itself. A design that "sets `ELECTRON_OVERRIDE_DIST_PATH`" (the update-process design, § 4) only works if every later shell, `electron-vite dev`, vitest and Playwright run inherits the variable. If one does not, it runs stock without an error. (MEASURED `index.js:28-48`)
- **Fix (recommended)**: a small `scripts/install-engine.mjs` that downloads our zip, checks its SHA-256 against a **committed** lock file, and unpacks it **into `node_modules/electron/dist`** with `path.txt` and `dist/version` written. `install.js` then sees the build as installed and downloads nothing (its `isInstalled()` checks only `dist/version` and `path.txt`). This also needs a hash check at test start-up (for example a marker file with the zip hash, compared by the e2e global setup), because the version text cannot tell stock from ours. (Design INFERRED; mechanism MEASURED in `install.js:57-74`)
- `npm ci` deletes `node_modules`, so the script must run on every install: from `postinstall` locally, and in `setup-node-with-retry` in place of `npx --no-install install-electron`. (MEASURED action.yml)

### 5.2 Getting the binary into the package (electron-builder)

Three options, checked against the installed electron-builder 26.18.0 code:

| Option | What happens | Verdict |
|---|---|---|
| `electronDist: <our zip>` (or a folder holding `electron-v<ver>-<platform>-<arch>.zip`) | Extracts the zip and returns `false` → `cleanupAfterUnpack` keeps `default_app.asar` and `version`; still moves `LICENSE`/`LICENSES.chromium.html` | Works, but `default_app.asar` lands in `Contents/Resources`. `assertResourcesSiblingsAllowlist` allows only `app`, `app.asar`, `app.asar.unpacked`, `icon.icns`, `elevate.exe`, `LICENSE.electron.txt`, `LICENSES.chromium.html`, extraResources slots and `*.lproj`. That is fatal on macOS and a warning on Windows. **The first `.dmg` build is expected to fail** (INFERRED from code; not run). Fix: unpack, delete `default_app.asar` and `version`, and point `electronDist` at the cleaned folder. Or delete them in `afterPack` before the fuse/integrity checks. |
| `electronDist: <unpacked folder>` | Copies the folder (`copyDir`, no hard links), no clean-up | Same leftover issue. Also needs proof that the macOS framework symlinks survive the copy (the 2026-12-18 macOS build already lost them once, inside the build tree). (INFERRED) |
| `electronDownload` with a mirror | Legacy shape `{mirror, customDir}` works but has no `checksums` key, so `@electron/get` fetches `SHASUMS256.txt` from our release → 404. The modern shape `{mirrorOptions, checksums}` is **flattened to `{mirror}`** by `createDownloadOpts`, so `customDir` and the committed `checksums` are dropped. | Does **not** work as-is with today's release layout and electron-builder 26.18.0 (MEASURED `ElectronFramework.js:26-39`, `electronGet.js:672-720`). The research notes' "less code, but checksum from the same place" is the wrong reason: the real problem is that it fails |

Other packaging facts:

- `electronVersion` is read from `node_modules/electron/package.json` when not set (MEASURED `ElectronFramework.js` `createElectronFrameworkSupport`). Pin `electron` in `package.json` **exactly** (not `^`) to the upstream version of the own build, or set `electronVersion` explicitly. Then add a unit test that fails when the npm version and the lock file disagree. (INFERRED design)
- The `@electron/get` cache key is a hash of the download URL folder, so a stock and an own zip of the same version do not collide in the cache. (MEASURED `@electron/get` `Cache.getCacheDirectory`)
- Keep stock possible from the same config: pass `-c.electronDist=…` from the workflow only when the lock says `own`, so `electron-builder.yml` stays valid for the stock fallback. (Design from `own-electron-update-process.md` § 4 – holds; INFERRED)

### 5.3 Fuses and ASAR integrity

- The own build's fuse wire equals stock's (9 fuses, same defaults), so `buildFuseConfig` and `strictlyRequireAllFuses: true` work unchanged. (MEASURED)
- `@electron/fuses` 2.1.3 is the newest version and knows 9 fuses. If a later Electron line adds a fuse, the flip fails loudly until someone decides its value. That is the intended behaviour. (MEASURED `npm view @electron/fuses version`; code comment `fuses.js:693-695`)
- The comment "Electron 44 defaults, pinned" (`fuses.js:731`) needs updating. Re-check the defaults on 46 stable. (MEASURED comment; values identical on 46.0.0-beta.5)
- ASAR integrity: on macOS electron-builder writes `ElectronAsarIntegrity` into `Info.plist` (the own build already carries the key, for `default_app.asar`). On Windows it writes a resource into the `.exe`. Erfana re-reads both and compares them with `app.asar`. Nothing about this depends on who compiled Electron. (MEASURED plist key; INFERRED that electron-builder rewrites it the same way – the existing afterPack/afterSign checks will prove it on the first build)
- `GrantFileProtocolExtraPrivileges` stays on. That is a separate follow-up, not changed by this move. (MEASURED comment)

### 5.4 macOS signing and notarization

- No new step. The own zip is ad-hoc and linker-signed exactly like stock (MEASURED). `resetAdHocDarwinSignature` + electron-builder's Developer ID signing + `notarize: true` + the DMG notarytool step are unchanged.
- Notarization checks hardened runtime, secure timestamp and a supported SDK. The own build used Xcode 27.3 / SDK 27.3. I expect it to pass (INFERRED). **First proof is a `release.yml` dry run** (it has the `dry-run` switch).
- `entitlementsInherit` already grants JIT to all helpers. Surface Embed needs no new entitlement that I found (INFERRED; nothing in the port adds one).
- The `.dmg` bundles the own framework, so the GPL/licence notices must be inside: `LICENSE.electron.txt` and `LICENSES.chromium.html` (moved into `Contents/Resources` by electron-builder – MEASURED code) plus Erfana's `LICENSE`/`THIRD-PARTY-LICENSES.md`.

### 5.5 Windows signing

- No new step required. electron-builder renames `electron.exe` to `Erfana.exe`, edits resources, embeds the integrity hash and signs it through Azure. `verifySignedWindowsBundle` then checks the fuses and the hash on the signed file. (MEASURED `resign.js`)
- Whether stock `electron.exe` is unsigned: claimed in the build plan, **not measured** in this pass (the Windows zip is not on this Mac).
- Optional: `signExts: [".dll"]` to sign the Chromium DLLs too. electron-builder signs `.exe` by default and supports `signExts` (MEASURED `winPackager.js:203-215`). SmartScreen reputation follows the signing certificate, so a never-seen DLL is a minor risk (INFERRED). Each extra signature is one more Azure signing call per release (INFERRED).
- The Windows `default_app.asar` leftover (5.2) is only a warning there, but it still ships unless removed.

### 5.6 Native modules

- `node-pty` builds on `node-addon-api` (N-API), so it does not depend on Electron's ABI number (MEASURED `binding.gyp`). The own build keeps the upstream version text, so stock headers would match anyway (MEASURED gn args).
- The real change is Node 24 → 26 inside Electron 46. That is the same for stock 46. Test `node-pty`, `liteparse` and the ffmpeg/ffprobe helpers on 46. (SOURCED node version; test need INFERRED)
- The release has `node-…-headers.tar.gz` from one platform. The Windows report says the per-platform copies are not byte-identical (358,611 vs 358,587 bytes). Fine for N-API; it matters only if a non-N-API module ever needs our headers. (MEASURED report)

### 5.7 Checksums, signatures and pinned hashes

- **Trust anchor (recommended)**: an Erfana-committed lock file (for example `electron-engine.lock.json`) with `engine`, upstream version, release tag and the SHA-256 of `electron-v<ver>-darwin-arm64.zip`, `-win32-x64.zip`, `-linux-x64.zip`. It is reviewed in a pull request, and CI checks downloads against it. The minisign check is done **when the pins are updated** (a local script with minisign ≥ 2.0.0), not in every CI job. (INFERRED design)
- **Why not verify minisign in CI as-is**: the Linux and Windows keys are SLH-DSA ("minisign2"). minisign 2.0.0 shipped on 2026-12-05 (2.0.1 on 2026-12-08). Ubuntu 24.04 apt has 0.11-1, Ubuntu 26.04 has 0.12. Neither can verify the new type. CI would have to download and pin a minisign 2 binary itself. (MEASURED key headers; SOURCED github.com/jedisct1/minisign releases, packages.ubuntu.com)
- Should the three keys become **one** key type? Re-keying Windows and Linux to Ed25519 (`-E`, per BUILD.md § 4) would let any minisign verify. This is an owner question (section 9).
- The own release is a **pre-release** until the owner promotes it (MEASURED `isPrerelease: true`; BUILD.md § 6). Recommended gate: `install-engine.mjs` in release mode refuses a pre-release tag. (INFERRED design)
- Erfana's own `SHA256SUMS` + minisign (Ed25519, `ubuntu-latest` apt) is unchanged. (MEASURED)

### 5.8 Release workflow (`release.yml`, `build_mac.yml`, `build_win.yml`)

| Step | Change |
|---|---|
| `prepare` | Add: the lock file says `own` → the referenced `erfana-electron` release exists, is **not** a pre-release, and its asset sizes/hashes match the lock. Also check that the Electron version is not a beta, unless explicitly allowed for a dry run. (INFERRED design) |
| Setup action | Replace `npx --no-install install-electron` with `node scripts/install-engine.mjs` (stock or own by the lock). (MEASURED current step) |
| `build_mac` / `build_win` | Before `electron-builder`: fetch + verify + unpack + remove `default_app.asar`/`version`; pass `-c.electronDist=<folder>`. Nothing else changes in signing. (INFERRED) |
| `finalize` | Unchanged. |
| Release notes | Add a line naming the `erfana-electron` tag and its source commit, for the GPL source duty (`own-electron-build-plan.md` § 5). (INFERRED) |
| Asset set coupling | Unchanged: still 2 binaries + `SHA256SUMS` + `.minisig`. (MEASURED `docs/build/release.md` § Artifact set coupling) |
| Downloads | Public release, so no token is needed. Use `gh release download` with `GITHUB_TOKEN` to avoid anonymous rate limits. (INFERRED) |

`e2e-linux.yml` (required on `develop`) must also install the own Linux zip, or it tests stock Electron. (MEASURED that it uses the shared setup action; consequence INFERRED)

### 5.9 Dependabot and version drift

- Dependabot opens a pull request for every `electron` release, daily (MEASURED). With the own build, that pull request alone must not merge: the lock file and the own release must move with it. Recommended: a unit test that fails when `package.json` `electron` ≠ the lock's upstream version, so a lone Dependabot bump goes red. Keep Dependabot as the alarm clock. (INFERRED design)
- Release cadence check: on 44.x, four releases shipped 2026-12-16 to 2026-12-18 (44.13.0–44.13.3). Each one is a candidate for the "own build in 3 days" rule only if it is a security release. A three-machine build took about 3.5–11 hours per machine on 2026-12-17/18. (SOURCED releases.json; MEASURED build reports TIMINGS)

### 5.10 Licences and the GPL source duty

- `THIRD-PARTY-LICENSES.md:2823` lists `electron@44.9.3` as if stock. It must say "modified by Qodeca, source at `qodeca/erfana-electron` tag …". (MEASURED line; wording INFERRED)
- The own zip ships Electron's `LICENSE` and `LICENSES.chromium.html` (MEASURED). Whether that generated Chromium list is complete for our patches is part of the lawyer review (ADR decision 14).
- `qodeca/erfana-electron` has no licence file today (MEASURED). The patches modify MIT (Electron) and BSD (Chromium) code inside a GPL-3.0 product, so the repository needs an explicit licence statement. This is a lawyer/owner item (INFERRED).
- The source is "upstream tag + `series/` at the tagged commit" (MEASURED tag → `09065a6`). Two hotfixes were applied "in place" during the first build and then committed as delta patches in `series/` (MEASURED reports). The release procedure must forbid shipping a build whose tree was edited by hand outside the series. (INFERRED)

### 5.11 Auto-update

- None today, and none needed for this move (MEASURED `publish: null`). Consequence for decision 6: every engine security fix is a new Erfana download that users must fetch by hand. The 3/7/14-day limits stop at "release published". Adding auto-update would be a separate project with its own signing duties (`latest*.yml` is currently deleted on purpose). (INFERRED)

### 5.12 The stock-Electron fallback (ADR decision 7)

- Build side: one lock-file line (`engine: stock`) restores today's `install-electron` + default download. (Design from `own-electron-update-process.md` § 3.3 – holds; INFERRED)
- **Profile rule**: the fallback must use the **same or a newer** Chromium than the last own-build release. If it does not, per-project browser profiles written by Chromium 160 would be opened by an older Chromium (stock 44 = Chromium 152). Chromium does not support opening a profile from a newer version. Today's ADR text, "release on stock Electron with today's engine", does not say this. It needs to: "stock Electron of the **same line**". (INFERRED; the research note marks it inferred too)
- The fallback is only real if CI keeps building and testing it. This means two Electron binaries in CI (full e2e on one, a smoke set on the other) and a rehearsed `release.yml` dry run on stock. (INFERRED)
- Fallback releases also face the 14-day stock duty. Erfana's lock is on 44.9.3 while 44.13.3 is out (MEASURED). The browser has not shipped yet (security log), so no limit has been missed, but the fallback line has to be kept current.

## 6. Corrections to the existing material

| Claim (where) | Finding | Basis |
|---|---|---|
| Build outputs carry "a `SHASUMS256.txt` and its minisign signature" (ADR 0014 decision 13; build plan § 4; update process steps 10–11) | Wrong in detail: three per-platform `SHASUMS256-<platform>.txt`, three machine keys, two of them SLH-DSA | MEASURED release assets, public key files |
| Release includes `electron.d.ts`, ffmpeg zips, symbols, `LICENSES.chromium.html` as separate assets (build plan § 4, update process step 7) | Not published in `v46.0.0-beta.5-erfana.1`. `LICENSES.chromium.html` is inside the zip | MEASURED |
| "`electronDist` → the verified folder; electron-builder then … checks nothing" (build plan § 4) | True about checksums. Missing: `electronDist` also skips the `default_app.asar`/`version` clean-up, which trips `fuses.js` on macOS | MEASURED code |
| Mirror route "less code, but checksum from the same place" (build plan § 4, update process § 4) | The mirror route does not work today: no `SHASUMS256.txt` on our release, and `mirrorOptions`+`checksums` are flattened away by electron-builder 26.18.0 | MEASURED |
| "Sets `ELECTRON_OVERRIDE_DIST_PATH`" (update process § 4) | Fragile: any process without it silently runs the stock binary | MEASURED `index.js` |
| "electron-builder 26.18.1 `configuration.ts`" (update process § 4) | Erfana pins 26.18.0. 26.18.1 exists only under the `v26` dist-tag; `latest` is 26.18.0 | MEASURED `npm view` |
| "Stock macOS zips are ad-hoc signed" (build plan § 3) | Confirmed for 44.9.3 and for our 46 build | MEASURED |
| "Fuses and ASAR integrity work on a self-built binary" (build plan § 4) | Confirmed for the fuse wire (identical) | MEASURED |
| PORT-REPORT: patches "NOT compiled" (task brief) | Stale for 46.0.0-beta.5: three platforms were compiled and published on 2026-12-18 | MEASURED release + reports |
| ADR decision 4: base line Electron 46 | 46 is beta (beta.6 out on 2026-12-17); stable 2027-01-05, EOL 2027-06-22 (both tentative) | SOURCED releases.electronjs.org/schedule |
| ADR Context: "earliest stable Electron with it is likely Electron 48 (around late April 2027)" | The schedule page lists only up to 47 (stable 2027-03-02, tentative); 48's date is not published | SOURCED schedule |

## 7. Recommended design (summary)

1. **One lock file** in Erfana: `engine` (`own`/`stock`), upstream version, release tag, SHA-256 per platform zip. Changed only in reviewed pull requests.
2. **`scripts/install-engine.mjs`** replaces `install-electron` (locally and in the setup action). `own`: download → SHA-256 vs. lock → unpack into `node_modules/electron/dist` → write `path.txt`, `dist/version` and an `erfana-engine.json` marker with the hash.
3. **Test-time guard**: e2e global setup and a unit test compare the marker with the lock, so a run on the wrong binary fails.
4. **Packaging**: workflows pass `-c.electronDist=<cleaned folder>` (`default_app.asar` and `version` removed) only for `own`. Alternatively, `fuses.js` removes those two files in `afterPack` and the allowlist stays strict.
5. **Version pin**: `electron` exact in `package.json` and equal to the lock, enforced by a unit test. Dependabot stays the alarm.
6. **Signing**: unchanged. Optionally `signExts: [".dll"]` on Windows.
7. **Pin updates**: a local script verifies each platform's `.minisig` with minisign ≥ 2 and writes the hashes. `prepare` refuses a pre-release or beta tag for a real release.
8. **Licences**: modified-Electron entry in `THIRD-PARTY-LICENSES.md`, a source line in every release note, a licence file in `qodeca/erfana-electron`.
9. **Fallback**: stock Electron of the same line, built and smoke-tested in CI, rehearsed with a `release.yml` dry run.
10. **First proof**: a `release.yml` dry run on a branch with the own build. Pass = signed + notarized `.dmg` and signed `.exe`, all fuse/integrity checks green, terminal works, Linux e2e green on the own Linux zip.

## 8. Verdicts on ADR 0014 decisions this area touches

| # | Decision | Verdict | Why |
|---|---|---|---|
| 2 | Erfana ships its own Electron build | holds | Signing, notarization, fuses and integrity work on it unchanged (MEASURED). Packaging needs the install script and a clean-up step (5.1, 5.2) |
| 4 | Base line Electron 46 | holds-with-change | 46 is still beta. The first Erfana release must wait for a stable 46.x (planned 2027-01-05) and be rebuilt on it. EOL 2027-06-22 leaves about 5.5 months before 48 is needed (SOURCED) |
| 5 | Three build targets | holds | Erfana ships only macOS arm64 and Windows x64. Linux x64 is needed for `e2e-linux` (MEASURED) |
| 6 | Security time limits 3/7/14 days | holds-with-change | With no auto-update the limits end at "published", not "installed". The fallback must be stock of the same line (profile downgrade) |
| 7 | Native-view engine as safety net on stock Electron | holds-with-change | Add "stock Electron of the same or newer line". CI must keep building and smoke-testing stock. Today's stock lock (44.9.3) is already behind 44.13.3 |
| 13 | Owner's machines; GitHub Releases on `qodeca/erfana-electron` with `SHASUMS256.txt` + minisign; Erfana pins hashes | holds-with-change | The real layout is three per-platform checksum files and three machine keys, two needing minisign 2.x, which GitHub's Ubuntu runner lacks. Pinning hashes in Erfana is the right anchor, and the ADR text should say so |
| 14 | Codecs as stock; lawyer review | holds | `release.gn` imports the stock codec settings and `libffmpeg.dylib` stays a separate library (MEASURED). Add to the lawyer list: no licence file in the source repo; the modified-Electron licence entry |
| 17 | Source is public in `qodeca/erfana-electron` | holds-with-change | Public, tag points at the series commit (MEASURED). Needs a licence file, a "no hand edits outside `series/`" rule, and a source line in each Erfana release note |
| 19 | Exit: archive the repo, keep binaries online | holds | Old Erfana lock files keep pointing at those release assets. Archiving keeps them downloadable (INFERRED) |

## 9. Questions for the owner

1. Re-key the Windows and Linux build machines to Ed25519, so any minisign can verify, or keep SLH-DSA and require minisign 2 wherever a check runs?
2. Should a pre-release (beta) Electron ever reach a published Erfana release, or only dry runs and internal builds?
3. Should Windows also sign the Chromium DLLs (`signExts: [".dll"]`), at the cost of more Azure signing calls per release?
4. Is "the stock fallback must be the same Electron line as the own build" accepted as an amendment to decision 7?
5. Is auto-update still a non-goal, given that the security limits end at "release published"?

## 10. Sources

- Erfana repo: `electron-builder.yml`, `package.json`, `scripts/fuses.js`, `scripts/resign.js`, `.github/workflows/{release,build_mac,build_win,checks}.yml`, `.github/actions/setup-node-with-retry/action.yml`, `.github/dependabot.yml`, `docs/build/release.md`, `docs/build/electron-security-log.md`, `docs/build/dependencies.md`, `THIRD-PARTY-LICENSES.md`
- ADR 0014: `git show origin/develop:docs/adrs/0014-browser-tab-on-surface-embed-in-an-erfana-built-electron.md`
- Installed code: `node_modules/electron/{install.js,index.js}`, `node_modules/app-builder-lib/out/electron/ElectronFramework.js`, `…/out/util/electronGet.js`, `…/out/winPackager.js`, `node_modules/@electron/get/dist/{index.js,Cache.js,artifact-utils.js}`, `node_modules/node-pty/binding.gyp`
- Own build: a local copy of `electron-v46.0.0-beta.5-darwin-arm64.zip` from the release; `.local/erfana-electron-backup/build/{BUILD.md,UPDATE.md,COORDINATOR.md,reports/}`
- `gh release view v46.0.0-beta.5-erfana.1 -R qodeca/erfana-electron`; `gh api repos/qodeca/erfana-electron`; `gh api repos/jedisct1/minisign/releases`
- https://releases.electronjs.org/releases.json and https://releases.electronjs.org/schedule (read 2026-12-19)
- https://packages.ubuntu.com/search?keywords=minisign (read 2026-12-19)
- `npm view electron-builder dist-tags`, `npm view @electron/fuses version` (2026-12-19)

## Challenge review

Adversarial re-check, 2026-12-19. Read-only. Each of the 15 key claims was re-tested against primary sources. Result: 14 hold, 1 is weak, none of the 15 is refuted. One claim in the body (section 5.4) is wrong, and the report missed six things.

### Claims re-tested

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Own macOS zip is ad-hoc, linker-signed, no Team ID, same as stock 44.9.3 | Holds | MEASURED: `ditto -x -k` of the own zip into the scratchpad, then `codesign -dv` on `Electron.app`, `Electron Framework.framework` and all four helper apps. Both builds show `flags=0x20002(adhoc,linker-signed)`, `TeamIdentifier=not set` |
| 2 | Fuse wire is version 1, 9 fuses, `101100011` on both | Holds | MEASURED: sentinel `dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX` occurs once in each `Electron Framework`, followed by bytes `1, 9, 101100011` on both |
| 3 | `electronDist` = zip skips removing `default_app.asar` and `version` | Holds | MEASURED: `ElectronFramework.js` `selectElectron()` returns `false` for a zip, a folder holding the zip and an unpacked folder. `cleanupAfterUnpack` deletes those two files only when `isFullCleanup` is true. Nuance: on macOS, `version` sits next to `Electron.app`, outside the bundle, so it does not reach the `.dmg`. Only `default_app.asar` matters there. On Windows, `version` lands next to the `.exe` and ships |
| 4 | `fuses.js` would fail the `.dmg` on `default_app.asar` | Holds (code path confirmed, still not run) | MEASURED: `ELECTRON_OWNED_RESOURCES_ENTRIES` (`fuses.js:599-602`) does not list `default_app.asar`. `assertResourcesSiblingsAllowlist` throws unless the platform is `win32`. It runs from afterPack (`fuses.js:2154`). No other app-builder-lib file removes `default_app.asar` (grep). `electron.icns` is removed by `macPackager.js:398-402`, so it is not a second offender. The report rightly labels the failure INFERRED |
| 5 | `mirrorOptions` is flattened to `{mirror}`, dropping `customDir` and `checksums` | Holds | MEASURED: `ElectronFramework.js:33-37`. The result has no exclusive keys, so `electronGet.js` `buildElectronArtifactConfig` treats it as the legacy shape |
| 6 | Release layout: per-platform `SHASUMS256-*.txt`, no combined file, no `.d.ts` or ffmpeg, pre-release | Holds | MEASURED: `gh release view … --json` gives 20 assets as listed, `isPrerelease: true`, published 2026-12-18T06:41:13Z |
| 7 | Windows and Linux keys are minisign2 SLH-DSA; macOS key is Ed25519 | Holds | MEASURED: public key headers ("minisign2 public key"; "minisign public key"). SOURCED: the minisign 2.0.0 notes say new key pairs use SLH-DSA and that 0.12 and earlier cannot verify them (https://github.com/jedisct1/minisign/releases/tag/2.0.0). The public key files read were the local backup copy, not the live repo |
| 8 | minisign 2.0.0 released 2026-12-05; Ubuntu 24.04 ships 0.11-1, 26.04 ships 0.12 | Holds | SOURCED: `gh api repos/jedisct1/minisign/releases` (2.0.0 2026-12-05, 2.0.1 2026-12-08). packages.ubuntu.com lists noble 0.11-1, resolute 0.12-1build1 and 26.10 0.12-1build2 |
| 9 | `require('electron')` uses `dist` unless `ELECTRON_OVERRIDE_DIST_PATH` is set; it downloads stock when missing | Holds | MEASURED: `node_modules/electron/index.js` `getElectronPath()`. Also, `install.js` `isInstalled()` checks only `dist/version`, `path.txt` and that the executable exists. It never checks a hash |
| 10 | 46 stable 2027-01-05, EOL 2027-06-22; 47 stable 2027-03-02 | Holds | SOURCED: https://releases.electronjs.org/schedule, all marked tentative. 48 is not listed |
| 11 | No auto-update | Holds | MEASURED: `electron-builder.yml:118` `publish: null`; `release.yml` step "Delete leaked auto-updater files" |
| 12 | node-pty 1.1.0 is N-API, so it does not depend on the ABI | Holds | MEASURED: `binding.gyp` uses `node-addon-api` targets and includes. A grep of `node-pty/src` found no direct `uv.h`, `node.h` or `v8::` use |
| 13 | Stock 44.x is at 44.13.3 (2026-12-18); Erfana has 44.9.3 | Holds | SOURCED: releases.json. MEASURED: `node_modules/electron/package.json` |
| 14 | A fallback to an older Chromium line risks opening a newer profile, so the fallback must be the same line or newer | **Weak** | Still INFERRED, yet section 5.12 states it as a rule. The primary source is softer. Chromium's `docs/user_data_storage.md` (https://chromium.googlesource.com/chromium/src/+/HEAD/docs/user_data_storage.md) says an older build reads newer data "to the extent possible" and keeps the files it cannot read. So the risk is lost or ignored site data (cookies, storage) in the browser-tab partitions, not a hard failure. Electron shows no Chrome profile-error dialog. Nobody has measured what a Chromium 152 Electron does with a Chromium 160 partition. Keep the rule as a precaution, labelled INFERRED |
| 15 | `qodeca/erfana-electron` has no detected licence | Holds | MEASURED: `gh api repos/qodeca/erfana-electron` gives `license: null`. The root listing has no LICENSE file. README.md has no "licen" match |

### Body claim that is wrong

- **Section 5.4, "The own build used Xcode 27.3 / SDK 27.3"**: the SDK part is wrong. `otool -l` on the own `Electron Framework` shows `LC_BUILD_VERSION minos 13.0, sdk 26.5`, the same as stock 44.9.3. Xcode 27.3 is installed on this Mac (`xcodebuild -version`), but Electron's build pins the 26.5 SDK. This is good news for notarization: the SDK matches what stock ships. (MEASURED)

### What the report missed

1. **The repo's "Latest" release is not the own build.** `gh release list -R qodeca/erfana-electron` shows four releases. The one marked **Latest** is `pr54314-ci-builds-2026-12-17`: upstream CI test builds of the unmerged PR, not a pre-release. It also holds platforms Erfana does not use (darwin_x64, linux_arm64). Any script that downloads "latest", and any gate that only refuses pre-releases, would pick it up. Pin by tag and hash, and mark these older releases as pre-release or delete them. (MEASURED)
2. **There is a second, stale trust anchor in the repo.** `RELEASE-ASSETS.sha256` at the root of `qodeca/erfana-electron` lists hashes for the three `pr54314-*` releases only. It has nothing for `v46.0.0-beta.5-erfana.1`. Either the release procedure keeps it current or it should be removed, so the Erfana lock file stays the only anchor. (MEASURED via `gh api …/contents/RELEASE-ASSETS.sha256`)
3. **The SLH-DSA signature file name does not follow minisign 2's default.** minisign 2.0.0 puts SLH-DSA signatures in `<file>.minisig2`. The release publishes `SHASUMS256-{linux-x64,windows-x64}.txt.minisig`. A verifier that relies on the default name may look for the wrong file, so the pin-update script must name the signature file explicitly (`-x`). (SOURCED for the naming: the 2.0.0 release notes. The effect on `-V` without `-x` is INFERRED, not tested)
4. **A route that the mirror verdict overlooks.** electron-builder 26.18.0 reads a seeded `SHASUMS256.txt-<version>` (or `SHASUMS256.txt`) from the `@electron/get` cache root as inline checksums (`electronGet.js` `resolveSeededChecksums`). The legacy `{mirror, customDir}` shape plus a seeded checksum file built from the committed lock would let `electronDownload` verify our zip without a combined `SHASUMS256.txt` on the release. Caveat: the cache root is shared with stock downloads, so a seeded file with our hash for the same file name could break a stock build of the same version. `electronDist` with a cleaned folder is still simpler. (MEASURED code; that it works end to end is INFERRED)
5. **The stock 44 fallback has a hard end date.** The schedule gives Electron 44 an EOL of 2027-03-02 (tentative). That is less than two months after 46 stable. The "native-view engine on stock Electron" safety net therefore needs stock 46 (or 45, EOL 2027-04-27), not today's 44 line. The same-line rule (item 14) and EOL both point the same way. (SOURCED: schedule)
6. **The live repo keys were not compared with the backup.** The key-type claim reads the local backup copy of the public keys. Before a pin-update script trusts a key, compare it byte for byte with the live build repo's copy. (INFERRED gap; not checked here)
