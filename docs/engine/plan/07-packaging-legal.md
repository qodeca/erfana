# 07 – Packaging, distribution and legal

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)". There is no lawyer and no legal gate (owner decision D-12); the build repo is `qodeca/erfana-engine`. Tasks P-1…P-23 map to PLAN streams E and P.

Date: 2026-12-19. Part of the engine-switch plan (Surface Embed in an Erfana-built Electron). Status: accepted plan, in progress.

Tags: **MEASURED** = a command was run or a file was read (source named). **SOURCED** = public page (URL named). **INFERRED** = reasoning, not proven. (changed 2026-12-20: person-day estimates removed – no person-days, owner decision D-04.)

Inputs: `research/distribution.md` and `research/legal.md` (body and challenge reviews – refuted or weak claims are not used as fact), `research/build-pipeline.md` and `research/update-process.md` (challenge reviews), `decisions.md`, the corrected-facts list, and a spot check of the app repo (`electron-builder.yml`, `package.json`, `scripts/fuses.js`, `.github/actions/setup-node-with-retry/action.yml`, `.github/workflows/*.yml`, `THIRD-PARTY-LICENSES.md`).

## 0. Review fixes applied (2026-12-19, binding over older text below)

From `review/completeness.md` (C), `review/feasibility.md` (F), `review/risk.md` (R). Overview: `../PLAN.md`.

| Fix | Finding | Change |
|---|---|---|
| L-X1 | C-H5 | **Lock file** renamed `electron-engine.lock.json` and made **per-OS** (schema in § 4.1 below). § 4.7 `prepare` and the acceptance criteria check the entry for each OS being packaged. |
| L-X2 | C-H4 | § 4.3 identity: the package-time tree-hash check is step 3 of the single design in `04` § 4.10, which also writes the `ENGINE` constant into `app.asar`. |
| L-X3 | C-H10, F-M3, R-M5 | Removed: no lawyer and no legal gate (changed 2026-12-20: D-12). |
| L-X4 | C-M5, F-L3 | § 4.9 "take down" of `pr54314-ci-builds-2026-12-17`: **relabel first** (not "Latest", title and body say "upstream PR CI test build, sample credits, not for use"); delete only after a private copy of its assets exists (owner D-17). |
| L-X5 | F-M9, R-M7 | Removed: no Chromium source archive step (changed 2026-12-20: D-12, PLAN E5/E6). |
| L-X6 | C-L7 | Removed: archive storage check no longer needed (changed 2026-12-20: D-12). |
| L-X7 | C-M12 | New task **P-23**: at each line hop, check the line's supported macOS/Windows versions and Node version against Erfana's stated support; put the result in release notes and README. |

New task: **P-23** OS-support check per hop. (changed 2026-12-20: P-22 removed with the archive; estimates removed – D-04)

## 1. Bottom line

- Signing and notarization need **no new step**. The own macOS zip is ad-hoc and linker-signed like stock, its fuse wire is identical (9 fuses), and it links the same macOS SDK 26.5 (MEASURED, distribution report + challenge, `codesign -dv`, `otool -l`).
- What must be built is **the path that gets our binary into dev, tests and the package** – and a check that proves it is ours. Today every route either fails or silently falls back to stock Electron (MEASURED, `node_modules/electron/index.js`, `install.js`, `app-builder-lib` `ElectronFramework.js`).
- The **trust anchor** is a lock file committed in Erfana with one SHA-256 per platform zip. The build repo's signatures are checked only when the pins change.
- The **legal side is behind the technical side**. The public build repo has no licence, looks like official Electron, has unpublished patched trees, and its "Latest" release ships sample credits instead of Chromium's notices (MEASURED, legal report + challenge). These are fixed **before** the first Erfana release that carries the engine, by the owner-decided steps in PLAN E5–E8 – rename, licence file, "not official Electron" note, relabel (changed 2026-12-20: D-12, no lawyer).
- (changed 2026-12-20: effort total removed – D-04.)

## 2. Goal

