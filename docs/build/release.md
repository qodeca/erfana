# Release pipeline

This document is the operator reference for the Erfana multi-platform release pipeline introduced in #174.

> **Service name note:** Microsoft has renamed "Azure Trusted Signing" to "Azure Artifact Signing". This doc uses the new name; the Azure CLI verb is still `az trustedsigning` and the electron-builder config key remains `win.azureSignOptions`. It covers topology, secrets, rotation calendar, end-user verification, failure recovery, and incident response.

Design summary: one `v*.*.*` tag push from `main` produces one GitHub draft release containing the signed, notarized macOS and Windows installers and the Linux packages ([linux.md](linux.md)), plus a minisign-signed `SHA256SUMS`. The local [`releasing-erfana`](../../.claude/skills/releasing-erfana/SKILL.md) skill handles pre-tag sanity, tag push, CI polling, cryptographic verification, and human approval. CI owns build, sign, notarize, verify, and draft upload.

> **SLSA Build L2 attestations are not used — by choice, no longer by constraint.** `qodeca/erfana` has been a **public** repository since 2026-06-16, so the Enterprise-Cloud gate GitHub applies to `actions/attest-build-provenance` on *private* repos does not apply here. The re-enable trigger this document originally recorded ("repo is made public") has already fired; the obsolete Team-plan rationale is retired. Attestations stay off pending a deliberate pipeline change — turning them on means adding `attestations: id-token: write` permissions plus an attest step to both build legs and extending the skill's Phase 4 gate to check provenance, and that work has not been scoped. Until then the authenticity anchors remain the minisign signature over the aggregate `SHA256SUMS` plus per-platform OS signing (Developer ID notarization on macOS, Azure Artifact Signing Authenticode on Windows; the Linux packages have only the signed `SHA256SUMS`): an attacker must compromise either the release-signing minisign key OR a platform signing credential to forge, independent of any GitHub-specific trust anchor.

## Topology

```
  operator                 GitHub                      GitHub Actions
  (local skill)            (tag + draft)               (release.yml)
      │
      │  push v*.*.*
      ├──────────────────►─┐
      │                    │
      │                    │   on: push: tags: v[0-9]+.[0-9]+.[0-9]+
      │                    │         (or the same with -beta.[0-9]+)
      │                    │   also: workflow_dispatch, input `dry-run`
      │                    │         (default TRUE — skips draft + uploads)
      │                    │   every job gated on
      │                    │         if: github.repository == 'qodeca/erfana'
      │                    ├──────────────────────────► prepare
      │                    │                            │
      │                    │                            ├── engine check
      │                    │                            ├── assert release-notes file
      │                    │                            ├── assert checks.yml green for SHA
      │                    │                            ├── assert package-lock.json is
      │                    │                            │   byte-equal to that run's
      │                    │                            │   package-lock-digest artifact
      │                    │                            └── gh release create --draft
      │                    │                            │
      │                    │                   ┌────────┴────────┐
      │  Review deployments│                   │ environment:    │
      │◄───────────────────┼───────────────────┤ production-signing
      │  approve           │                   │ (required       │
      ├───────────────────►┼──────────────────►│  reviewer)      │
      │                    │                   └────────┬────────┘
      │                    │                            │
      │                    │                    ┌───────┴───────┐
      │                    │                    │               │
      │                    │                build_mac       build_win
      │                    │                    │               │
      │                    │               │  electron-builder       │
      │                    │               │    --publish never      │
      │                    │               │  verify sigs locally    │
      │                    │               │  gh release upload      │
      │                    │               └────────────┬────────────┘
      │                    │                            │
      │                    │                        finalize
      │                    │                            │
      │                    │              wait for asset list to stabilize
      │                    │              strip leaked latest*.yml
      │                    │              sha256sum -- *  →  SHA256SUMS
      │                    │              minisign sign  →  SHA256SUMS.minisig
      │                    │              upload `sha256sums-digest` artifact
      │                    │
      │                    │              ── any of prepare / build_mac / build_win
      │                    │                 not `success` (incl. cancellation) ──►
      │                    │                        cleanup
      │                    │                            │
      │                    │              delete the draft release, then exit 1
      │                    │              so the whole run goes red
      │                    │
      │  gh run watch      │
      │◄───────────────────┤
      │                    │
      │  gh release view + download
      │◄───────────────────┤
      │
      │  local verify:
      │    minisign -V SHA256SUMS.minisig
      │    sha256sum each asset == SHA256SUMS entry
      │    equality against the `sha256sums-digest` artifact
      │
      │  operator approval
      │    gh release edit v{tag} --draft=false --latest
      │    (beta: --prerelease --latest=false)
```

## Release scope

