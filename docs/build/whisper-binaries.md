# Whisper binaries — build & release runbook

Erfana self-hosts its own builds of [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp) because upstream does not publish a macOS CLI asset at any recent version (v1.7.0–v1.8.4 inclusive). This doc is the operational runbook for the `.github/workflows/whisper-binaries.yml` CI workflow.

See `docs/windows/phase4-binary-spec.md` for the currently pinned upstream SHA and per-platform SHA-256s.

**Current pin:** `whisper-build-v1.8.4-erfana2` (`RELEASE_TAG` in `src/main/services/whisper-assets.ts`), first shipped in Erfana v0.22.0. It is the static macOS rebuild described in [macOS build is static](#macos-build-is-static); `erfana1` could not start on users' Macs and is no longer accepted.

**The whisper tag also confuses changelog tooling.** A `whisper-build-*` tag is a git tag like any other, so `git cliff --unreleased` treats the newest one as the last release and drafts only the commits after it. Draft app release notes with an explicit range instead – see [release.md § Lessons from v0.22.0](./release.md#lessons-from-v0220).

## Release stream

Two **separate** release streams in the same GitHub repo:

- **`v{semver}`** — Erfana application releases. These are the GitHub "Latest" release (there is no in-app auto-updater: `electron-builder.yml` sets `publish: null`, so nothing consumes a "latest" feed).
- **`whisper-build-{upstream_label}-erfana{rev}`** — whisper binary releases. **Always marked pre-release** so they never become the GitHub "Latest" release.

The Erfana client (`src/main/services/whisper-assets.ts`) pins a specific `whisper-build-*` tag + per-platform SHA-256. App releases and whisper-builds evolve independently.

## Retention policy

**Never delete** a `whisper-build-*` release if any shipped Erfana app version pins it. GitHub's release UI makes deletion one-click. Each release body carries a "Do not delete" retention note, but it does not list which Erfana versions pin the release – `RELEASE_TAG` in `whisper-assets.ts` is the record of the current pin.

Support window: keep releases reachable for **3 months** past the last shipped Erfana app version that pinned them.

## One-time setup

Required before the first `workflow_dispatch` run.

### 1. Apple code-signing + notarization

Requires an active [Apple Developer Program](https://developer.apple.com/programs/) subscription ($99/yr).

1. Enroll / confirm active.
2. In "Certificates, Identifiers & Profiles" → create a **Developer ID Application** certificate. Download the .cer, add to Keychain Access, then export the combined cert + private key as a `.p12` file (with a strong password).
3. Generate an App-Specific password at https://appleid.apple.com → Sign-In & Security → App-Specific Passwords → label it "Erfana notarytool CI".
4. Add the secrets to the `production-signing` **environment**, not at repository level (Settings → Environments → `production-signing` → Environment secrets → Add secret). Every job that reads them – the `release.yml` build legs and `finalize`, and the `whisper-binaries.yml` jobs – names that environment, so a workflow pushed to any other branch cannot read them (operating model M0, finding G1):
   - `MAC_CERT_P12_BASE64` — base64 of the .p12 file: `base64 -w0 DeveloperID.p12` (macOS: `base64 -i DeveloperID.p12 | tr -d '\n'`)
   - `MAC_CERT_PASSWORD` — the .p12 export password
   - `APPLE_ID` — your Apple ID email
   - `APPLE_APP_SPECIFIC_PASSWORD` — the app-specific password from step 3
   - `APPLE_TEAM_ID` — 10-char alphanumeric Team ID from the developer account page

### 2. Windows code-signing

**Phase 4 ships unsigned** — no OV/EV cert yet. Phase 5 procures one. Until then, the Windows whisper.exe relies on SHA-256 pinning + `Zone.Identifier` MOTW-strip on the Erfana client side. The CI workflow does NOT have a signtool step (add when Phase 5 cert is ready).

When Phase 5 cert arrives, add these as `production-signing` environment secrets:
- `WINDOWS_CERT_PFX` — base64 of the PFX file
- `WINDOWS_CERT_PASSWORD` — PFX password

Then **add** a signtool step to `build-windows`. There is no signtool step and no
commented-out placeholder in `whisper-binaries.yml` today — it has to be written from
scratch. The canary workflow already probes that `signtool.exe` resolves on the
`windows-latest` image (`windows-signtool-canary`), so the tooling side of the Phase 5
flip is drop-in.

### 3. Minisign manifest-signing keys

The `manifest.json` published alongside each binary release is signed with a minisign (Ed25519) key. The Erfana client embeds two public keys (primary + rotation) and accepts either signature — this enables key rotation without bricking existing installs.

**Generate on your Mac** (recommended):

```bash
brew install minisign

# Primary key — lives in CI
mkdir -p ~/erfana-minisign
cd ~/erfana-minisign
minisign -G -p primary.pub -s primary.key
# Choose a strong passphrase when prompted. Record it in a password manager.

# Rotation key — offline, hardware token or air-gapped USB
# Generate onto a USB drive, immediately move the .key file to offline storage.
minisign -G -p rotation.pub -s rotation.key
```

Then:
- Upload the base64 of `primary.key` as the `production-signing` environment secret `MINISIGN_SECRET_KEY_BASE64` (`base64 -i primary.key | tr -d '\n'`); the workflow decodes it with `base64 -d`, as `release.yml` does.
- Upload the passphrase as `MINISIGN_KEY_PASSWORD`.
- These are the same two secrets `release.yml` signs `SHA256SUMS` with: the whisper manifest primary key is the release key (key ID `4AEBCE8499845646`, also in [`docs/release-pubkey.txt`](../release-pubkey.txt)), so rotating it affects both workflows.
- Commit **both** public keys (`primary.pub` + `rotation.pub`) to the Erfana repo at `src/main/services/whisper-pubkeys.ts` (embedded as constants; consumed by `verifyManifest.ts`).
- Move `rotation.key` to offline storage (USB + paper backup in a secure location). Never put it in CI.

### 4. GitHub Environment: `production-signing`

The `whisper-binaries.yml` workflow references it via `environment: production-signing` on the `build-macos`, `build-windows` and `publish-release` jobs. The signing / notarization / manifest secrets live in this environment, and every job that reads them – here and in `release.yml` (the `build_mac.yml` and `build_win.yml` legs and `finalize`) – names it. The environment therefore does two jobs: it scopes the secrets, so a workflow on another branch cannot read them, and it carries the approval gate below.

**Required-reviewer gate**: **live**. The environment carries a required-reviewer protection rule, set in repo settings rather than in the workflow; the verify call below names the reviewers. Every whisper build therefore waits for an explicit approval in the Actions UI before any job that reads a signing secret starts.

Verify anytime:

```bash
gh api repos/qodeca/erfana/environments/production-signing --jq '.protection_rules'
```

Read `can_admins_bypass` from the same call to see whether a repo admin can skip the wait. The gate is an anti-mistake control, not a defence against a compromised admin account. The underlying trust boundary is unchanged: only repo admins can edit `.github/workflows/`, the same trust model as every other repo secret (e.g. `MINISIGN_KEY_PASSWORD`).

### 5. Tag protection on whisper-build-* tags

Tag protection is a repository ruleset in GitHub settings, not in this repo, so read its live state instead of a copy here: `gh api repos/qodeca/erfana/rulesets` lists the rulesets. The one that targets `refs/tags/whisper-build-*` is meant to block deletion and force-push (`deletion`, `non_fast_forward`).

## Triggering a build

`Actions` tab → **Whisper Binaries** workflow (file `.github/workflows/whisper-binaries.yml`) → `Run workflow`. Inputs:

- `upstream_sha` — full 40-char SHA from https://github.com/ggml-org/whisper.cpp. Always pin by SHA, not tag (tags are mutable).
- `upstream_label` — `v1.8.4` or similar. Appears in release title.
- `erfana_revision` — integer, monotonic. Increment on rebuild (e.g. cert rotated; compiler pinned differently).
- `skip_notarization` — debug only; the publish job refuses to create the release if this is true.

The workflow reads the same secret names as `release.yml` (`MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `MINISIGN_SECRET_KEY_BASE64`, `MINISIGN_KEY_PASSWORD`). Before v0.22.0 it asked for names that did not exist in `production-signing`, so a dispatch could not sign; if a run fails at a signing step with an empty secret, compare the names in the workflow with the environment secrets (`gh secret list -R qodeca/erfana --env production-signing`) first.

Three of the workflow's four jobs — `build-macos`, `build-windows` and `publish-release` — declare `environment: production-signing`; only `validate-inputs` runs ungated. The approval prompt therefore appears within seconds of dispatch, as soon as input validation passes, and the run sits idle at the two build jobs until a reviewer approves. It does **not** build for ~25 minutes and then stop at publish. Approval is what lets the jobs that read the signing / notarization / manifest secrets start.

Typical end-to-end time once approved: ~25–30 minutes (macOS build ~15 min + Windows build ~8 min + notary queue ~5–10 min).

## macOS build is static

The macOS tarball ships `whisper-cli` with no libraries beside it, so `build-macos` configures with `-DBUILD_SHARED_LIBS=OFF`: `libwhisper` and every `libggml*` library are linked into the binary. It also sets `-DGGML_OPENMP=OFF`, as upstream's own Apple build (`build-xcframework.sh`) does, so the binary cannot pick up a `libomp` dependency, even if a runner image makes OpenMP findable. Do not add `-DGGML_STATIC=ON` – on Apple it passes `-static` to the linker, which macOS does not support for executables. Two steps keep the binary self-contained:

- **"Verify whisper-cli links system libraries only"** runs after staging, before signing. It fails if `otool -arch all -L staging/whisper-cli` lists anything outside `/usr/lib/` and `/System/Library/` (an `@rpath/`, `@loader_path/` or `@executable_path/` entry, or any other path), or if `otool -l` shows an `LC_RPATH` into the runner workspace.
- **"Smoke test (transcribe JFK sample)"** runs a copy of `staging/` from `$RUNNER_TEMP/whisper-smoke`, with `build/` moved aside, so a library missing from the tarball fails the run.

Why: `whisper-build-v1.8.4-erfana1` was a shared build. Its `whisper-cli` loads `@rpath/libwhisper.1.dylib` and five `libggml*` dylibs that are not in the tarball, so on a user's Mac it stops at launch and Erfana reports `WHISPER_PROCESS_FAILED`. The CI smoke test still passed, because it ran on the runner, where the binary's absolute `LC_RPATH` entries pointed into `build/`.

## The oldest macOS the binary is built for

`build-macos` passes `MACOS_MIN_VERSION` (14.0) to CMake as `CMAKE_OSX_DEPLOYMENT_TARGET`. Do not remove it: without it the binary is built for the runner's own macOS. The shipped `whisper-build-v1.8.4-erfana2` got its 14.0 that way, from the `macos-14` runner, and the move to `macos-15` would have raised it to 15 without any warning.

The step **"Verify the oldest macOS whisper-cli starts on"** runs before signing. It reads `minos` (the macOS version a binary is built for) from both slices with `vtool` and fails if one differs. To read it from any build, run `vtool -show-build whisper-cli`.

The app itself accepts macOS 13, so there is a gap for users of that version: [known issues](../known-issues.md#local-whisper-the-macos-program-is-built-for-macos-14).

## Windows build picks its own Visual Studio

`build-windows` runs `cmake -A x64` with **no `-G` generator**, so CMake picks the newest Visual Studio installed on `windows-latest`. A generator pinned to Visual Studio 2022 with `-G` broke when the runner image moved to a newer Visual Studio. `-A x64` works only with a Visual Studio generator, so a non-VS fallback fails loudly, and the multi-config output stays in `build\bin\Release`. Do not add `-G` back.

## Diff-review checklist (every upstream bump)

**Before** triggering a workflow for a new upstream SHA, review the diff:

```bash
git clone --bare https://github.com/ggml-org/whisper.cpp.git
cd whisper.cpp.git
git log --oneline OLD_SHA..NEW_SHA
```

Flag for manual review:

- [ ] Any new network syscalls (`fetch`, `curl`, `wget`, socket opens)
- [ ] Any new `fs` / filesystem access outside of model loading / log writing
- [ ] Any new dependency added in `CMakeLists.txt`, `ggml/CMakeLists.txt`, or vendored code
- [ ] Any changes to signing / update mechanics (unlikely in whisper.cpp, but still)
- [ ] **Was the CLI binary renamed upstream?** Both build jobs probe for the executable in preference order — `whisper-whisper` → `whisper-cli` → `main` (`build-macos` step "Verify universal binary contains both slices"; `build-windows` step "Stage artifact dir") — precisely because upstream has already renamed it once. `main` is a deprecation shim that prints a warning and exits. A name outside that list fails the build outright; a reshuffle of which name is the real CLI can stage the shim instead, which only the JFK smoke test catches. Update the probe list in **both** jobs on any rename.
- [ ] **Did the sidecar DLL set change?** The Windows staging step copies `build\bin\Release\*.dll` blindly, while `src/main/services/whisper-assets.ts` pins exactly four by name, size and SHA-256 (`whisper.dll`, `ggml.dll`, `ggml-base.dll`, `ggml-cpu.dll`). A DLL added, dropped or renamed upstream silently changes the shipped zip without changing the pin: a dropped or renamed one hard-fails install on end-user machines, an added one ships unverified. Re-derive the pins, and consider a `SCHEMA_VERSION` bump (see "Bumping the app-side pin", step 6).
- [ ] Release notes from upstream — note any CVEs or security fixes

If any item surfaces something suspicious, escalate or pin to an earlier SHA.

This checklist and ["Security pre-check before the PR merge"](#security-pre-check-before-the-pr-merge) read the same upstream commit range at two different moments: run this one **before** dispatching the workflow, and the pre-check as the reviewer's gate **before** merging the app-side pin bump. They overlap deliberately — if you change one, change the other.

## Cert-revocation runbook

### Apple Developer ID cert revoked

1. Revoke in [Apple developer portal](https://developer.apple.com/account/resources/certificates/list).
2. Generate new Developer ID Application cert, export as .p12.
3. Update the `MAC_CERT_P12_BASE64` + `MAC_CERT_PASSWORD` secrets in the `production-signing` environment.
4. Trigger `whisper-binaries` workflow with `erfana_revision` bumped by 1 (e.g. `erfana2`).
5. Update `src/main/services/whisper-assets.ts` in a hot-fix Erfana release pointing at the new `whisper-build-*` tag.
6. **Time budget**: ~6 hours end-to-end (cert provisioning is slow).

### Minisign primary key compromised

1. Generate new primary keypair on Marcin's Mac.
2. Update the `MINISIGN_SECRET_KEY_BASE64` + `MINISIGN_KEY_PASSWORD` repository secrets (shared with `release.yml` – update `docs/release-pubkey.txt` too).
3. Commit new `primary.pub` to `src/main/services/whisper-pubkeys.ts` (rotation pubkey remains unchanged). Existing installs still trust the rotation key, so there's no trust gap.
4. Trigger `whisper-binaries` workflow with `erfana_revision` bumped. Manifest will be signed by the new primary.
5. Ship hot-fix Erfana release with the updated pubkey file.
6. **Time budget**: ~3 hours.

### Minisign rotation key compromised (extremely rare — it's offline)

1. Generate a new rotation keypair offline.
2. Ship Erfana hot-fix with new rotation pubkey embedded. The primary continues to sign.
3. No `whisper-binaries` rebuild required.
4. **Time budget**: ~2 hours.

### Both minisign keys compromised simultaneously

1. Generate a completely fresh keypair.
2. Emergency Erfana release with new pubkey.
3. Users on the old Erfana version **cannot verify** any newly-signed manifest until they update. Accept this gap.
4. **Time budget**: 3–6 hours for release; days-to-weeks for full user-update penetration.

### GitHub Actions outage

No rebuild possible during the outage. Existing `whisper-build-*` releases remain reachable via their published asset URLs. Document the acceptable-outage window in the release-freeze policy; typically not actionable (wait it out).

## Scheduled canary (wired — runs monthly)

`.github/workflows/whisper-binaries-canary.yml` starts automatically on the 1st of every month at 09:00 UTC, then waits for an approval – see below (`cron: '0 9 1 * *'`). Three jobs:

- **`macos-notarization-canary`** — calls `xcrun notarytool history` with the same Apple ID / app-specific password / team ID the main workflow uses for `notarytool submit`. Non-zero exit = credentials can no longer authenticate. Catches the silent-rotation failure where an Apple app-specific password expires after ~6 months of inactivity.
- **`windows-signtool-canary`** — currently a **resolvability** probe only: it looks for `signtool.exe` in the newest Windows 10 SDK `bin` folder, as `build_win.yml` does, because signtool is not on `PATH` on GitHub runners. Phase 4 ships unsigned on Windows, so there's no cert chain to verify yet. Phase 5 grows this into a real `signtool verify` once the Windows cert is procured.
- **`notify-on-failure`** — on any failed or cancelled probe, creates (or comments on) a GitHub issue with the failure date + run URL + link to the cert-revocation runbook. Label: `canary`.

Manual trigger: `gh workflow run whisper-binaries-canary.yml`.

**Each run waits for an approval, the monthly one too.** Both probes use the `production-signing` environment, so the run stays in `waiting` until a reviewer approves it; the commands are in [release.md § Approval gate](./release.md#approval-gate-production-signing). When the approval runs out, the run counts as failed and `notify-on-failure` opens an issue that reads like a broken credential; [#500](https://github.com/qodeca/erfana/issues/500) was opened that way. So look first whether the probe ran any step at all: `gh run view <run-id>`.

The macOS probe needs only `notarytool`, so it runs on `macos-latest` and not on a numbered image. It used `macos-14` before, and ended before its first step once GitHub had retired that image. The job then ends as `cancelled`, not as failed, so `notify-on-failure` runs after both (run 46615092381 opened no issue, because it ran only after a failure).

## Non-reproducibility caveat

CMake embeds a git commit SHA + build timestamp into the compiled artifact. Re-running the workflow with the same `upstream_sha` + `erfana_revision` **does not** produce bit-identical binaries. The SHA-256 pin in `src/main/services/whisper-assets.ts` is "the hash of the build we published" — not "the hash of any deterministic rebuild".

Quarterly integrity task: download and re-verify a random shipped binary against its pinned SHA-256 (e.g. `curl -sL https://github.com/qodeca/erfana/releases/download/whisper-build-v1.8.4-erfana2/whisper-win-x64-v1.8.4-erfana2.zip | shasum -a 256`).

## Cost

`qodeca/erfana` is a **public** repository, and every job in this workflow runs on a GitHub-hosted **standard** runner (`macos-15`, `windows-latest`, `ubuntu-latest`). Those are billed at zero minutes for public repos, so a whisper rebuild costs **no GitHub Actions spend** — at any cadence, not just the typical 4–6 rebuilds per year.

The real budget is wall-clock, not money:

- `macos-15` build + sign + notarize — ~15 min, plus ~5–10 min of notary queue
- `windows-latest` build — ~8 min
- `ubuntu-latest` publish — ~2 min

The only recurring cash cost attached to this workflow is the **Apple Developer Program ($99/yr)**, already paid for the app signing.

Two changes would reinstate per-minute billing, so revisit this section if either happens: making the repo private (macOS minutes carry a 10× multiplier — that is what put the earlier estimate at ~$24 per rebuild and ~$150/yr), or moving any job to a larger or otherwise billed runner.

## Bumping the app-side pin

After CI publishes a new `whisper-build-<label>-erfana<N>` release, the app-side pin (`src/main/services/whisper-assets.ts`) must be updated in lock-step before the next Erfana app release ships. Skipping any step below leaves the trust chain in an inconsistent state and will throw `WHISPER_SOURCE_PIN_DRIFT` on end-user machines.

### Checklist (~15 minutes)

1. **Open the new release's `manifest.json`** in the GitHub Releases UI or via:
   ```bash
   gh release download whisper-build-<label>-erfana<N> --repo qodeca/erfana --pattern 'manifest.json'
   cat manifest.json | jq .
   ```
2. **Extract the per-platform SHAs and sizes** from the manifest. You need:
   - `artifacts.macosUniversal.{filename, sha256, size}`
   - `artifacts.win64.{filename, sha256, size}`
   - Per-file SHAs for main binary + sidecars (computed at build time — download the artifact and `shasum -a 256 <extracted_file>` for each).
3. **Update `src/main/services/whisper-assets.ts`**:
   - `RELEASE_TAG` → new tag string (e.g. `'whisper-build-v1.9.0-erfana1'`)
   - `RELEASE_URL_BASE` → `https://github.com/qodeca/erfana/releases/download/<RELEASE_TAG>`
   - `MIN_REVISION_INDEX` → bump to match `manifest.revisionIndex` (**monotonic — never decrease**)
   - `ARTIFACTS['darwin-universal']` + `ARTIFACTS['win32-x64']` → new filenames, SHAs, sizes, per-file pins
4. **Update `docs/windows/phase4-binary-spec.md`**:
   - Append a new entry to the history table with all SHAs.
   - Keep previous entries for retention / forensic reference.
5. **Update `docs/CHANGELOG.md`** with a new in-flight / next-version section noting the pin bump + the upstream whisper.cpp version.
6. **Bump `SCHEMA_VERSION` only if the on-disk layout changed** — e.g. a new sidecar DLL appeared, an existing one was renamed. Bumping `SCHEMA_VERSION` triggers legacy-cruft migration on end-user machines.
7. **Run the pre-commit verification**:
   ```bash
   npm run lint
   npm run typecheck
   npm run test:main -- src/main/services/WhisperModelManager.test.ts src/main/services/WhisperModelManager.downgrade.test.ts src/main/services/LocalWhisperService.test.ts src/main/utils/
   ```
8. **Local smoke test** – on macOS (required) and, if you can, on Windows:
   - macOS is required because the CI smoke test runs on the build machine, and passed for a binary that could not start on a user's Mac (see [macOS build is static](#macos-build-is-static)).
   - Delete `{userData}/whisper/` to force a fresh install.
   - Launch Erfana → Settings → Transcription → Backend = Local → Download model → transcribe a test audio file.
   - Expected log: `INFO: Whisper binary installed` with the new `manifestRevision` value.
   - Without a usable desktop session, run the same path headless: `ERFANA_WHISPER_REAL_RELEASE=1 npx vitest --run --config vitest.main.config.ts src/main/services/WhisperModelManager.realRelease.integration.test.ts`. It installs the pinned release into a temp `userData` through the shipped `WhisperModelManager` and transcribes the JFK sample with `ggml-tiny` through `LocalWhisperService` (~80 MB download). It does not cover Gatekeeper's first-launch check of a quarantined download.
9. **Commit** with a conventional message: `feat(whisper): pin whisper-build-<label>-erfana<N> (upstream <whisper.cpp version>)`.
10. **PR review** — reviewer should confirm: (a) SHAs match manifest, (b) `MIN_REVISION_INDEX` monotonic, (c) `CHANGELOG.md` mentions the security-relevant upstream changes (see the [diff-review checklist](#diff-review-checklist-every-upstream-bump) above).

### Security pre-check before the PR merge

Read the upstream whisper.cpp commit range between the previous pin and the new one:

```bash
git -C <path-to-cloned-whisper.cpp> log --oneline <old_upstream_sha>..<new_upstream_sha>
```

Flag any commit that:
- adds a new network syscall (`socket`, `connect`, `getaddrinfo` appearances in diff).
- adds new filesystem syscalls that write outside the expected working dir.
- adds new `CMakeLists.txt` dependency entries.
- touches signature / crypto primitives in surprising places.

If any red flag — treat as a security review, don't auto-merge. This is the reviewer-side twin of the [diff-review checklist](#diff-review-checklist-every-upstream-bump) above: same commit range, different moment. Keep the two in sync.

## Minisign manifest-signing keys

### Why minisign (not cosign / Sigstore)

See [ADR 0002](../adrs/0002-minisign-over-cosign-sigstore.md) for the full decision and alternatives. Short version: minisign gives us offline verification (no Rekor dependency), tiny verifier surface (`verifyManifest.ts` is about 260 lines), and no CA chain.

### Dual-pubkey architecture (primary + rotation)

See [ADR 0003](../adrs/0003-dual-pubkey-trust-primary-rotation.md). Primary key lives in the repository secret `MINISIGN_SECRET_KEY_BASE64` (shared with `release.yml`); rotation key lives **offline on a hardware token** and is only used during an incident. Both pubkeys are embedded in `src/main/services/whisper-pubkeys.ts`.

### Known minisign gotchas

Hard-won knowledge from Phase 4 implementation — documented here so future maintainers don't re-derive them:

1. **Key-ID byte order is reversed for display only.** The on-wire key ID in the signature file header is 8 bytes in little-endian order; the `minisign` CLI and `.pub` files show the hex reversed (big-endian). `verifyManifest.ts:95` reverses those bytes in a single statement, purely so the `signingKeyId` we report and log matches what a maintainer sees in the `.pub` file and the release description. The actual key-ID **comparison** runs on the raw, un-reversed bytes via `timingSafeEqual` (`verifyManifest.ts:112`). Future maintainers comparing hex dumps of `.pub` files vs `.minisig` payload: the bytes are reversed.
2. **Signature algorithm variants**: public keys always carry `Ed` (magic bytes `0x45 0x64`); signatures must be `ED` (prehashed via BLAKE2b-512, then Ed25519 over the 64-byte digest – magic bytes `0x45 0x44`, the minisign >= 0.7 default). `parseSignature` (`verifyManifest.ts`) refuses a legacy `Ed` signature and anything else with `unsupported-algorithm`. It also requires the trusted-comment and global-signature lines, and checks the global signature (same key, over signature || trusted comment). The BLAKE2b-512 is computed with the pure-JS `@noble/hashes`, because Electron's BoringSSL has no `blake2b512` (`crypto.createHash` throws "Digest method not supported").
3. **Pure-JS verifier via `@noble/ed25519`.** We chose this over `sodium-native` to keep the verifier a pure-function with no native bindings. Tradeoff: ~100µs per verify vs ~10µs native — negligible for once-per-install use.
4. **Test fixture pattern**: `src/main/utils/verifyManifest.test.ts` uses a real published manifest + signature from `whisper-build-v1.8.4-erfana1` as fixture bytes. It still points there after the `erfana2` bump: the old signature stays valid, and the test pins its trusted-comment timestamp. When the pin advances, either (a) the fixture stays pointing at the old release (still cryptographically valid) or (b) refresh the fixture to the new release. Do NOT generate synthetic manifests with test keypairs — that would miss the `Ed`/`ED` variant-detection path.

## Security baseline

What `src/main/utils/secureDownloader.ts` enforces for every whisper download (binaries, manifest and GGML models):

- **Exact host allowlist, no wildcards.** `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `huggingface.co`, `us.aws.cdn.hf.co` (Hugging Face Xet storage, where model files now redirect to), and the older `cdn-lfs.huggingface.co`, `cdn-lfs-us-1.huggingface.co`, `cdn-lfs-eu-1.huggingface.co`. Redirects are followed by hand and every hop is checked again. `eu.aws.cdn.hf.co` does not resolve (checked 2026-10-23), so it is not listed; add a host only after confirming it, as an exact name.
- **Only `https:`, default port, no credentials in the URL.** Checked on the first URL and on every redirect hop. Error messages carry origin + path only (signed CDN query strings never reach logs or the renderer).
- **Models are hash-pinned.** `MODEL_PINS` in `src/shared/whisper-model-pins.ts` (re-exported by `whisper-assets.ts`) holds the SHA-256 and exact size of each model, taken from the Hugging Face API (`https://huggingface.co/api/models/ggerganov/whisper.cpp/tree/main`, each file's `lfs.oid` and `size`). `ensureModel()` passes the hash to `downloadToFile`; on a mismatch the temp file is deleted and the download fails with `WHISPER_MODEL_DOWNLOAD_FAILED`. The host allowlist is therefore not the integrity check for models.
- **Installed models are checked too.** A model counts as installed only with the exact pinned size (`isModelInstalled`, `listInstalledModels`). `LocalWhisperService` calls `verifyInstalledModelFile(model)` once per transcription job, before the first spawn; every chunk of that job shares the one check. It opens the file once, stats the handle, streams a SHA-256 through the same handle, then re-stats the handle and the path and requires the same dev, ino, size, mtime and ctime. **Nothing is cached across jobs**: a file rewritten in place with its mtime restored is caught by the next job, because each job hashes again (a multi-GB model costs a few seconds). The state it verified (dev, ino, size, mtime, ctime) is returned, and before each chunk's spawn `assertVerifiedModelUnchanged()` re-stats the path and requires the same state; a mismatch stops the job (`WHISPER_MODEL_CHANGED_DURING_CHECK`). The window between the check and the spawn is narrowed, not closed. The file is deleted only when its size or hash is wrong AND the path still names the exact file that was hashed (same dev and ino); `WHISPER_MODEL_INTEGRITY_FAILED` ("download it again from Settings") is raised. If the file merely *changed* while it was being checked, or between chunks, the job fails with `WHISPER_MODEL_CHANGED_DURING_CHECK` and nothing is deleted (the next job checks again). A cancel during hashing raises `TRANSCRIPTION_CANCELLED` and leaves the file. Nothing is re-downloaded without the user asking.
- **Windows limit.** A same-user process can restore ChangeTime and LastWriteTime, so a swap between two chunks of one job is not caught by the per-chunk recheck; the next job re-hashes the file.
- **No leftovers.** Temp files are named `ggml-<model>.bin.download-p<pid>-<uuid>`. An in-flight download is aborted and its temp file removed at app quit (`dispose()`). Any `ggml-*.bin.download-*` file from an earlier run is deleted the next time models are listed or downloaded, except a download of another Erfana instance sharing the same userData (its pid is still alive) and an unmarked file changed in the last 10 minutes. A pid-marked file untouched for over an hour is stale even if its pid is alive.
- **`large` maps to `ggml-large-v3.bin`.** The repository has no plain `ggml-large.bin`; the file is stored locally as `ggml-large.bin`.
- **Byte cap per model** is the pinned size plus 1 MiB, checked against `Content-Length` and the streamed bytes.
- To refresh a pin (a model re-published upstream), re-read the API output above and update `MODEL_PINS` and its test mock together.

## Rejected approaches (don't re-propose without reading this section)

1. **PowerShell `Compress-Archive` for Windows zips**. Produces stream-format zips that `yauzl` rejects on long or non-ASCII paths. Since v0.22.0 the Erfana client unpacks the zip with `yauzl` 3.4.0 directly (`src/main/utils/zipArchive.ts`, which also refuses symbolic-link and other non-regular entries); the workflow's round-trip step still checks the zip with `extract-zip@2.0.1`, a thin wrapper over `yauzl`, so it remains a close proxy rather than the exact client code. Use `7z a -tzip -mx=9 ...` as currently. A cleanup PR removing 7z as "redundant since Windows has native zip" would break every Erfana Windows install silently — the round-trip extract-zip check in the workflow catches it at CI time, but only if the check isn't removed too. **Leave 7z + extract-zip round-trip test in place.**
2. **Live-log grep for leaked secrets from inside the runner job.** Infeasible — the runner doesn't have read access to its own rendered log (logs stream out to GitHub storage). The current impl scans `$GITHUB_STEP_SUMMARY` + `manifest.json` for credential patterns as a belt-and-suspenders check; the primary defense is GitHub's built-in `::add-mask::` redaction.
3. **"Latest" Xcode on the `macos-15` runner.** The runner image ships a specific Xcode version; `latest` is a moving target that can break notarization or cmake detection. The workflow pins 16.2, which `macos-15` has but not as its default (16.4 as of 2026-12-29). The macOS version the binary is built for does not follow the runner – see [The oldest macOS the binary is built for](#the-oldest-macos-the-binary-is-built-for). Bump carefully when the runner image updates — check the `runner-images` repo release notes first.
4. **Pin to ggml-org releases (Option B).** Never worked for macOS — no CLI binary published. See [ADR 0001](../adrs/0001-self-host-whisper-binaries.md) for the full rejection.
5. **Bundle whisper inside the Erfana installer.** Rejected in ADR 0001 — balloons installer size by ~8 MB for users who never turn on local transcription. The current lazy-download UX is better.

## Related

- Pinned SHAs + per-platform filenames: [`docs/windows/phase4-binary-spec.md`](../windows/phase4-binary-spec.md)
- Erfana client-side code: `src/main/services/WhisperModelManager.ts` + `whisper-assets.ts`
- Issue tracker: #165 (issue not present in the public repo)
- Upstream: [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp)