1. Any Erfana build (dev, unit, e2e, release) runs the engine named in one committed lock file – own or stock – and fails loudly if it runs anything else.
2. Signed, notarized macOS arm64 `.dmg` and signed Windows x64 `.exe` built from the own engine, with all existing fuse, ASAR-integrity and signature checks green.
3. Every release meets its licence duties: notices inside the app, the engine source reachable as PLAN E5/E6 decide, a source line in the release notes. (changed 2026-12-20: D-12)
4. Nothing Qodeca publishes presents the build as official Electron.
5. (Removed: lawyer answer on codecs and wider legal questions – changed 2026-12-20: D-12, no lawyer; stock codec settings kept.)

Out of scope here (other plan sections): compiling the engine, the patch series, the attach gate, the native-view fallback engine itself, the security clock. This section only consumes their outputs.

## 3. Starting point (verified)

| Item | State today | Tag |
|---|---|---|
| Electron in Erfana | `"electron": "^44.9.0"` (caret), installed 44.9.3; latest 44.x is 44.13.3 | MEASURED `package.json:129`; SOURCED releases.electronjs.org |
| Packager | `electron-builder` 26.18.0, exact pin; no `electronDist`, no `electronDownload` | MEASURED `package.json:130`, `electron-builder.yml` |
| How Electron arrives | `postinstall`: `patch-package && install-electron && electron-builder install-app-deps`; CI: `npx --no-install install-electron` in the shared setup action, used by `checks.yml`, `advisory-checks.yml`, `e2e.yml`, `e2e-linux.yml`, `build_mac.yml`, `build_win.yml` | MEASURED `package.json:60`, `action.yml:71`, grep of workflows |
| Shipped targets | macOS arm64 `.dmg` (notarized, stapled), Windows x64 NSIS `.exe` (Azure Artifact Signing). No Linux artefact | MEASURED `electron-builder.yml`, `docs/build/release.md` |
| Auto-update | None (`publish: null`; finalize deletes leaked `latest*.yml`) | MEASURED `electron-builder.yml:118`, `release.yml:253` |
| Release integrity | Erfana `SHA256SUMS` + minisign (Ed25519 key, apt minisign on `ubuntu-latest`) | MEASURED `release.yml:204-301` |
| Resources allowlist | `scripts/fuses.js` `ELECTRON_OWNED_RESOURCES_ENTRIES` does not include `default_app.asar`; unknown sibling is fatal on macOS | MEASURED `fuses.js:599-614` |
| Fuse comment | "Electron 44 defaults, pinned" | MEASURED `fuses.js:730` |
| Notices in app | `LICENSE`, `THIRD-PARTY-LICENSES.md` via `extraResources`; electron-builder adds `LICENSE.electron.txt`, `LICENSES.chromium.html` | MEASURED `electron-builder.yml:26-29`; legal report |
| `THIRD-PARTY-LICENSES.md` | Lists `electron@44.9.3` as plain MIT, no "modified" note | MEASURED line 2823 |
| How that file is generated | Not found in the files I checked (no generator script referenced in `package.json`) | MEASURED (negative) |
| Own build release | `v46.0.0-beta.5-erfana.1`, pre-release, 20 assets, 3 × `SHASUMS256-<platform>.txt` + `.minisig`, verified with minisign 2.x and `-x` | MEASURED `gh release view` (distribution + build-pipeline challenge) |
| Build repo | Public, no licence, "Latest" = `pr54314-ci-builds-2026-12-17` with 401-byte sample credits; three patched-tree commits not on GitHub; stale `RELEASE-ASSETS.sha256`; `publish` uses `--clobber` | MEASURED (legal challenge M1, M2; distribution challenge items 1–2; build-pipeline challenge) |
| Binary identity | `BRANDING.json` = product `Electron`, bundle id `com.github.Electron`; version text equals stock | SOURCED https://raw.githubusercontent.com/electron/electron/v46.0.0-beta.6/shell/app/BRANDING.json ; MEASURED Info.plist |
| Codec args | `release.gn` → `all.gn` (`proprietary_codecs=true`, `ffmpeg_branding="Chrome"`), `is_component_ffmpeg=true` – same at v44.9.3, v46.0.0-beta.5, beta.6, main | MEASURED (legal report) + re-fetched `release.gn` at v46.0.0-beta.6 |
| Already shipped GPL binary | `ffmpeg-static` FFmpeg 6.0, `--enable-gpl --enable-nonfree --enable-libx264 --enable-libx265`, no source pointer in v0.24.1 notes | MEASURED (legal report, `ffmpeg -buildconf`) |