What goes into a release is tracked by a `release-<version>` issue label (for example `release-0.30.0`), not by a GitHub milestone – the repo has none. List the scope with `gh issue list --repo qodeca/erfana --label 'release-<version>' --state all`. Label conventions: [GitHub issues protocol § Release scope](../claude-code/github-issues-protocol.md#release-scope-no-milestones).

## Beta releases

A beta has the version `X.Y.Z-beta.N` and the tag `vX.Y.Z-beta.N`, for example `v0.30.0-beta.1`. It goes through every step and check of a final release. Three things differ:

- `release.yml` marks the draft as a GitHub pre-release.
- Publish it with `gh release edit v{tag} --draft=false --prerelease --latest=false`, so the last final release stays "Latest".
- The next beta raises only `N`. So does the retry of a burned beta: where this page or the skill says "bump to the next patch", raise `N` instead. The final release drops the suffix, and only the owner decides that.

The final release must also describe what shipped in its betas:

- Draft its notes from the last final tag, without the beta tags: `git cliff --tag vX.Y.Z --ignore-tags "whisper-build.*|.*-beta\..*" <last-final-tag>..HEAD`.
- Merge the changelog sections of its betas into the new `## X.Y.Z` section.

No other suffix (`-rc`, `-alpha`) starts a release. The tag ruleset `v*.*.*` covers beta tags too: they must be signed and cannot be deleted.

## Engine check

Before any signing job starts, `prepare` checks the engine. It downloads the engine build that `electron-engine.lock.json` pins for macOS, Windows and Linux, and checks the hash, size, checksum list, build record and fuses. Erfana ships for all three, so a fault in any of them stops the release. Three rules depend on `qodeca/erfana-engine`:

- **The engine release must not be a GitHub pre-release.** Only the owner promotes it, and only after these four checks pass on an Erfana commit that pins the engine tag for all three systems:
  1. The workflow `E2E (Linux, xvfb)`.
  2. `node scripts/release-supply-chain.mjs --engine own --dry-run`.
  3. A dry run of `release.yml`.
  4. A full `npm run test:e2e` on macOS and one on Windows, each in a virtual machine and started by hand, because check 1 runs only on Linux. The touch test in `e2e/browser-webview-defects.e2e.ts` must be among the tests that ran on Windows. On Windows, a failed test that is in `docs/testing/flake-ledger.md` counts when it then passes 3 times in a row alone. Only the owner accepts any other failure, by name and for this build. The results name every skipped test.
- **The engine must be built on a stable or beta Electron**, not on an alpha or nightly.
- **The engine must be built from a commit on the `main` branch** of `erfana-engine`.

A dry run skips the first two rules, so a green dry run proves neither. Run the full check before you tag (it needs a signed-in `gh`):

```bash
node scripts/release-supply-chain.mjs --engine own
```

If the check fails after the tag is pushed, see [Failure recovery](#failure-recovery).

## Sequence

```mermaid
sequenceDiagram
  participant O as Operator
  participant S as releasing-erfana skill
  participant GH as GitHub
  participant CI as release.yml
  O->>S: "release v0.9.5"
  S->>S: Phase 0 — branch gate, semver, lock==package.json, CHANGELOG, checks.yml green
  S->>O: AskUserQuestion: summary bullets
  O-->>S: bullets
  S->>GH: push commit (bump+lock+CHANGELOG+notes)
  GH-->>S: checks.yml runs; S polls for green
  S->>GH: push signed tag v0.9.5
  GH->>CI: trigger release.yml
  CI->>GH: gh release create --draft
  CI-->>O: production-signing approval required (the macOS and Windows legs hold)
  O->>CI: approve deployment
  par matrix
    CI->>GH: build_mac uploads .dmg (arm64 only, notarized + stapled)
    CI->>GH: build_win uploads .exe (Authenticode signed)
    CI->>GH: build_linux tests .deb + .rpm, upload_linux uploads them
  end
  CI->>GH: finalize signs SHA256SUMS with minisign
  S-->>GH: gh run watch --exit-status
  GH-->>S: success
  S->>GH: download draft assets
  S->>S: minisign -V, sha256 compare, sha256sums-digest artifact equality
  S->>O: AskUserQuestion: publish + mark latest?
  O-->>S: approve
  S->>GH: gh release edit v0.9.5 --draft=false --latest
  S->>S: Phase 5 — post-publish verification
  S-->>O: URL + summary
```

## Secrets

### Where the signing keys are

**All 14 signing secrets are repository secrets: Settings → Secrets and variables → Actions.** Checked on 2026-12-30. This section is the one place that says where they are; other pages link here.

| Place | Holds now |
|---|---|
| Repository secrets | All 14 signing secrets |
| `production-signing` environment | No secrets. It only makes a run wait for an approval |

To check both places (names only; GitHub never shows a value):

```bash
gh secret list --repo qodeca/erfana
gh secret list --repo qodeca/erfana --env production-signing
```

- `release.yml` passes them by name to `build_mac.yml` and `build_win.yml`. A called workflow does not see a repository secret that its caller does not pass: it gets an empty value and no error. Do not remove those `secrets:` blocks while the secrets are here. That happened on 2026-12-12 and stopped the dry run of 2026-12-30.
- A repository secret can be read by a workflow on any branch. The plan is to move all 14 into the environment (operating model M0, finding G1). Only the owner can do it, because the values must be typed in again.
- After the move, change this section, prove it with a dry run, and only then delete the repository copies.

### The secrets


**Scope of this table: `release.yml` only.** Every secret and variable below is a repo-level Actions secret on `qodeca/erfana` (Settings → Secrets and variables → Actions); variables (non-secret) live in the same UI under Variables. Verified live on **2026-08-23** with `gh api repos/qodeca/erfana/actions/secrets`. The signing jobs also require a GitHub Environment named `production-signing` with required reviewers — this is what gates human approval before any credential is touched.

`whisper-binaries.yml` is not a separate credential set: it reads seven of these same secrets – `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `MINISIGN_SECRET_KEY_BASE64`, `MINISIGN_KEY_PASSWORD` – in jobs that name the `production-signing` environment, so rotating one of them changes it for both workflows. The whisper build itself is covered in [`whisper-binaries.md`](./whisper-binaries.md).

| Secret or variable | Scope | Purpose | Rotation policy |
|---|---|---|---|
| `APPLE_ID` | secret | Apple ID email that owns the app-specific password | Only on account rotation |
| `APPLE_APP_SPECIFIC_PASSWORD` | secret | notarytool auth (user-auth mode, not altool) | Rotate at [appleid.apple.com](https://appleid.apple.com) when needed |
| `APPLE_TEAM_ID` | secret | Team identifier | Never (account-level) |
| `MAC_CERT_P12_BASE64` | secret | Developer ID Application cert, base64 | Before cert expiry — the rotation calendar below holds the authoritative date |
| `MAC_CERT_PASSWORD` | secret | `.p12` password | With the cert |
| `AZURE_TENANT_ID` | secret | Qodeca tenant | Never |
| `AZURE_CLIENT_ID` | secret | App-registration client ID (`erfana-github-ci`) | Only on SP rotation |
| `AZURE_CLIENT_CERTIFICATE_BASE64` | secret | Base64-encoded PFX bundling the app-reg signing cert private key | Before cert expiry (2-year validity) |
| `AZURE_CLIENT_CERTIFICATE_PASSWORD` | secret | PFX password (32-char random) | With the cert |
| `AZURE_SIGNING_ENDPOINT` | secret | e.g. `https://plc.codesigning.azure.net` | Never |
| `AZURE_SIGNING_ACCOUNT_NAME` | secret | Azure Artifact Signing account | Never |
| `AZURE_CERT_PROFILE_NAME` | secret | Certificate profile | On profile rotation |
| `AZURE_PUBLISHER_NAME` | variable | Publisher subject CN (must exactly match cert) | On cert rotation |
| `MINISIGN_SECRET_KEY_BASE64` | secret | Dedicated release-signing minisign **primary** key | Only on compromise (rotation key held offline) |
| `MINISIGN_KEY_PASSWORD` | secret | Minisign primary key password | With the key |

**Notarization note:** this project uses the **user-auth mode of notarytool** (Apple ID + app-specific password + Team ID). The `.p8` App Store Connect API key path is also supported by electron-builder 26 but not used here because the app-specific password was already provisioned before the release pipeline was built. Only the **altool CLI** was deprecated by Apple; notarytool itself accepts both auth modes.

**Azure auth note:** this project uses **certificate-based auth** against the app registration, not OIDC federation. That choice was forced: before 26.9.1, electron-builder's `WindowsSignAzureManager.initialize()` hard-rejected `AZURE_FEDERATED_TOKEN_FILE` – its pre-flight validator only accepted `AZURE_CLIENT_SECRET`, `AZURE_CLIENT_CERTIFICATE_PATH`, or `AZURE_USERNAME`+`AZURE_PASSWORD`. 26.9.1 removed that validator ([electron-builder#9687](https://github.com/electron-userland/electron-builder/pull/9687)), so the pinned 26.18.0 no longer blocks OIDC; which credentials work is now up to the `TrustedSigning` PowerShell module that electron-builder installs. Certificate auth is the security-equivalent of OIDC here: no shared secret in transit (only the public cert lives on the app registration); the private key is a rotatable GitHub Secret. Moving to OIDC is now possible in principle but untested – prove a federated-token sign on a Windows runner before switching.

**`AZ_CLIENT_SECRET` is explicitly excluded.** This is the legacy Azure CLI 1.x env var name; `checks.yml` has a guard that fails the build if any workflow references it or `altool`. The modern `AZURE_CLIENT_SECRET` (used by `@azure/identity`) is permitted as a fallback auth path but unused here.

### Rotation calendar

| Anchor | Source of truth | Calendar reminder | Next due |
|---|---|---|---|
| `APPLE_APP_SPECIFIC_PASSWORD` | appleid.apple.com | Event-driven (account compromise, key leak) — no fixed expiry | — |
| `MAC_CERT_P12_BASE64` | Apple Developer | 60 days before cert expiry | **2026-12-03** — the certificate expires **2027-02-01**, read from the live keychain on 2026-08-07 with `security find-certificate -c "Developer ID Application" -p \| openssl x509 -noout -enddate` (subject `Developer ID Application: QODECA sp. z o.o. (DZ477VK57L)`). This supersedes two earlier, mutually inconsistent estimates in this document (a "max 459 days since 2026-02-15" derivation implying 2027-05-20, and a stated 2027-06-14). Re-read the cert and refresh this row on every rotation. |
| `AZURE_CLIENT_CERTIFICATE_BASE64` (auth cert — app registration credential) | `az ad app credential list --id $AZURE_CLIENT_ID --cert` | 60 days before cert expiry (currently 2028-06-15, rotated 2026-06-16) — i.e. **2028-04-16** | 2028-04-16 |
| `AZURE_CERT_PROFILE_NAME` (signing cert — service-side, separate from auth cert above) | Azure Artifact Signing profile | 60 days before certificate-profile expiry — current cert profile rotation hooks into Azure portal alerts | **2027-08-22** (assumes 2-year cert profile from initial 2025-10-22 provisioning; verify in Azure portal Trusted Signing → Certificate profiles → expiry date and refresh) |
| `MINISIGN_SECRET_KEY_BASE64` (primary) | Internal ops vault | Scheduled annually + event-driven (compromise); rotation key published alongside primary so end users can verify both | **2027-04-25** |

Owner: release engineer on rotation (currently documented under repo owner email). Concrete dates above must be re-verified against the actual cert expiries on each rotation event — they are documented best-effort anchors, not authoritative.

## Approval gate (`production-signing`)

The macOS and Windows legs declare `environment: production-signing` (`build_mac.yml`, `build_win.yml`), so **every release pauses for a human approval after `prepare` and before any signing credential is attached**. This is the single manual step inside an otherwise unattended pipeline, and it is the most common reason a release run looks stalled.

What it looks like: `prepare` completes, then `gh run view` reports the run as `waiting` with `Build macOS` and `Build Windows` both in `waiting` — not `in_progress`, and not failed. The Linux leg needs no key and runs meanwhile. Nothing else happens until someone approves; GitHub fails a job that nobody approves [within 30 days](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).

Approve either way:

```bash
# UI: Actions -> the run -> "Review deployments" -> tick production-signing -> Approve

# CLI:
RUN_ID="<release run id>"   # e.g. 31264941055
ENV_ID=$(gh api "repos/qodeca/erfana/actions/runs/$RUN_ID/pending_deployments" --jq '.[0].environment.id')
# Guard: if the run is not actually waiting, ENV_ID is the literal "null" and
# the POST below fails with an opaque 422.
[ -n "$ENV_ID" ] && [ "$ENV_ID" != "null" ] || { echo "no pending deployment on run $RUN_ID"; exit 1; }
# `environment_ids` must be a JSON array of integers, so the body goes in as JSON.
# Older gh (2.9x, v0.20.0 release) rejects `-F "environment_ids[]=$ENV_ID"` with
# `422 Invalid request. For 'items', "<id>" is not an integer`; gh 2.103.3 accepts it
# (2026-12-29). The JSON body works on both. All three params are required; omitting
# `comment` returns 422 as well, with a different message.
printf '{"environment_ids":[%s],"state":"approved","comment":"release approved"}' "$ENV_ID" \
  | gh api -X POST "repos/qodeca/erfana/actions/runs/$RUN_ID/pending_deployments" --input -
```

Inspect the rule anytime:

```bash
gh api repos/qodeca/erfana/environments/production-signing --jq '.protection_rules'
```

`marcinobel` is the sole required reviewer, `prevent_self_review` is `false`, and `can_admins_bypass` is `true` — the gate is an anti-mistake control, not a defence against a compromised admin account. The same environment gates `whisper-binaries.yml`, and the commands above work for any waiting run; see [whisper-binaries.md §4](./whisper-binaries.md) for the credential-scoping rationale.

**Consequences for tooling.** Any watcher over `release.yml` must treat `waiting` as a normal state that can last up to 30 days:

- A fixed polling ceiling will otherwise expire mid-wait and report a healthy release as failed. On v0.17.0 the legs were approved 2 h 22 min after `prepare` finished — well past the release skill's 88-minute ceiling (the skill now leaves polls that see `waiting` out of that budget).
- A stuck-leg detector that matches only `status == "in_progress"` never fires here, because a leg awaiting approval reports `waiting` or `queued`. Detect `waiting` explicitly and prompt for approval rather than counting it toward a timeout.

## Runner strategy

| Platform | Runner | Time budget | Notes |
|---|---|---|---|
| macOS | `macos-latest` (arm64 default) | ~60 min | Builds arm64 only (`--arm64`) — Apple Silicon is the sole macOS target. Intel (x64) and the `.zip` target were dropped. |
| Windows | `windows-latest` (x64) | ~45 min | Azure Artifact Signing via app-reg certificate auth (OIDC possible since electron-builder 26.9.1 but untested; certificate auth in use). The NSIS installer `.exe` is signed. |
| Linux | `ubuntu-latest` (x64) | 45 min | Builds and tests the `.deb` and the `.rpm`. No signing key, so no approval. |

Those budgets are `timeout-minutes` on the build jobs, and the clock starts only **after** the [approval gate](#approval-gate-production-signing) is cleared. End-to-end wall-clock is therefore approval latency + build time.

**Node version and bundle heap.** `build_mac.yml` and `build_win.yml` pin `node-version: "24.22.1"` (the full patch version, not just `24`) and set `NODE_OPTIONS: --max-old-space-size=4096` on the `Bundle sources (electron-vite)` step. With only the major pinned, the patch version depended on the runner image: the v0.23.0 tag run landed on an older macOS image with Node 24.21.0 and the renderer bundle ran out of its roughly 2 GB default heap, while the dry-run on the same commit passed. The fix (PR #427) shipped in v0.23.1; v0.23.0 was tagged but never published. See [`docs/release-incidents/v0.23.0-attempt-1.md`](../release-incidents/v0.23.0-attempt-1.md).

No self-hosted runners for release. Self-hosted Windows with a `.pfx` on disk is explicitly out of scope — side-doors outlive the rationale for creating them.

### Linux packages

`build_linux.yml` makes the `.deb` and the `.rpm` with `npm run build:linux`, then runs `verify-packages.sh` on those files ([what it tests](linux.md#test-the-packages)). One failure stops the whole release, also for macOS and Windows.

- **The job that runs the app cannot change the release.** It has a read-only token and no secret. `upload_linux` uploads the files after it compared their hashes with those of the tested files. `finalize` compares them again before it signs (`scripts/release-files.mjs`), and refuses a draft that holds anything but the four installers.
- **The update test** starts from the newest published release that is older than this one. Until a release after v0.30.0-beta.1 exists, the run says "Update test not run"; later, a release without its Linux packages stops the run. The job checks the signature of that release before it runs its packages.
- **Test it without a release:** `gh workflow run e2e-nightly.yml --ref <branch> -f part=linux-packages`.
- **After the first release with Linux packages:** add Linux to the download badge in `README.md`. The badge links to the latest release, so until then it would promise a file that is not there.

## Artifact set coupling (change all of these together)

The release asset set is pinned in these places with no automated cross-check between them. Change one without the others and the `gh release upload` step fails on a glob that matches nothing — this burned **v0.11.1**.

| Location | What it pins | Current value |
|---|---|---|
| `electron-builder.yml` | build targets + artifact names | `mac.target: dmg` (arm64 only) with `dmg.artifactName: ${name}-${version}-${arch}.${ext}`; `win.target: nsis` with `nsis.artifactName: ${name}-${version}-setup.${ext}`; `linux.target: deb, rpm` (x64 only) with `deb.artifactName: ${name}-${version}-amd64.${ext}` and `rpm.artifactName: ${name}-${version}-x86_64.${ext}` |
| `.github/workflows/build_mac.yml` | upload glob | `gh release upload "$TAG" "$ART_DIR"/*.dmg` |
| `.github/workflows/build_win.yml` | signtool-verify + upload globs | `*-setup.exe` in both the verify loop and `gh release upload` |
| `.github/workflows/build_linux.yml` and the `upload_linux` job of `release.yml` | hashed names + upload globs | `erfana-${VERSION}-amd64.deb`, `erfana-${VERSION}-x86_64.rpm`; `gh release upload "$TAG" dl/*.deb dl/*.rpm` |
| [`.claude/skills/releasing-erfana/SKILL.md`](../../.claude/skills/releasing-erfana/SKILL.md) § Constants | expected asset count | 4 binaries + `SHA256SUMS` + `SHA256SUMS.minisig`, i.e. `EXPECTED_ASSETS=6`. Note this is **not** an equality assertion anywhere: §0.4 uses it as a floor (`[ "$ASSET_COUNT" -ge "$EXPECTED_ASSETS" ]`) to decide a draft is `draft-ready`, and `phase-4-verify.md` carries no count check at all — §4.6 only prints the expected set for the operator |

**Verified in agreement on 2026-10-28.** The published `v0.23.1` release carries exactly four assets — `erfana-0.23.1-arm64.dmg`, `erfana-0.23.1-setup.exe`, `SHA256SUMS`, `SHA256SUMS.minisig` (read with `gh release view v0.23.1 --json assets`) — matching the definitions of that time, before the Linux packages. Adding or removing a build target is therefore a change in every row plus a release-notes/verification-doc sweep, never a one-line `electron-builder.yml` edit.

## Hardened-runtime entitlements (known gap)

The main app plist (`build/entitlements.mac.plist`) contains the strictly-required keys: `cs.allow-jit`, `cs.allow-unsigned-executable-memory` (V8 requirement), `device.camera`, `device.audio-input`. The CI guard fails the build if `cs.disable-library-validation` or `cs.allow-dyld-environment-variables` ever leak into either plist — it is Guard 2, the step named `Guard - no forbidden entitlements` in the `release-guards` job of [`.github/workflows/checks.yml`](../../.github/workflows/checks.yml) (cited by step name, not line number, so it survives edits above it; verified 2026-08-23).

The inherit plist (`build/entitlements.mac.inherit.plist`) grants `cs.allow-jit` and `cs.allow-unsigned-executable-memory` to **all helper processes** (Renderer + GPU + Plugin), not just Renderer. This is an upstream-imposed over-grant: electron-builder 26.18.0's `mac.entitlementsInherit` field is a **single plist applied uniformly** to every helper bundle – there is no built-in per-helper-type configuration. The Renderer helper structurally requires both keys for V8 JIT to function; granting them to GPU and Plugin helpers is the unavoidable side-effect.

**Trigger to revisit**: electron-builder ships per-helper-type entitlement support (`mac.binaries[].entitlements` or equivalent), or we adopt a custom `signFn` callback that signs each helper bundle with a tighter plist. Until then, the over-grant is documented and the CI guard prevents it from getting worse.

## Non-goals

- Auto-updater metadata (`latest.yml` / `latest-mac.yml` / `latest-linux.yml`). `electron-builder.yml` sets `publish: null`. `finalize` deletes any leaked `latest*.yml`.
- Backfilling `v0.9.4`. First release on the new workflow is `v0.9.5`.
- `release-please` / changesets / `semantic-release`.
- Dedicated `release/*` branches.
- AppImage, snap, Flatpak, and Linux on ARM. A release has a `.deb` and an `.rpm` for x64 ([linux.md](linux.md)).
- Sigstore/cosign per-binary signing.
- Reproducible builds. Electron's V8 snapshot + native module timestamps make it impractical in 2026.

## End-user verification

An end user downloading from the release page should run the following to confirm they got bytes we produced.

### 1. Integrity + aggregate signature (all platforms)

Substitute the version you downloaded for `{version}` throughout — the worked example below uses **v0.23.1**, the current public release (2026-10-28). Run the whole block from the directory that holds the downloaded file; `SHA256SUMS` lists **every** installer by bare filename, and two things follow from that:

- Most people download **one** platform, so a bare `sha256sum -c SHA256SUMS` reports `FAILED open or read` for the others and exits 1 on a perfectly good download. The recipe therefore passes `--ignore-missing`, verified working with GNU `sha256sum` (coreutils), macOS's `/sbin/sha256sum`, and Perl `shasum -a 256` (6.x).
- `--ignore-missing` also means "verified nothing" is a possible outcome — that is what running from the wrong directory looks like. GNU `sha256sum` and `shasum` exit 1 with `no file was verified`, but macOS's `/sbin/sha256sum` exits **0** silently, so the block below additionally requires at least one `OK` line.

Save the block as `verify-erfana.sh` and run `bash verify-erfana.sh`. The failure
paths use `exit 1` so that a wrapper, a `&&` chain, or CI sees a non-zero status —
pasting it straight into an interactive shell works too, but a triggered `exit`
closes that shell. If you inline it into a function instead, swap each `exit 1`
for `return 1`.

```bash
#!/usr/bin/env bash
VERSION=0.23.1   # the v{version} you downloaded, without the leading "v"

curl -LO "https://github.com/qodeca/erfana/releases/download/v${VERSION}/SHA256SUMS"
curl -LO "https://github.com/qodeca/erfana/releases/download/v${VERSION}/SHA256SUMS.minisig"

# Fetch our release-signing public keys (see docs/security.md § Release signing).
curl -LO https://github.com/qodeca/erfana/raw/main/docs/release-pubkey.txt

# release-pubkey.txt is a COMMENTED file publishing TWO keys (PRIMARY, the
# active signer, and ROTATION, the standby successor). `minisign -P` takes a
# single base64 key, so passing the whole file to -P cannot work. Extract
# both keys and accept either — the same approach the release skill uses at
# Phase 4.3. Minisign pubkey lines are 56 base64 chars starting with "RW".
PUBKEYS=()
while IFS= read -r line; do
  PUBKEYS+=("$line")
done < <(grep -E '^RW[A-Za-z0-9+/=]+$' release-pubkey.txt)

# Guards, same as the skill's Phase 4.3: at least one key must be extracted,
# and every extracted key must be minisign's 56-character base64 form
# (2-byte algorithm magic + 8-byte key id + 32-byte Ed25519 key). A truncated
# or reformatted release-pubkey.txt must fail loudly, not verify nothing.
if [ "${#PUBKEYS[@]}" -lt 1 ]; then
  echo "FAILED: no minisign public keys found in release-pubkey.txt" >&2
  exit 1
fi
for KEY in "${PUBKEYS[@]}"; do
  if [ "${KEY:0:2}" != "RW" ] || [ "${#KEY}" -ne 56 ]; then
    echo "FAILED: malformed minisign public key (expected 56 chars, RW prefix)" >&2
    exit 1
  fi
done

VERIFIED=0
for KEY in "${PUBKEYS[@]}"; do
  if minisign -V -P "$KEY" -m SHA256SUMS -x SHA256SUMS.minisig; then
    VERIFIED=1
    break
  fi
done

# Fail closed: never fall through to the checksum step on a bad signature.
if [ "$VERIFIED" != "1" ]; then
  echo "SIGNATURE VERIFICATION FAILED — do not run this download." >&2
  exit 1
fi

# Run from the directory that holds your download: erfana-${VERSION}-arm64.dmg,
# -setup.exe, -amd64.deb or -x86_64.rpm. SHA256SUMS lists them all — hence
# --ignore-missing. On macOS substitute `shasum -a 256`.
SUMS_OUT=$(sha256sum --ignore-missing -c SHA256SUMS 2>&1) || {
  printf '%s\n' "$SUMS_OUT" >&2
  echo "FAILED: checksum mismatch — do not run this download." >&2
  exit 1
}
printf '%s\n' "$SUMS_OUT"
case "$SUMS_OUT" in
  *": OK"*) ;;
  *) echo "FAILED: nothing was verified — run this from the directory holding your download." >&2
     exit 1 ;;
esac
```

> A signature that verifies under **either** published key is valid. Accepting both is what lets us promote ROTATION to PRIMARY without re-signing historical releases. Do **not** paste the key values into your own scripts from this page — `docs/release-pubkey.txt` is the canonical copy. `checks.yml` Guard 5 enforces byte-equality across exactly **two** copies: `docs/release-pubkey.txt` and the fenced blocks in `docs/security.md`. Guard 5 has a third leg for `README.md`, but it is wrapped in `if [ -n "$README" ]` and `README.md` publishes no `RW…` key lines (it links to `docs/release-pubkey.txt` instead), so that leg currently no-ops. Any further copy would be unguarded and could drift silently.

> On macOS, `minisign` comes from `brew install minisign`. If `sha256sum` is absent, substitute `shasum -a 256 --ignore-missing -c SHA256SUMS` — Perl `shasum` 6.x accepts the same flag.

> The minisign release pubkey is a **dedicated release-signing key**, separate from the `whisper-binaries` key. Using a second key isolates blast radius — a compromise of one does not invalidate the other.

### 2. Code signature (macOS DMG)

```bash
# 2a. Verify the .app bundle's Developer ID signature (after mounting + copying).
codesign --verify --deep --strict --verbose=2 /Applications/Erfana.app

# 2b. Verify the DMG's stapled notarization ticket (offline check — works
# even with no network).
xcrun stapler validate /path/to/Erfana-*.dmg
```

> `spctl -a -vvv -t install <dmg>` is intentionally NOT recommended here.
> `-t install` is for `.pkg` installer packages, not DMG containers; on
> a correctly notarized + stapled DMG it returns `rejected, source=no
> usable signature` because electron-builder doesn't codesign the DMG
> container itself (only the `.app` inside it). Apple's DTS guidance
> ([thread/128683](https://developer.apple.com/forums/thread/128683)):
> "spctl is a poor way to check for that. Use codesign with
> `--check-notarization`." The `codesign --verify --deep --strict` +
> `xcrun stapler validate` pair above matches what Gatekeeper does
> offline on first open.

### 3. Authenticode signature (Windows .exe)

```powershell
# signtool ships with the Windows SDK. Resolve the newest installed 10.* SDK
# bin directory instead of hardcoding a version — this mirrors what the
# "Verify Authenticode signatures (signtool)" step in build_win.yml does.
# Note the brace form ${env:ProgramFiles(x86)} — the parentheses belong
# INSIDE the braces, as part of the variable name. Leaving them outside
# (a common transcription of this path) resolves the 64-bit Program Files
# variable and appends a stray literal, giving a path that never exists.
$sdkRoot  = "${env:ProgramFiles(x86)}\Windows Kits\10\bin"
$sdkBin   = Get-ChildItem $sdkRoot -Directory `
  | Where-Object { $_.Name -match '^10\.' } `
  | Sort-Object Name -Descending `
  | Select-Object -First 1
$signtool = Join-Path $sdkBin.FullName "x64\signtool.exe"
if (-not (Test-Path $signtool)) { throw "signtool.exe not found under $sdkRoot" }

# Both signatures must verify independently.
& $signtool verify /pa /all /tw C:\Path\To\erfana-0.23.1-setup.exe
```

First-time Windows installs will see a SmartScreen warning on a newly provisioned Azure Artifact Signing identity. Reputation accrues organically regardless of EV/OV status — several successful installs will silence the warning. This is expected, not a defect.

## Failure recovery

| State | Remediation |
|---|---|
| Tag pushed; `prepare` failed on a repo-content assertion (e.g., release-notes file missing) | **Bump to the next patch version.** The tag ruleset carries a `deletion` rule with no bypass actors, so `git push --delete origin v${version}` is rejected (`push declined due to repository rule violations`) — the version cannot be reused. `gh run rerun` does not help either: it replays the same tagged commit, which still lacks the fix. No draft to clean. |
| Tag pushed; `prepare` failed on the [engine check](#engine-check) | **Do not bump the version first.** The check reads GitHub live, and it reports a network or login failure as a missing release, file or commit. Run the check locally, without `--dry-run`. **It passes:** `gh run rerun <id>`. **`… is still a GitHub pre-release` or `… is not on erfana-engine main`:** ask the owner to promote the release or to merge the commit in `qodeca/erfana-engine`, then `gh run rerun <id>`. **Any other line that stays** (hash, size, version, build record, fuses, wrong engine): the fault is in the tagged lock or in the engine build – fix it and bump to the next patch version. Nothing is drafted before this check, so a rerun should pass on the same tag (read from the code, not yet done). |
| Tag pushed; `prepare` failed on `No green checks.yml run for <sha>` | **Not a red build — a race.** `checks.yml` had not yet reached `completed`/`success` for the tagged SHA when `prepare` queried it. Wait until `gh api "repos/qodeca/erfana/actions/workflows/checks.yml/runs?head_sha=$SHA&status=success"` reports `total_count ≥ 1`, then `gh run rerun <id>` — the same run id, no new tag. **The tag is not burned**: nothing was built, signed, or drafted. If instead the run for that SHA finished `failure` only in a job that is not required (`npm audit signatures`, `Release readiness guards`), no wait helps: run `gh run rerun <checks-run-id> --failed`, wait for it to go green, then `gh run rerun <release-run-id>` ([Lessons from v0.24.1](#lessons-from-v0241)). Prevention: poll the *workflow run* to completion before tagging, not just the seven required check contexts. See [`docs/release-incidents/v0.17.0-attempt-1.md`](../release-incidents/v0.17.0-attempt-1.md). |
| Tag pushed; `prepare` failed on `No green "Windows checks" job for <sha>` | The Windows checks run at night and by hand (`e2e-nightly.yml`), not on every push, and no green one exists for this commit. Run `gh workflow run e2e-nightly.yml --ref main -f part=windows`, wait until the job `Windows checks` is green, then `gh run rerun <id>`. **The tag is not burned**: nothing was built, signed or drafted. Prevention: start that run right after the push of the release commit to `develop`, with `--ref develop`. |
| Run sits in `waiting`, the macOS and Windows legs unstarted | The `production-signing` environment approval is pending. Approve via **Review deployments** in the Actions UI, or the CLI recipe in [Approval gate](#approval-gate-production-signing) (send the body as JSON via `--input -`; with older gh the `-F "environment_ids[]=…"` form returns HTTP 422 `not an integer`, and omitting `comment` returns 422 too). Not a failure; the tag is not burned. |
| Tag pushed; `prepare` succeeded; any matrix leg failed | `cleanup` deletes the draft and exits red. Bump to the next patch — any signed artifact, even in a draft, burns the version. The tag itself cannot be deleted (ruleset `deletion` rule, no bypass actors); `git tag -d v${version}` clears only the local copy. |
| Tag pushed; build all-green; `finalize` failed | Draft exists without a signed `SHA256SUMS`. `cleanup` does **not** fire – its condition watches `prepare` and the build and upload jobs, not `finalize` – so delete the draft by hand (`gh release delete v${version} --yes --cleanup-tag=false`). Bump to next patch. |
| Build all-green; operator rejects at skill Phase 4 (verify-then-approve) | `gh release delete v${version} --yes --cleanup-tag=false`. Bump to next patch. |
| Draft published (`--draft=false --latest`); content bug reported | Cut hotfix `v${version+patch}` with the fix. Old release stays visible but is no longer Latest. Never edit assets in place. |
| Tag pushed; a build leg failed in `Bundle sources (electron-vite)` with exit code 134 and `FATAL ERROR: … JavaScript heap out of memory` | The bundler ran out of Node heap, before any signing. The tag is burned, so bump to the next patch. `cleanup` runs, but on v0.23.0 it left the draft behind (its `gh release view "$TAG"` guard does not find a draft), so check `gh release list` and delete a leftover draft by hand. Check that both build workflows still pin the full Node patch version and set `NODE_OPTIONS: --max-old-space-size=4096` on the bundle step, and raise the heap if the bundle has outgrown it. See [`docs/release-incidents/v0.23.0-attempt-1.md`](../release-incidents/v0.23.0-attempt-1.md). |
| Azure Artifact Signing outage | Hold the release. No unsigned fallback. |
| Apple notarization outage (multi-hour Apple server issue) | `gh run watch` 90-min timeout surfaces it. Operator chooses wait or abort. |
| Phase 4.2 download (operator-side): transient TCP timeout from GitHub/Fastly CDN mid-stream (`read tcp ...185.199.x.x:443: read: operation timed out`) | Use `curl -C -` per-file resume against `.assets[].apiUrl` (`-H "Accept: application/octet-stream"`, `-H "Authorization: Bearer $(gh auth token)"`, parallel) instead of `gh release download --clobber` from scratch — `gh` re-downloads completed files; curl resumes from the existing byte position. Tag is **not** burned: gates 4.3–4.5 haven't run, no signed bytes were touched. See [`docs/release-incidents/v0.9.6-cdn-recovery.md`](../release-incidents/v0.9.6-cdn-recovery.md). |

## Lessons from v0.22.0

v0.22.0 (2026-10-25) was the first release since v0.20.1 – v0.21.0 was prepared but never tagged – and it carried large build changes: Electron 44, electron-builder 26.16.1 and the integrity-checked `app.asar`. Four things went wrong or nearly did. Each one is cheap to avoid next time.

### 1. Dry-run `release.yml` on `main` before you tag

A tag is burned the moment a signed build fails (see [Failure recovery](#failure-recovery)), so prove the signed build first with a dry-run from `main`:

```bash
gh workflow run release.yml --ref main -f dry-run=true
gh run list --workflow release.yml --limit 1   # note the run id, then approve the signing gate
```

A dry-run still stops at the [approval gate](#approval-gate-production-signing) and still signs and notarizes, but it skips the release-notes check, the green-`checks.yml` and lockfile-digest checks, two rules of the [engine check](#engine-check), the draft and every upload; the build legs keep their output as `mac-dry-run` / `win-dry-run` workflow artifacts instead.

On v0.22.0 the first dry-run (run `40172951976`) failed in **Build Windows**. After Azure signed `Erfana.exe`, the `afterSign` hook (`scripts/resign.js`) read the embedded asar integrity back with `resedit`, which refuses a signed binary by default:

```
Parsing signed executable binary is not allowed by default.
```

The asar check had never run on a signed Windows build, because only the release pipeline signs. PR #407 made `readEmbeddedAsarIntegrity` (`scripts/fuses.js`) open the `.exe` with `{ ignoreCert: true }` – it only reads a resource, so the signature is untouched – and the next dry-run (run `40176922524`) and the tag run (`40177624416`) were green. Without the dry-run, the tag `v0.22.0` would have been burned. Background: [asar.md § Limits](./asar.md#limits).

**Rule:** after any change to `electron-builder.yml`, `scripts/fuses.js`, `scripts/resign.js`, the signing setup or the Electron / electron-builder version, run a dry-run on `main` and wait for it to go green before pushing the tag. Also run the [engine check](#engine-check), which a dry-run covers only in part.

### 2. Draft release notes with an explicit `git cliff` range

`git cliff --unreleased` drafts the commits since the newest tag that matches `tag_pattern` in `cliff.toml`. That pattern (`v[0-9]+\.[0-9]+\.[0-9]+`) is not anchored, so the whisper tag `whisper-build-v1.8.4-erfana2` matches it too. For v0.22.0 the whisper tag was newer than `v0.20.1`, so `--unreleased` covered only the 44 commits after it instead of the 593 since the last app release. Name the range yourself and leave whisper tags out:

```bash
git cliff --tag vX.Y.Z --ignore-tags "whisper-build.*" <last-app-tag>..HEAD
# v0.22.0 example:
git cliff --tag v0.22.0 --ignore-tags "whisper-build.*" v0.20.1..HEAD
```

`<last-app-tag>` is the previous `v*.*.*` tag that was actually released (for v0.22.0 that was `v0.20.1`, because v0.21.0 was never tagged). See also [whisper-binaries.md](./whisper-binaries.md).

### 3. Bump the lockfile version by hand

The version bump touches two fields in `package-lock.json` – the top-level `"version"` and `packages[""].version` – besides `package.json`. Edit the two version fields directly, or run `npm install --package-lock-only --ignore-scripts` (the skill does), then confirm the lock diff is exactly those two lines. Anything more is a stray rewrite – see [ci.md § Troubleshooting](../ci.md#troubleshooting):

```bash
git diff --stat package-lock.json   # expect: 1 file changed, 2 insertions(+), 2 deletions(-)
npm ci                              # must succeed on the bumped lock
```

### 4. `develop` landed pull requests through a merge queue

At that release a pull request into `develop` had to go through a merge queue. The queue is off since 1 January 2027 ([ci.md § Merge queue](../ci.md#merge-queue-develop)): when the eight required checks are green on a branch that holds the newest `develop`, merge with `gh pr merge <n> --merge`. Delete the branch only after the PR shows `MERGED`. Do not reach for `--admin`, which skips the required checks. Direct pushes to `develop` (the develop-first step under [Branch protection](#branch-protection-phase-i--done-2026-04-25)) are not affected.

## Lessons from v0.24.0

v0.24.0 (2026-11-02) shipped spec 024's comments alignment. One step needed a fix before the develop-first push.

### 1. Version-pinned claims fail `check:claims` after the bump

Some entries in `docs/user-guide/claims.json` prove a page's version text against `package.json:3` with a match such as `"version": "0.23.1"`. After `npm version`, `npm run check:claims` reports each of them, and the required `Lint` job fails the same way. At v0.24.0 there were four: `docs/README.md` ("Latest release"), `docs/build/README.md` and `docs/build/troubleshooting.md` ("Last updated") and `docs/designs/comments/comments-v2.md` ("shipped v0.23.1").

- Run `npm run check:claims` in the version-bump commit, before the develop-first push.
- For a page that names the current version, update the page text and the claim's `quote` and `match` together.
- For a page that names a past version, point the claim at code that still names it. `check-claims` refuses another doc as the source (Markdown outside `src/` and `.claude/skills/`) – see [maintaining-this-guide.md](../user-guide/maintaining-this-guide.md).

## Lessons from v0.24.1

v0.24.1 (2026-11-07) shipped the November 4–5 batch and the `follow-redirects` security bump. The dry-run and the tag run were green on the first try. Two earlier steps are worth knowing on every release: one at the version bump, one before the push to `main`.

### 1. A dependency pull request is easy to miss in the changelog

The changelog section is written from the Git history at the version bump. A dependency pull request, such as #468 (`follow-redirects` 1.16.1 → 1.16.2, GHSA-mrwp-f3q8-3g9p), can carry a security fix behind a plain `chore(deps)` title. In `git log --oneline <last-app-tag>..HEAD`, open the pull request of each dependency commit, look for a GHSA or CVE id, and put a security fix under `### Security`.

### 2. An advisory job's failure still blocks the release

`prepare` needs at least one `checks.yml` run of the tagged SHA with `status=success` (`release.yml`, step "Assert checks.yml has a green run for this commit"). `status=success` is the conclusion of the whole run, so a failed job that is not required makes the run red even with every required check green, and the develop-first run is the one you wait on before the push to `main`. On the v0.24.1 release commit, run `42364203255` failed only in `Windows checks`, on the `atomicWriteBytesStrict` M-006 timer flake ([known-flakes.md](../windows/known-flakes.md)).

- Waiting on the run, not on the check contexts (see [Branch protection](#branch-protection-phase-i--done-2026-04-25)), catches this too: a run that finished red blocks just like one still running.
- Since 31 December 2026 the Windows checks are not in `checks.yml` any more. They run in `e2e-nightly.yml`, and `prepare` asks for them separately (step "Assert the Windows checks are green for this commit", `scripts/windows-run-green.mjs`): a red or missing Windows check still stops a release. Only the job `Windows checks` counts, so a slow speed test in the same run does not. Before you tag, start it for the release commit: `gh workflow run e2e-nightly.yml --ref develop -f part=windows`.
- If only a job that is not required failed on a known flake, re-run just that job – `gh run rerun <run-id> --failed` – and wait for the run to go green. The SHA does not change, so nothing has to be pushed again.

## Incident response

Each trust anchor has a revocation + communication procedure.

### A. Maintainer account compromise → malicious signed release

1. Rotate the GitHub Environment `production-signing` reviewer list immediately; remove the compromised maintainer.
2. Revoke the Apple Developer ID Application cert (Apple Developer Portal → Certificates).
3. Rotate the Azure Artifact Signing cert profile (new profile, old one disabled).
4. Rotate the minisign release keypair; generate a successor key with a staggered validity window so users can verify both until the old pubkey is withdrawn.
5. Mark the compromised releases as such via GitHub release body edit + an advisory on the repo Security tab.
6. Open a public CVE if the malicious release reached end users.
7. Publish a post-mortem naming compromised tag ranges.

### B. Azure identity compromise

1. Remove the compromised certificate credential on the Azure app registration (Azure Portal → App registrations → `erfana-github-ci` → Certificates & secrets → Certificates → delete the entry).
2. Generate a fresh X.509 keypair locally (`openssl req -x509 -nodes -newkey rsa:2048 …`), upload the public `.crt` via `az ad app credential reset --append`.
3. Replace the GitHub Secrets `AZURE_CLIENT_CERTIFICATE_BASE64` and `AZURE_CLIENT_CERTIFICATE_PASSWORD` with the new PFX.
4. Rotate the Azure Artifact Signing certificate profile (signing cert on the service, separate from the app-reg auth cert).
5. Audit recent signing operations via Azure activity log.

#### B.1 Routine cleanup of unused federated credentials

Independent of compromise: if the app registration `erfana-github-ci` has any federated credentials left over from the abandoned OIDC path (OIDC was blocked before electron-builder 26.9.1; we use cert auth), they're dead code that's a live attack surface. Remove them:

```bash
APP_ID=45f70db0-2163-4ac6-80b6-1580d7c45b00  # erfana-github-ci

# List federated credentials
az ad app federated-credential list --id "$APP_ID" -o table

# Delete each unused credential by ID. Cert auth uses a separate credential
# type (key-based), so this does NOT affect the active signing path.
az ad app federated-credential delete --id "$APP_ID" --federated-credential-id <cred-id-1>
az ad app federated-credential delete --id "$APP_ID" --federated-credential-id <cred-id-2>

# Verify (the cert credential remains, the federated ones are gone).
az ad app federated-credential list --id "$APP_ID" -o table
az ad app credential list --id "$APP_ID" --cert -o table
```

#### B.2 Workstation lost — disaster recovery for Azure cert

The Azure auth cert private key (PFX + password) lives in 1Password / Bitwarden, **not** on disk. If the operator workstation is lost:

1. On a clean machine, install Azure CLI + OpenSSL 3.x: `winget install Microsoft.AzureCLI` (Windows) or `brew install azure-cli openssl@3` (macOS).
2. `az login` (interactive browser flow). Confirm tenant `32ad6264-7454-4a6b-82d8-3aedd2e0867c` (Qodeca).
3. Generate a fresh keypair locally:
   ```bash
   # Pin OpenSSL 3.x. Homebrew's openssl@3 is keg-only, so a bare `openssl`
   # on a default macOS PATH is /usr/bin/openssl (LibreSSL) — it writes and
   # reads legacy PKCS#12 containers transparently, so both the export flags
   # below and the "loads without -legacy" check would prove nothing about CI.
   OPENSSL=openssl   # Windows/winget ships OpenSSL 3.x as `openssl`
   command -v brew >/dev/null && OPENSSL="$(brew --prefix openssl@3)/bin/openssl"
   "$OPENSSL" version   # must print "OpenSSL 3.x", never "LibreSSL"

   PFX_PW=$("$OPENSSL" rand -base64 24 | tr -d '/+=' | head -c 32)
   "$OPENSSL" req -x509 -nodes -newkey rsa:2048 \
     -keyout private.key -out public.crt -days 730 \
     -subj "/CN=erfana-github-ci"
   # AES (PBES2) encryption is MANDATORY. Without these three flags openssl
   # writes a legacy RC2/3DES PKCS#12 container, which the CI runner's
   # OpenSSL 3.x and @azure/identity both reject — the Windows leg dies at
   # "Decode Azure signing certificate to PFX file" with "Decoded file is not
   # a valid PKCS#12 envelope or password is wrong". Same flags as § B.3;
   # omitting them burned v0.16.2.
   "$OPENSSL" pkcs12 -export -out azure-signing.pfx \
     -inkey private.key -in public.crt \
     -passout "pass:$PFX_PW" \
     -keypbe AES-256-CBC -certpbe AES-256-CBC -macalg sha256

   # Verify it loads WITHOUT -legacy under OpenSSL 3.x — exactly what CI does.
   "$OPENSSL" pkcs12 -info -in azure-signing.pfx -noout -passin "pass:$PFX_PW"
   ```

   This applies to **both** install paths in step 1. A legacy PFX produced under
   Windows/winget and one produced under macOS/brew fail in CI identically; macOS
   is merely the more dangerous of the two, because LibreSSL reads legacy
   containers transparently, so a local `MAC verified OK` proves nothing about CI
   compatibility. See § B.3 for the full rationale and the OpenSSL 3.x check.
4. Upload public cert (preserves any other credentials on the app reg via `--append`). `$APP_ID` is set here rather than inherited from § B.1 — this procedure assumes a clean machine with nothing carried over:
   ```bash
   # erfana-github-ci. Re-read it instead of trusting this literal if it ever drifts:
   #   az ad app list --display-name erfana-github-ci --query "[].appId" -o tsv
   APP_ID=45f70db0-2163-4ac6-80b6-1580d7c45b00   # verified live 2026-08-07

   az ad app credential reset --id "$APP_ID" --cert "@public.crt" --append --years 2
   ```
5. Replace GitHub Secrets — **both, atomically, in the same sitting**:
   ```bash
   openssl base64 -A -in azure-signing.pfx | gh secret set AZURE_CLIENT_CERTIFICATE_BASE64 --repo qodeca/erfana
   printf '%s' "$PFX_PW" | gh secret set AZURE_CLIENT_CERTIFICATE_PASSWORD --repo qodeca/erfana
   ```

   `AZURE_CLIENT_CERTIFICATE_BASE64` and `AZURE_CLIENT_CERTIFICATE_PASSWORD` are a
   **matched pair**. Refreshing the PFX and updating only one of the two produces a
   secret set that passes the runner's size gate but fails the PKCS#12 envelope
   check with `Decoded file is not a valid PKCS#12 envelope or password is wrong`
   — the tag is burned and you bump to the next patch. This is exactly what
   happened on **v0.16.1**; the full diagnosis, including how to tell a
   password mismatch apart from a corrupted base64 payload, is in
   [`docs/release-incidents/v0.16.1-attempt-1.md`](../release-incidents/v0.16.1-attempt-1.md).
   Note that `gh secret set` from a file retains trailing CR/LF, so always pipe the
   password with `printf '%s'` — never `echo`.
6. Store the new PFX + password in 1Password (NOT on disk — see § Secret hygiene below).
7. Dispatch a dry-run release to confirm signing still works.
8. Once confirmed, remove the OLD certificate credential entry from the app registration via Portal or `az ad app credential delete` (otherwise both old + new accept tokens for the next 2 years until expiry).

The cert is short-lived (2 years) so this DR path is straightforward — the procedure above takes ~15 minutes on a clean machine.

#### B.3 Secret hygiene — Azure cert PFX + password

- **Storage:** the PFX and its password live ONLY in 1Password (or equivalent password manager). They are NEVER on disk for longer than the seconds it takes to base64-encode and `gh secret set`.
- **Anti-pattern (do NOT use):** `~/Documents/erfana-signing-backup/` or any path under `~/Documents`, `~/Downloads`, OneDrive-synced folders, iCloud Drive, or any cloud-synced location. OneDrive auto-syncs and the PFX would land in Microsoft's cloud + version history; even after deletion the OneDrive Recycle Bin retains it for 30+ days.
- **Migration of any existing on-disk PFX backup:** copy to 1Password as a secure-note attachment named "Erfana Azure signing cert (expires <YYYY-MM-DD>)", verify the entry, then securely delete the on-disk copy (`sdelete` on Windows, `shred` on POSIX). Inspect OneDrive Recycle Bin and version history; purge any cloud copies.
- **Encryption algorithm — must be AES (PBES2), not legacy:** when (re-)exporting the PFX, force modern PKCS#12 encryption. The CI runner's OpenSSL 3.x and `@azure/identity` (Node) **reject** legacy PKCS#12 algorithms (`pbeWithSHA1And40BitRC2-CBC`, `3DES`) — a legacy PFX fails the decode step with `Decoded file is not a valid PKCS#12 envelope or password is wrong` even when the secret pair is correct. macOS LibreSSL reads legacy PFXs transparently, so a local `MAC verified OK` does **not** prove CI compatibility. Export and verify with OpenSSL 3.x — on macOS that means the keg-only Homebrew build, not the `openssl` on the default PATH (see § B.2 for why):
  ```bash
  OPENSSL=openssl
  command -v brew >/dev/null && OPENSSL="$(brew --prefix openssl@3)/bin/openssl"

  "$OPENSSL" pkcs12 -export -inkey azure-private.key -in azure-public.crt \
    -out azure-signing.pfx -passout env:PFXPW \
    -keypbe AES-256-CBC -certpbe AES-256-CBC -macalg sha256
  # Verify it loads WITHOUT -legacy (this is exactly what CI does):
  "$OPENSSL" pkcs12 -info -in azure-signing.pfx -noout -password env:PFXPW
  ```
  Re-exporting only changes the container encryption — the cert identity and validity are unchanged, so app-registration trust and expiry are unaffected. First burned: v0.16.2 ([`docs/release-incidents/v0.16.2-attempt-1.md`](../release-incidents/v0.16.2-attempt-1.md)).
- **Rotation reminder:** add a calendar entry 60 days before the cert's expiry date — see the rotation calendar table above.

### C. Minisign key compromise

1. Immediately publish the successor pubkey alongside a revocation notice in `docs/security.md` and pinned in the repo README.
2. Cut a **fresh patch release** signed with the successor key rather than re-signing an existing one. Do not upload a versioned extra signature alongside the existing one: assets are never edited in place (see § Failure recovery), and the asset set is a fixed four (`EXPECTED_ASSETS=4` — see § Artifact set coupling). Note that nothing hard-fails on a fifth asset: §0.4's count check is a floor, not an equality test, and Phase 4 only surfaces the count to the operator — an extra signature would ship unnoticed, which is exactly why the convention is enforced by hand here. Both keys stay published in `docs/release-pubkey.txt`, so signatures made before the rotation keep verifying.
3. Verify the old key has not been used to sign any unknown artifacts.

### D. Signed malware published (supply-chain attack)

This is A + C simultaneously. Trigger both. Additionally: open an urgent advisory on the repo; if end users are affected, coordinate a CVE within 72 hours.

## Relationship to other workstreams

- **#166** (Windows Phase 5 — distribution hygiene): this work supersedes the Windows signing + `example.com` updater-URL elements. Once this lands, narrow #166 to NSIS UX tweaks (`oneClick`, `perMachine`) or close it.
- **#165** (Phase 4 whisper): shipped in v0.9.4. Its minisign dual-pubkey trust chain is a pattern reference, not a shared keypair.
- **`whisper-binaries.yml`**: template for keychain setup, minisign signing, and signed-artifact upload. We mine it; we do not reuse its signing key.

## Branch protection (Phase I — done 2026-04-25)

Phase I configuration was applied after dry-run `24925269258` validated all 5 jobs (`prepare`, `build_mac`, `build_win`, `finalize`, `cleanup`) end-to-end on the new pipeline. That run record is no longer retrievable through the Actions API, so the reference is kept as a plain identifier.

**`main` branch protection** (read it with `gh api repos/qodeca/erfana/branches/main/protection` — the bare API URL is not linked because it returns `401` to an unauthenticated browser):

- Required status checks (strict mode — branch must be up to date before merge), read live from the API on **2026-08-23**: `Lint`, `Typecheck`, `Unit tests`, `Build`, `License compliance`, `Secret scan`, `Coverage`. Seven checks.
  - `Secret scan` and `Coverage` are **app-pinned** (both `app_id: 15368`); the other five accept any app (`app_id: null`). This matters when editing the set — see the traps under § Deliberate exclusion below.
  - `npm audit signatures` and `Release readiness guards` are **not** required checks, despite earlier revisions of this document claiming they were. Both jobs still run on every push via `checks.yml`; they simply do not gate merges to `main`. `Windows checks` runs at night and is not required to merge, but a release needs it green.
- **No PR review requirement** (`required_pull_request_reviews: null`) — direct push to `main` is the intended solo-developer workflow. The release skill verifies this at Phase 0.4.5 and aborts if the rule is reinstated.
  - **Direct push still is not unconditional.** Required status checks are enforced on *push*, not only on merge, and they must already have **completed successfully for that exact commit SHA**. Pushing a brand-new commit straight to `main` is therefore rejected — `remote: error: GH006: Protected branch update failed for refs/heads/main` / `7 of 7 required status checks have not succeeded` — because no run has produced those checks for the SHA yet (observed twice during the v0.20.0 release). The working sequence is **develop-first**: push the commit to `develop`, wait for that SHA's `checks.yml` run to reach `completed`/`success`, then push the same SHA to `main`, which now passes instantly.
    ```bash
    git push origin main:develop                     # same commit, lands on develop
    SHA=$(git rev-parse HEAD)
    gh run list --branch develop --limit 10 \
      --json name,status,conclusion,headSha \
      --jq "[.[] | select(.headSha==\"$SHA\")] | .[] | \"\(.name): \(.status) \(.conclusion)\""
    # poll until both Quality Checks and Secret Scan read completed/success, then:
    git push origin main
    ```
    Waiting for the **run** (not just the seven check contexts) also avoids the tag-side race in the Failure-recovery table below, where `prepare` reports `No green checks.yml run for <sha>`.
- `enforce_admins: true` — administrators included.
- `allow_force_pushes: false`, `allow_deletions: false`.
- `required_conversation_resolution: false` — **not** enforced. With no PR flow there are no review conversations to resolve, so the setting is off.

> **Solo-dev calibration history (all on 2026-04-25):** Phase I initially shipped with `required_approving_review_count: 1`. That was reduced to `0` during v0.9.5 release prep because GitHub blocks self-approval and Copilot reviews are always `COMMENTED`, never `APPROVED`. After the v0.9.5 release actually shipped via PR #190, the friction was real — every release would re-pay the same PR detour — so `required_pull_request_reviews` was removed entirely the same day:
>
> ```bash
> gh api -X DELETE repos/qodeca/erfana/branches/main/protection/required_pull_request_reviews
> ```
>
> If a second developer joins the team, restore the rule and update the release skill's Phase 0.4.5 check to allow PR mode:
>
> ```bash
> gh api -X PATCH repos/qodeca/erfana/branches/main/protection \
>   -F 'required_pull_request_reviews[required_approving_review_count]=1' \
>   -F 'required_pull_request_reviews[dismiss_stale_reviews]=true'
> ```
>
> All other Phase I gates — signed-tag ruleset, the 7 required status checks, `enforce_admins=true`, no force pushes, no deletions — remain intact throughout. Conversation resolution is **not** among them: `required_conversation_resolution` is `false`.

**Protected tag rulesets.** Two are active, both with `bypass_actors: []` (no exceptions), verified live on 2026-08-07:

| id | Name | Tag pattern | Rules |
|---|---|---|---|
| [`17762300`](https://github.com/qodeca/erfana/rules/17762300) | Protected release tags (v*.*.*) | `refs/tags/v*.*.*` | `deletion` blocked, `non_fast_forward` blocked, `required_signatures` enforced (SSH or GPG signed tags only) |
| [`17762301`](https://github.com/qodeca/erfana/rules/17762301) | protect-whisper-build-tags | `refs/tags/whisper-build-*` | `deletion` blocked, `non_fast_forward` blocked (no signature requirement — these tags are cut by `whisper-binaries.yml`, not by an operator) |

Both rulesets were created on 2026-06-16, the day the repository was made public. The single ruleset id cited by earlier revisions of this document predates that and no longer resolves — always read ids from `gh api repos/qodeca/erfana/rulesets` rather than trusting a pasted one.

**`develop` branch protection** (added in PR #136): the same seven required checks in strict mode, plus `E2E (Linux, xvfb)` since owner decision 58, `enforce_admins: false`, no review requirement. `develop` is also the repository's default branch since then. Because administrators are not enforced, the develop-first push above is not blocked by it; read it with `gh api repos/qodeca/erfana/branches/develop/protection`.

### Deliberate exclusion: the macOS `e2e` job

No macOS e2e run is in the required-checks list, because none runs on CI: that workflow was removed on 31 December 2026 ([docs/ci.md § Visual regression on CI](../ci.md#visual-regression-on-ci)). Run the suite on a Mac by hand.

To add it back once stable, use a **read-then-append** PATCH that round-trips the live set. Do not hand-write the list.

```bash
# Documentation only — read the traps below before running this.
gh api repos/qodeca/erfana/branches/main/protection/required_status_checks \
  | jq '{strict: .strict, checks: (.checks + [{context: "e2e", app_id: null}] | unique_by(.context))}' \
  | gh api -X PATCH repos/qodeca/erfana/branches/main/protection/required_status_checks --input -
```

Traps this form exists to avoid:

- **`--input -` defaults to POST.** `gh api` only switches verb when you say so, so `-X PATCH` is mandatory. Omit it and you are issuing a POST against a PATCH-only endpoint.
- **Round-trip `checks`, never `contexts`.** The flat `contexts[]` array is the deprecated representation. PATCHing it resets every entry's `app_id` to `null` — and **two** contexts are app-pinned to `app_id: 15368` (`Secret scan` and `Coverage`), so a `contexts` PATCH would silently un-pin both and let a status from any GitHub App satisfy those gates.
- **Never send both keys.** `checks` and `contexts` in the same payload is a `422`.
- **Echo `strict` back explicitly.** A PATCH that omits `strict` does not preserve it; losing it turns off "branch must be up to date before merge".
- **The context string is the check-run name, not the workflow name.** For `checks.yml` the check runs have the names of its jobs (`Lint`, `Typecheck`), while the workflow's display name is `Quality Checks`. Requiring `Quality Checks` would wait forever on a status that is never reported.
- **Hardcoded lists rot.** The snippet this replaced pinned six contexts: two that were never actually required (`npm audit signatures`, `Release readiness guards`) and, by omission, it would have deleted the three that are (`License compliance`, `Secret scan`, `Coverage`).

Rationale (kept for archaeology): flipping branch protection before the new `checks.yml` guards landed green on `develop` would have green-locked the repo. The dry-run gate above served as that validation.