Corrections to the input material that this section relies on:
- The ADR's "a `SHASUMS256.txt` and its minisign signature" is wrong in detail: three per-platform files, three keys (MEASURED).
- The "mirror" route (`electronDownload`) does not work with electron-builder 26.18.0 and today's release layout (MEASURED `ElectronFramework.js:26-39`). The update-process design's "set `ELECTRON_OVERRIDE_DIST_PATH`" is fragile: any process without the variable runs stock silently (MEASURED `index.js`).
- "The own build used SDK 27.3" is wrong: SDK 26.5, same as stock (MEASURED `otool -l`, distribution challenge).
- The firm source duty comes from LGPL-2.1 **§ 4** (Blink's WebKit-derived code, FFmpeg are the Library itself) and MPL-2.0 § 3.2, plus downstream GPL-3 – not Qodeca's own GPL. § 4 has no written-offer route (legal challenge claims 10, 12, M3; reading INFERRED).
- "Compiling ourselves creates no new codec duty" is weak: the public standalone runtime zips are a codec-bearing distribution of their own (legal challenge claim 13).
- "Publicly available object code is outside the EAR" is overstated; the BIS page adds a notification condition and a Note 2 on combined items (legal challenge claim 14).
- HEVC hardware decoding at Chromium 160 covers Linux too (SOURCED `media_options.gni` at 160.0.8195.20, legal challenge claim 7).

## 4. Design

### 4.1 Engine lock file (trust anchor)

`electron-engine.lock.json` at the Erfana repo root (one name in every section – § 0 L-X1). **Per-OS** schema, so "macOS on own N, Windows on stock N" is expressible (owner question 12, D-14):

```json
{
  "schema": 2,
  "electronVersion": "N.x.y",
  "buildRepo": "qodeca/erfana-engine",
  "platforms": {
    "darwin-arm64": {
      "engine": "own",
      "releaseTag": "vN.x.y-erfana.K",
      "chromiumVersion": "…",
      "sourceTag": "erfana-vN.x.y-erfana.K",
      "zip": { "name": "…zip", "size": 0, "sha256": "…" },
      "unpackedTreeSha256": "…",
      "droppedPatches": [],
      "signingKey": "RW…"
    },
    "win32-x64":  { "engine": "stock" },
    "linux-x64":  { "engine": "own", "…": "…" }
  }
}
```

(changed 2026-12-20: `buildRepo` is `qodeca/erfana-engine` – the rename is decided; the `chromiumSourceAsset` field is dropped because no Chromium source archive is hosted – D-12, PLAN E5/E6.)

- `electronVersion` is shared: both engines on one OS set and across OSes stay on the same upstream version (same-or-newer rule). A unit test proves a flip of one OS leaves the other entries byte-identical.
- `engine: "stock"` for an OS restores today's path for that OS (`install-electron` + default download). This is the build-side code switch for the stock fallback (C3 – PLAN § 5).
- Changed only in a reviewed pull request. CI trusts the hashes, not the build repo.
- Signing keys: kept as today (owner decision D-08). (changed 2026-12-20: D-08)

### 4.2 Getting the engine into dev and tests

`scripts/install-engine.mjs` replaces `install-electron` in `postinstall` and in the shared setup action.

- `stock`: calls `install-electron` as today.
- `own`: downloads the platform zip from the pinned tag (by tag, never "latest"), checks size and SHA-256 against the lock, unpacks **into `node_modules/electron/dist`**, writes `path.txt`, `dist/version`, and a marker `dist/erfana-engine.json` holding the zip hash. `install.js` then treats Electron as installed and downloads nothing; its `isInstalled()` checks only `dist/version`, `path.txt` and the executable (MEASURED `install.js:57-74`).
- macOS unpack uses `ditto -x -k` (keeps framework symlinks; a build-tree copy lost them once – MEASURED build report; that `ditto` avoids it is INFERRED).
- Release mode (`--release`) refuses a pre-release tag and a beta version (decisions: no beta Electron in a published release).
- `npm ci` wipes `node_modules`, so the script runs on every install (MEASURED action.yml).
- Uses `gh release download` with `GITHUB_TOKEN` in CI to avoid anonymous rate limits (INFERRED).

### 4.3 Engine-identity check

The version text of the own build equals stock (`override_electron_version`), so `process.versions` cannot tell them apart (MEASURED BUILD-INFO gn args). Three layers:

1. **Install time**: marker hash = lock hash, else the install fails.
2. **Test time**: e2e global setup and a unit test compare the marker with the lock. A run on the wrong binary fails before the first test.
3. **Package time**: the release job hashes the unpacked engine folder against a per-platform "unpacked tree hash" written into the lock by the pin-update script, before `electron-builder` runs. After signing the bytes change, so this is the last point where a byte check works (INFERRED).

A visible identity (a version suffix such as `46.x.y-erfana.N` via `override_electron_version`) is the cleaner long-term answer and serves the naming duty (4.9), but electron-builder takes the version from `node_modules/electron/package.json` and native-module tooling reads it too. **Spike first** (task P-14); keep layers 1–3 either way.

### 4.4 Packaging with electron-builder

- `electronDist` with a **cleaned folder**: the release job unpacks the verified zip, deletes `default_app.asar` (macOS `Contents/Resources`, Windows `resources/`) and the Windows `version` file, then passes `-c.electronDist=<folder>` **only when the lock says `own`**. `electron-builder.yml` stays valid for stock (INFERRED design; leftover behaviour MEASURED in `ElectronFramework.js` `cleanupAfterUnpack`).
- Belt and braces: `fuses.js` keeps its strict allowlist; on macOS `default_app.asar` stays fatal, and the Windows warning becomes an error. So a missed clean-up cannot ship.
- `electronVersion` set explicitly from the lock, and `package.json` `electron` pinned **exactly** (no caret) to the lock's upstream version; a unit test fails when they differ. A lone Dependabot bump then goes red by design and stays the alarm clock.
- Native modules: `node-pty` 1.1.0 is N-API (MEASURED `binding.gyp`), and `electron-builder install-app-deps` / `npm rebuild node-pty` read the Electron version from the package. Node inside 46 is 26.15.0. The node-pty ABI 154 move ships inside the engine release (PLAN A1, D-02) – not duplicated here. (changed 2026-12-20: D-02)
- Fuse comment and defaults re-checked on the shipping line (wire equal on 46.0.0-beta.5; MEASURED).

### 4.5 Signing and notarization

- macOS: unchanged – `resetAdHocDarwinSignature`, Developer ID, hardened runtime, `notarize: true`, DMG notarytool + staple, `codesign --verify --deep --strict`, `stapler validate`. No new entitlement found in the port (INFERRED). First proof is a `release.yml` dry run.
- Windows: unchanged – rename, resource edit, ASAR hash, Azure signing, `verifySignedWindowsBundle`. Whether to also sign the Chromium DLLs (`signExts: [".dll"]`) is decided at the first dry run (secondary call in `decisions.md`); default: sign `.exe` only, record the SmartScreen result.
- Debug symbols: kept private (secondary call), not in any public release.

### 4.6 Hash pinning and signature checks

- A local `scripts/update-engine-pins.mjs` (run by the owner or an agent session) downloads the three zips and checksum files, verifies each `.minisig`, then writes hashes, sizes, unpacked-tree hashes and source tags into the lock.
- Signing keys: kept as today (owner decision D-08). The script pins a minisign ≥ 2.0.1 binary by hash and always passes `-x <file>.minisig` (release names do not follow minisign 2's `.minisig2` default – SOURCED minisign 2.0.0 notes, legal/distribution challenge item 3). (changed 2026-12-20: no Ed25519 re-key – D-08, D-22)
- CI does **not** verify minisign; it checks SHA-256 against the lock only. That removes the Ubuntu apt minisign 0.11 problem from CI entirely (MEASURED: no Ubuntu release ships 2.x – packages.ubuntu.com).
- The build repo's `RELEASE-ASSETS.sha256` is removed or kept current by the publish script, so only one anchor exists.

### 4.7 Release workflow changes

| Workflow / step | Change |
|---|---|
| `release.yml` `prepare` | New check when `engine=own`: tag exists in the build repo; it is not a pre-release; version is not a beta (dry run may override); every asset size/hash equals the lock; each `sourceTags` commit exists on GitHub; the build repo has a licence file. Fails with a named reason (changed 2026-12-20: Chromium-archive check removed – D-12) |
| Shared setup action | `npx --no-install install-electron` → `node scripts/install-engine.mjs` |
| `build_mac.yml`, `build_win.yml` | Before `electron-builder`: verify, unpack, clean, tree-hash check; pass `-c.electronDist` and `-c.electronVersion` |
| `e2e-linux.yml` (required on `develop`), `e2e.yml`, `checks.yml`, `advisory-checks.yml` | Get the engine through the setup action; Linux e2e installs the own Linux x64 zip |
| Fallback lane | One nightly CI job that runs the browser e2e on `engine=stock` (C3, PLAN § 5, T4) – job owned by the test section; this section supplies the lock switch (changed 2026-12-20: no drill – PLAN § 5) |
| `finalize` | Release notes gain an "Engine and source" block (4.8). `SHA256SUMS` + minisign of Erfana assets unchanged |
| Asset set | Unchanged: 2 binaries + `SHA256SUMS` + `.minisig` |

### 4.8 Licence notices and source duty

Inside every Erfana package:
- `LICENSE.electron.txt` and a **real** `LICENSES.chromium.html` from our release build (494 entries on 46 beta.5, MEASURED). A packaging check fails if the file is under 1 MB or contains "This is sample credits page" (the trap: non-official builds copy `sample_credits.html` under the same name – SOURCED Electron `BUILD.gn` v46.0.0-beta.5 lines 46-48, 2132-2135).
- `THIRD-PARTY-LICENSES.md`: the Electron entry becomes "Electron 46.x.y, modified by Qodeca; corresponding source at `qodeca/erfana-engine` tag …". Plus the `ffmpeg-static` source pointer.
- `TRADEMARKS.md`: add Electron® and Chromium lines (none today – MEASURED grep).

Per engine release, in the build repo:
- Git tags of **each** platform's exact patched Electron tree (three today: darwin `f274706d`, linux `6b423194`, windows `ba268fe5`, all HTTP 422 – MEASURED). Better: one tree for all three, built from a clean checkout with fixed author and committer dates (build-pipeline section) – then one tag.
- Series commit, build scripts, gn args, `BUILD-INFO-*.json` (script-written, no hand edits).
- (Removed: hosted Chromium source archive – changed 2026-12-20: D-12, PLAN E5/E6.)
- Retention: source stays online as long as any binary built from it is downloadable (GPL-3 § 6(d), SOURCED licence text). No written-offer route is relied on.

Next to every Erfana download (release notes, later the website): one "Engine and source" block – engine tag, source tags, Chromium version, link; and the `ffmpeg-static` source link (a gap that exists today – MEASURED v0.24.1 release body).

### 4.9 Naming

Decided per PLAN E5/E6 (owner Q10 option a, D-23/D-37). (changed 2026-12-20: decided, no lawyer)
- The build repo is renamed to `qodeca/erfana-engine`. GitHub redirects old names (from memory – verify after rename; INFERRED). The lock's `buildRepo` uses the new name.
- Release title: "Erfana engine 46.x.y build N – a modified build of Electron® 46.x.y". README and every release body: "Electron is a registered trademark of the OpenJS Foundation. This build is not affiliated with or endorsed by it." The policy's firmest basis: a mark "must not be used as part of your product name" and not "more prominently than your own" (SOURCED https://trademark-policy.openjsf.org, legal challenge claim 2).
- Asset file names keep `electron-v<ver>-<platform>-<arch>.zip`: electron-builder's `electronDist` expects this pattern (factual technical use).
- Standalone zips: `BRANDING.json` makes the bare binary call itself "Electron" with the Electron icon (SOURCED). Inside the packaged Erfana app, electron-builder replaces name, bundle id and icon (INFERRED – measured in task P-10). Changing `BRANDING.json` in the series may break electron-builder's expectations of `Electron.app`; do not change it. Instead: the disclaimer travels with the zips, and the zips are described as "build inputs for Erfana". (changed 2026-12-20: D-12)
- Relabel the sample-credits releases now (`pr54314-ci-builds-2026-12-17` "Latest", `pr54314-erfana-fixes-1-5-macos-arm64`) after a private copy (D-17): they are public binaries without Chromium's notices (MEASURED). "Latest" must point at a real engine release or nothing.

### 4.10 Codecs

- Default (decision 14): keep stock codec settings – `release.gn` unchanged; `libffmpeg` stays a separate shared library, which keeps FFmpeg replaceable as LGPL requires (MEASURED zip listing).
- What the build carries: FFmpeg H.264/AAC decode, OpenH264 **encoder** compiled from source (Cisco's patent cover applies only to Cisco's own downloaded binary – SOURCED https://www.openh264.org/BINARY_LICENSE.txt), platform HEVC (Windows, macOS **and Linux** at 160), HLS demuxer (SOURCED `media_options.gni` at 160.0.8195.20).
- (Removed: pool-licence review and the codec-free `libffmpeg` fallback – changed 2026-12-20: D-12, no lawyer; stock codec settings kept.)

### 4.11 Other legal duties

- (Removed: EU Cyber Resilience Act and export review – changed 2026-12-20: D-12, no lawyer or legal gates.)
- **Licence for Qodeca's own patches and scripts**: per PLAN E5 – MIT on the Electron side and BSD-3-Clause on the Chromium side, Qodeca copyright, matching the upstream licences. The CLA is a non-exclusive licence, not an assignment (MEASURED `CLA.md:15`), so wording in docs must say "licensed", not "owned". (changed 2026-12-20: decided per E5)

## 5. Tasks

(changed 2026-12-20: the estimate column, the task count and the effort total are removed – D-04. Removed tasks keep their IDs so cross-references stay valid.)

"Before first release" means before the first published Erfana release that carries the own engine.

| # | Task | Depends on |
|---|---|---|
| P-1 | Relabel the sample-credits releases after a private copy; set "Latest" correctly; remove or refresh `RELEASE-ASSETS.sha256` (GitHub write – owner approval) – PLAN E5 (changed 2026-12-20: D-17) | – |
| P-2 | Add the licence file(s) to the build repo (MIT Electron side, BSD-3 Chromium side, Qodeca copyright; README licence and disclaimer lines) – PLAN E5 (changed 2026-12-20: D-12) | – |
| P-3 | Rename the build repo to `qodeca/erfana-engine`; change release-title and BUILD-INFO text templates in the build kit; disclaimer in release-body template – PLAN E5/E6 (changed 2026-12-20: rename decided) | – |
| P-4 | Build-kit publish hardening that this section needs: refuse `--clobber` on a promoted release; refuse publish unless the tree equals the series (no hand edits); push one source tag per patched tree; script-written BUILD-INFO (both `common.sh` and `build-windows.ps1`) | Build-pipeline section (clean rebuild, fixed committer dates) |
| P-5 | Removed: Chromium source archive (changed 2026-12-20: D-12) | – |
| P-6 | Signing keys: kept as today (owner decision D-08); pin minisign ≥ 2.0.1 with `-x` in the pin-update script (changed 2026-12-20: D-08) | – |
| P-7 | `electron-engine.lock.json` schema, validator unit test, and `scripts/update-engine-pins.mjs` (minisign verify, hashes, unpacked-tree hashes, source-tag check) | P-6 |
| P-8 | `scripts/install-engine.mjs` (stock/own, by tag, hash check, unpack into `node_modules/electron/dist`, marker, release mode refuses pre-release/beta); wire into `postinstall` and the setup action | P-7 |
| P-9 | Engine-identity check: unit test + e2e global setup compare marker with lock; package-time unpacked-tree hash check | P-8 |
| P-10 | electron-builder integration: exact `electron` pin + equality test, `-c.electronDist` / `-c.electronVersion` from the lock, clean-up of `default_app.asar` and `version`, Windows allowlist warning → error, update the "Electron 44 defaults" fuse comment; verify bundle name/id/icon replaced in the packaged app | P-8 |
| P-11 | Workflow changes: `prepare` checks, `build_mac`/`build_win` steps, `e2e-linux`/`e2e`/`checks`/`advisory-checks` via setup action, release-notes "Engine and source" block in `finalize` | P-7, P-8, P-10 |
| P-12 | Notice checks: packaged `LICENSES.chromium.html` size and no-sample-text check (in `fuses.js` afterPack or a new script), `THIRD-PARTY-LICENSES.md` modified-Electron entry and `ffmpeg-static` source pointer, `TRADEMARKS.md` lines | P-3 (repo name) |
| P-13 | First `release.yml` dry run on a branch with the own engine (stable 46 tag): signed + notarized `.dmg`, signed `.exe`, all checks; decide `signExts` for DLLs; record the result | P-10, P-11, P-12; build-pipeline section delivers a stable-tag build |
| P-14 | Spike: visible version suffix (`override_electron_version = 46.x.y-erfana.N`) – effect on electron-builder, `install-app-deps`, node-pty rebuild, `process.versions` consumers; adopt or drop | Build-pipeline section (one extra compile) |
| P-15 | Removed: codec-free fallback (changed 2026-12-20: D-12) | – |
| P-16 | Removed: lawyer brief (changed 2026-12-20: D-12) | – |
| P-17 | Removed: apply the lawyer's answers (changed 2026-12-20: D-12) | – |
| P-18 | Removed: CRA vulnerability-handling note (changed 2026-12-20: D-12) | – |
| P-19 | Documentation: `docs/build/release.md`, `docs/build/electron-builder.md`, `docs/build/fuses.md`, `docs/build/dependencies.md`, ADR 0014 amendment for decisions 13, 14, 17 (per-platform SHASUMS, lock as anchor, naming) | P-7..P-13 |
| P-20 | Fallback lane support: a dry run with `engine: "stock"` on the same or newer line, proving the code switch restores today's path (changed 2026-12-20: no drill – PLAN § 5) | P-8, P-11 |
| P-21 | Retention rule: script check that every Erfana release's lock still resolves (zips, source tags) – monthly scheduled read-only job | P-7, P-11 |
| P-22 | Removed: archive storage check (changed 2026-12-20: D-12) | – |
| P-23 | At each line hop: check supported macOS/Windows versions and Node version against Erfana's stated support; record in release notes and README | Each hop |

(changed 2026-12-20: the suggested order is removed – tasks follow their dependencies and PLAN streams E and P.)

## 6. Dependencies

| On | What this section needs | Status |
|---|---|---|
| Owner Q1 (first shipping line) | The lock pins the line; all tasks are line-agnostic | Answered: erfana-engine 46 (D-01) (changed 2026-12-20) |
| Owner Q2 (stock 46 now) | node-pty ABI 154, `safeStorage` fixes | Answered: no separate stock release; the fixes ship inside the engine release (D-02) (changed 2026-12-20) |
| Owner Q9 (keys) | P-6, P-7 | Answered: keep as today (D-08) (changed 2026-12-20) |
| Owner Q10 (legal clean-up now) | P-1, P-2, P-3 | Answered: now, no lawyer (D-12, D-23/D-37) (changed 2026-12-20) |
| Build-pipeline section | A stable-tag build from a clean checkout, one patched tree, fixed commit dates, publish hardening hooks | Planned elsewhere |
| Fallback (PLAN § 5) | The nightly stock lane uses the lock switch from P-8 | Planned elsewhere (changed 2026-12-20: no drill) |
| Security-clock section (decision 6) | Weekly release train uses P-11's checks | Planned elsewhere |
| Dependabot npm block at its 10-PR limit | The exact-pin equality test only works as an alarm if Dependabot can open the Electron PR (MEASURED: never has) | Fix in the security-clock section |

## 7. Lawyer checklist

(changed 2026-12-20: removed – the owner decided there is no lawyer and no legal gate (D-12). The ten former questions – source-archive duty, patched-tree tags, codec pool licences, naming, patch licence, odd credits entries, export, CRA, `ffmpeg-static` redistribution, MPL source duty – are settled by the owner decisions in PLAN E5–E8 or dropped.)

## 8. Risks and mitigations

| Risk | Effect | Mitigation |
|---|---|---|
| Some process runs stock Electron silently (missing env var, cache, `npm ci` without the script) | Tests prove the wrong engine; release ships stock | Install into `node_modules/electron/dist` (no env var), marker checks at install, test start and package time (P-8, P-9) |
| `default_app.asar` or `version` reaches the package | Failed `.dmg` (macOS) or stray file shipped (Windows) | Clean-up step plus strict allowlist on both OSes (P-10) |
| Framework symlinks lost on unpack | Broken or unsignable macOS app | `ditto` unpack; `codesign --verify --deep --strict` already in `build_mac.yml` catches it |
| Lone Dependabot `electron` bump merges | Version mismatch between npm package and engine | Exact pin + equality unit test (P-10) |
| A pre-release, beta or sample-credits release is picked up | Unlicensed or unfinished engine shipped | Download by tag and hash only; `prepare` refuses pre-release/beta; P-1 fixes "Latest" |
| Build machine or gh login compromised | Malicious binary with a valid signature | Hashes reviewed in an Erfana PR are the anchor; CI never trusts the build repo alone (P-7). Signing keys: kept as today (owner decision D-08) (changed 2026-12-20: D-08) |
| Old engine release becomes unavailable (deleted, clobbered) | Erfana rebuilds fail; source duty broken | No `--clobber` on promoted releases (P-4); monthly retention job (P-21) |
| Notarization rejects the own build | macOS release blocked | Dry run early (P-13); SDK 26.5 matches stock (MEASURED), so risk is low (INFERRED) |
| Version-suffix spike breaks tooling | Only hidden identity available | Keep the three-layer hash check regardless (4.3) |
| Repo rename breaks old links or scripts | Downloads fail | GitHub redirects (verify); lock stores the new name; update build kit in the same step (P-3) |
| SmartScreen flags unsigned Chromium DLLs | Windows install warnings | Measure at P-13; turn on `signExts: [".dll"]` if needed |

(changed 2026-12-20: the two lawyer-answer risks are removed – D-12.)

## 9. Acceptance criteria (measurable)

1. With `engine: "own"`, a fresh `npm ci` on macOS arm64, Windows x64 and Linux x64 leaves `node_modules/electron/dist/erfana-engine.json` whose hash equals the lock; with a tampered zip, `install-engine.mjs` exits non-zero naming the platform.
2. An e2e run with the stock binary in `dist` fails in global setup before any test runs (shown by a deliberate negative run).
3. `release.yml` dry run with the own engine: `.dmg` passes `codesign --verify --deep --strict`, `spctl --assess`, `stapler validate`; `.exe` passes `signtool verify /pa /all /tw`; `fuses.js` and `resign.js` checks green; ASAR integrity matches on both.
4. The packaged app contains no `default_app.asar` (macOS and Windows) and no stray `version` file next to `Erfana.exe`.
5. The packaged app's `LICENSES.chromium.html` is > 1 MB and does not contain "sample credits"; `THIRD-PARTY-LICENSES.md` names the modified engine and its source tag.
6. `prepare` rejects, each with a named reason: a pre-release tag, a beta version (non-dry run), a hash mismatch, a missing source tag, a build repo without a licence. (changed 2026-12-20: Chromium-archive check removed – D-12)
7. For the engine release behind any published Erfana release: every patched-tree commit returns HTTP 200 on GitHub, and the build repo has a licence file. (changed 2026-12-20: Chromium-archive check removed – D-12)
8. No public release in the build repo is titled with "Electron" leading or hyphen-joined to "Erfana"; no public release ships a `LICENSES.chromium.html` under 1 MB; "Latest" is an engine release with full notices or unset.
9. Every Erfana release note from the first engine release on has an "Engine and source" block and an `ffmpeg-static` source link.
10. A dry run with `engine: "stock"` (same or newer line) succeeds with today's checks unchanged.
11. Removed: lawyer answers in an ADR amendment (changed 2026-12-20: D-12).
12. The monthly retention job passes for every published Erfana release.

## 10. Open items

1. Closed – legal clean-up now, no lawyer (D-12). (changed 2026-12-20)
2. Closed – keys as today; minisign ≥ 2 with `-x` (D-08). (changed 2026-12-20)
3. Closed – first shipping line erfana-engine 46 (D-01). (changed 2026-12-20)
4. Closed – build repo name `qodeca/erfana-engine`. (changed 2026-12-20)
5. – 11. Removed – former lawyer questions (changed 2026-12-20: D-12).
12. Windows DLL signing (`signExts`) – decided at the first dry run (P-13).
13. Version-suffix spike outcome (P-14) – adopt a visible `-erfana.N` version or keep hash-only identity.
14. Closed – the standalone runtime zips stay public (they serve CI and the source line) (changed 2026-12-20: D-12).
15. Closed – auto-update stays a non-goal and there is no in-app update notice (Q-2). (changed 2026-12-20)
16. How `THIRD-PARTY-LICENSES.md` is generated – not found in the files I checked; P-12 must find or create the generator so the engine entry survives regeneration.
