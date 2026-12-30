# Troubleshooting and rollback procedures

## CI failure signatures

This is the canonical cookbook for `release.yml` failures. Each row below is a real failure mode. Rows 1–10 come from the v0.9.5 bring-up (≥15 dry-run cycles, runs 24897481170 → 24908659275); later rows name their own first-seen run.

**Each row carries a typed `regex` field** — a single-line `grep -E -i`-compatible pattern that uniquely identifies the failure. The `release-failure-analyzer` agent extracts these by parsing lines starting with `- **Regex:**` and matches them (case-insensitive) against the failed-step log. Operators reading the cookbook by hand can also `grep -E -i` for the regex against a downloaded log.

**Format invariants** (DO NOT break — the analyzer parser depends on them):
- Each row begins with `### Row N: <short title>`.
- Each row has exactly these fields, each on its own line, in this order: `**Regex:**`, `**Human-readable symptom:**`, `**Root cause:**`, `**Fix:**`, `**Platform:**`, `**First seen:**`.
- The `**Regex:**` value is a single-line `grep -E -i` regex wrapped in backticks. Special chars (`(`, `)`, `.`, `[`, `]`, `|`) must be escaped per POSIX ERE semantics. Anchors are optional.
- Adding a new row: copy the template at the end of this section.

### Row 1: Private-repo provenance billing gate

- **Regex:** `actions/attest-build-provenance.+(403|billing|enterprise)`
- **Human-readable symptom:** `actions/attest-build-provenance` step fails with HTTP 403 / billing-gate error.
- **Root cause:** At the time (v0.9.5 bring-up) `qodeca/erfana` was a private repo, and GitHub gates `actions/attest-build-provenance` to Enterprise Cloud for private repos. **That constraint is gone** — the repo has been public since 2026-06-16 — so this row is historical: attestations stay off by choice, not by plan restriction, and re-enabling them is a deliberate `release.yml` change (see `docs/build/release.md`). The row is kept because the regex still classifies the log signature if an attest step is ever re-added and fails.
- **Fix:** Removed all `attest-build-provenance` steps from `build_*.yml` and `release.yml` finalize. Authenticity now relies on minisign + per-platform OS signing.
- **Platform:** All
- **First seen:** run 24897481170

### Row 2: electron-builder rejects OIDC for Azure signing

- **Regex:** `Unable to find valid azure env configuration for signing`
- **Human-readable symptom:** Build fails at `WindowsSignAzureManager.initialize` even though `AZURE_FEDERATED_TOKEN_FILE` is set.
- **Root cause:** electron-builder 26.8.1's `WindowsSignAzureManager.initialize()` hard-rejects `AZURE_FEDERATED_TOKEN_FILE` (OIDC). Its pre-flight validator only accepts `AZURE_CLIENT_SECRET`, `AZURE_CLIENT_CERTIFICATE_PATH`, or `AZURE_USERNAME`+`AZURE_PASSWORD`.
- **Fix:** Switch from OIDC federation to X.509 cert auth: generate a 2-yr self-signed RSA-2048 cert, upload the public via `az ad app credential reset --append`, store the PFX as `AZURE_CLIENT_CERTIFICATE_BASE64` GitHub Secret + password as `AZURE_CLIENT_CERTIFICATE_PASSWORD`. Workflow decodes PFX to disk, sets `AZURE_CLIENT_CERTIFICATE_PATH`.
- **Platform:** Windows
- **First seen:** run 24902364788

### Row 3: Literal ${env.X} in signtool metadata

- **Regex:** `System\.UriFormatException.+Invalid URI`
- **Human-readable symptom:** Build fails at `Azure.CodeSigning.Dlib.Core.DigestSigner..ctor` with `System.UriFormatException: Invalid URI: The format of the URI could not be determined`.
- **Root cause:** electron-builder's macro expander (`util/macroExpander.ts`) is **not** applied to `azureSignOptions` — only to pattern fields like `artifactName`. The literal string `${env.AZURE_SIGNING_ENDPOINT}` reaches `Invoke-TrustedSigning` and gets written into metadata.json, where the .NET `System.Uri` constructor blows up trying to parse it.
- **Fix:** Inject all 4 azureSignOptions fields via CLI overrides: `--config.win.azureSignOptions.endpoint=$AZURE_SIGNING_ENDPOINT --config.win.azureSignOptions.publisherName=$AZURE_PUBLISHER_NAME --config.win.azureSignOptions.codeSigningAccountName=$AZURE_SIGNING_ACCOUNT_NAME --config.win.azureSignOptions.certificateProfileName=$AZURE_CERT_PROFILE_NAME`. Leave placeholder strings in `electron-builder.yml` to satisfy schema validation.
- **Platform:** Windows
- **First seen:** run 24905939428

### Row 4: Schema validator demands non-empty azureSignOptions

- **Regex:** `(configuration\.win\.azureSignOptions|win\.azureSignOptions).+(misses the property|required)`
- **Human-readable symptom:** `configuration.win.azureSignOptions misses the property 'publisherName'` — fires even on the macOS leg that doesn't actually call signtool.
- **Root cause:** electron-builder's JSON schema validator runs on **every** platform leg, not just `--win`. An empty `azureSignOptions: {}` fails the required-fields check before the build leg even starts.
- **Fix:** Replace empty object with valid placeholder strings in YAML so the schema passes; CLI `--config` overrides supply real values at runtime. Use `endpoint: https://placeholder.invalid/` (RFC 6761 reserved TLD) so misconfigured local builds fail fast at DNS instead of probing a third-party-registrable domain.
- **Platform:** All (schema validation cross-cuts)
- **First seen:** run 24907205976

### Row 5: resign.js destroys Developer ID helper signatures

- **Regex:** `(binary not signed with .+Developer ID|no secure timestamp|hardened runtime not enabled).+Helper`
- **Human-readable symptom:** macOS notarization rejects with helper-binary errors ("binary not signed with Developer ID", "no secure timestamp", "hardened runtime not enabled") on `Erfana Helper (GPU)` or similar bundled binaries.
- **Root cause:** `scripts/resign.js`'s `codesign -dv` probe-based safety check was unreliable in electron-builder's `afterSign` hook timing. The ad-hoc fallback ran during a Developer ID build and overwrote helper signatures with mismatched ad-hoc identity.
- **Fix:** Make `resign.js` an unconditional no-op when ANY of these env vars signals real-identity signing: `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_KEY_PATH`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `CSC_LINK`, `CSC_KEYCHAIN`, `CSC_KEY_PASSWORD`, `CSC_IDENTITY_AUTO_DISCOVERY=true`, `CSC_NAME` (and not equal to `-`).
- **Platform:** macOS
- **First seen:** run 24902364788

### Row 6: notarytool exits 0 on rejection

- **Regex:** `(Could not find base64 encoded ticket|stapler.+(failed|cannot)).+attempt`
- **Human-readable symptom:** `xcrun stapler staple` fails with "Could not find base64 encoded ticket" after `notarytool submit --wait` appeared to succeed.
- **Root cause:** `notarytool submit --wait` ALWAYS exits 0 after the wait completes — `Accepted`, `Invalid`, and `Rejected` all return zero. Without parsing the JSON `.status`, a rejection looks like a success, and the staple step then has no ticket to attach.
- **Fix:** After `notarytool submit ... --wait --output-format json 2>/dev/null`, prefilter the output with `sed -n '/^{/,/^}/p'` (in case of stderr-mix), then parse the JSON for `id` + `status`. If `status != "Accepted"`, fetch the verbose rejection log via `xcrun notarytool log "$id" --apple-id ... --password ... --team-id ...` and fail the step.
- **Platform:** macOS
- **First seen:** run 24899150984

### Row 7: spctl rejects DMG with "no usable signature"

- **Regex:** `\.dmg.+(rejected|source=no usable signature)`
- **Human-readable symptom:** `spctl` rejects a notarized + stapled DMG with `source=no usable signature`, even though `xcrun stapler validate` succeeds on the same file.
- **Root cause:** `spctl -t install` is for `.pkg` installer packages only — on a `.dmg` it returns "no usable signature" even when the DMG has a valid stapled notarization ticket. `-t open --context context:primary-signature` (Apple DTS-recommended for DMGs) also fails because electron-builder doesn't codesign the DMG container itself, only the `.app` bundles inside.
- **Fix:** Drop spctl entirely for DMGs. Rely on `codesign --verify --deep --strict --verbose=2` on every `Erfana.app` (proves bundle + helper signatures intact) plus `xcrun stapler validate` on every DMG (proves the notarization ticket is attached). Apple's DTS guidance ([thread/128683](https://developer.apple.com/forums/thread/128683)): "spctl is a poor way to check for that. Use codesign with --check-notarization."
- **Platform:** macOS
- **First seen:** run 24905939428

### Row 8: stapler doesn't work on ZIP

- **Regex:** `Stapler is incapable of working with ZIP`
- **Human-readable symptom:** `xcrun stapler validate <zip>` exits 66 with "Stapler is incapable of working with ZIP archive files".
- **Root cause:** ZIP container has no extended-attribute storage for the notarization ticket — the ticket lives inside the `.app` bundle that gets zipped. `xcrun stapler validate <zip>` always fails by design.
- **Fix:** Drop `xcrun stapler validate` for `*.zip`. The contained `.app` is already codesign-verified by the verify step, and electron-builder staples the ticket onto the `.app` BEFORE creating the ZIP, so end users get the ticket preserved when they unzip.
- **Platform:** macOS
- **First seen:** run 24907349273

### Row 9: CR/LF in GitHub Secret breaks downstream URL parsing

- **Regex:** `AZURE_SIGNING_ENDPOINT.+set\([0-9]+\).+(UriFormatException|Invalid URI|System\.Uri)`
- **Human-readable symptom:** Sign-related env vars all show `set(N)` in the structural diagnostic, yet the signing step still fails with URI parse errors at `Azure.CodeSigning.Dlib`.
- **Root cause:** `gh secret set <file>` retains trailing `\r\n` from the source file. The URL flows through CI as `https://…/\r\n` and breaks downstream URI parsing in metadata.json. (Note: this was a red herring on the v0.9.5 bring-up — the real cause was Row 3 — but the defensive trim is cheap insurance.)
- **Fix:** (a) Re-set sign secrets via `printf '%s' '<value>' | gh secret set <NAME>` (no trailing newline). (b) Add a defensive normalize step in `build_win.yml` before the build call: `clean=$(printf '%s' "$AZURE_SIGNING_ENDPOINT" | tr -d '\r\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')`. (c) Assert `https://` prefix and non-empty before electron-builder runs.
- **Platform:** Windows
- **First seen:** run 24905939428

### Row 10: Concurrency queue traps iteration

- **Regex:** `(workflow_dispatch|run).+(pending|queued).+(release|stuck|waiting)`
- **Human-readable symptom:** Newly dispatched dry-run sits in `pending` for ~25 min while a stuck previous run finishes.
- **Root cause:** `release.yml` declares `concurrency.cancel-in-progress: false` (intentional — never cancel a near-complete signed build). Queued runs go FIFO. When iterating on a workflow fix, the next dispatch waits behind the prior run.
- **Fix:** When iterating: `gh run cancel <ID>` on the stuck head run **explicitly** to drain the queue. Do NOT change to `cancel-in-progress: true` — it would auto-cancel mid-signing on a real release.
- **Platform:** All
- **First seen:** run 24905191415

### Row 11: PKCS#12 envelope invalid or password mismatch

- **Regex:** `Decoded file is not a valid PKCS#12 envelope or password is wrong`
- **Human-readable symptom:** The "Decode Azure signing certificate to PFX file" step fails immediately after the base64 decode with `##[error]Decoded file is not a valid PKCS#12 envelope or password is wrong`. The size gate passed (binary is non-empty), but `openssl pkcs12 -info` exits non-zero.
- **Root cause:** TWO distinct causes share this signature (the size gate passes — binary is non-empty — so this is not the CR/LF truncation from Row 9):
  - **(1) Secret pair mismatch** (first seen v0.16.1): `AZURE_CLIENT_CERTIFICATE_BASE64` and `AZURE_CLIENT_CERTIFICATE_PASSWORD` don't match. Either (a) the PFX was regenerated with a new password and only one secret was updated, or (b) the base64 encodes the wrong file (a CA cert or CSR, not the PFX).
  - **(2) Legacy-encrypted PFX** (first seen v0.16.2): the PFX uses legacy PKCS#12 algorithms (`pbeWithSHA1And40BitRC2-CBC`, `3DES`). The CI runner's **OpenSSL 3.x** (and `@azure/identity`/Node) reject these by default; macOS **LibreSSL reads them transparently**, so the secret pair verifies `MAC verified OK` locally yet still fails in CI. See `docs/release-incidents/v0.16.2-attempt-1.md`.
- **Fix:** (1) On the signing workstation, locate the matching PFX + password (see `docs/build/release.md § B.3 Secret hygiene — Azure cert PFX + password`). (2) Verify with **OpenSSL 3.x specifically** (not LibreSSL/macOS `/usr/bin/openssl`, which masks the legacy issue): `openssl pkcs12 -info -in signing.pfx -noout -password env:PFXPW` must load **without `-legacy`**. If it only loads with `-legacy`, re-export as AES per § B.3 (`-keypbe AES-256-CBC -certpbe AES-256-CBC -macalg sha256`). (3) Re-upload BOTH secrets atomically: `base64 -i signing.pfx | tr -d '\n' | gh secret set AZURE_CLIENT_CERTIFICATE_BASE64 --repo qodeca/erfana` and `printf '%s' '<password>' | gh secret set AZURE_CLIENT_CERTIFICATE_PASSWORD --repo qodeca/erfana`. (4) Bump to the next patch version (the failed tag is burned) and re-invoke the releasing-erfana skill from Phase 0.
- **Platform:** Windows
- **First seen:** run 27699667579 (cause 1); run 27716374257 (cause 2, legacy PFX)

### Row 12: `prepare` fails on "No green checks.yml run for <sha>"

- **Regex:** `No green checks\.yml run for [0-9a-f]{7,40}`
- **Human-readable symptom:** `Prepare draft` fails within seconds of the tag push, before any build leg starts. `Build macOS` / `Build Windows` / `Finalize draft` all show `skipped`; `Cleanup on failure` shows `failure` (by design — its last step is `exit 1`). CI is **not** red: `checks.yml` for the same SHA goes green a minute or two later.
- **Root cause:** A race, not a regression. `prepare`'s green-checks gate queries `actions/workflows/checks.yml/runs?head_sha=$SHA&status=success`, which matches only runs whose **workflow run** has reached `completed`.

  `checks.yml` has 9 jobs, of which 6 are branch-protection required contexts (`Lint`, `Typecheck`, `Unit tests`, `Build`, `Coverage`, `License compliance`; the seventh required check, `Secret scan`, comes from `secret-scan.yml`). `Lint` runs three steps — `npm run lint`, `npm run lint:css` and `npm run design -- --check` — because branch protection matches the job name, so splitting them into their own jobs would make them advisory. The three advisory jobs — `windows-checks` on windows-latest, `audit-signatures`, `release-guards` — keep the run `in_progress` for roughly 2–3 minutes after the required ones report green.

  An operator who waits on the required *check-runs* (the correct gate for pushing to protected `main`) and then tags immediately lands inside that window. Pushing through develop → main → tag in quick succession also fires three separate `checks.yml` runs for the same SHA, none of which has finished yet.

  **Second cause – an advisory job failed.** If every `checks.yml` run for the SHA has *finished* with conclusion `failure` only in an advisory job (usually `windows-checks` on a flake listed in `docs/windows/known-flakes.md`), the required checks are green but no run will ever match `status=success`, so waiting never ends. Check with `gh run list --workflow checks.yml --commit $SHA --json databaseId,conclusion`. Seen on the v0.24.1 develop-first run `42364203255` (`docs/build/release.md` § Lessons from v0.24.1).
- **Fix:** Do **not** delete the tag — the `v*.*.*` ruleset forbids tag deletion (`push declined due to repository rule violations`), and the tag is not burned (nothing built, signed, or drafted). Wait until `gh api "repos/qodeca/erfana/actions/workflows/checks.yml/runs?head_sha=$SHA&status=success" --jq .total_count` returns ≥ 1, then `gh run rerun <run-id>` on the same run. For the second cause, first run `gh run rerun <checks-run-id> --failed` and wait for that run to go green, then rerun the release run the same way. Prevention: before Phase 2 tags, poll that same `total_count` query rather than `commits/$SHA/check-runs` filtered to the required check names.
- **Platform:** All
- **First seen:** run 31264941055 (v0.17.0 attempt 1) — see `docs/release-incidents/v0.17.0-attempt-1.md`

### Row 13: Apple developer agreement missing or expired

- **Regex:** `HTTP status code: 403\. A required agreement is missing or has expired`
- **Human-readable symptom:** `Build macOS` fails at notarization with `⨯ Failed to notarize via notarytool. Failed with unexpected result: Error: HTTP status code: 403. A required agreement is missing or has expired.` The app was already packaged and code-signed; `Build Windows` can still pass.
- **Root cause:** Not a code or secrets problem. Apple has published a new Apple Developer Program License Agreement (or a paid-apps agreement lapsed) and the team's Account Holder has not accepted it, so Apple's notary service refuses every submission from that team. Credentials stay valid; every release attempt fails the same way until the agreement is accepted.
- **Fix:** The Apple Developer team's **Account Holder** signs in at developer.apple.com/account (and App Store Connect → Business, if it lists a pending agreement) and accepts the new agreement. Nothing in the repo changes. Re-run the macOS leg (`gh run rerun <run-id> --failed`) or, for a dry-run, dispatch `release.yml` again. Prevention: run a `release.yml` dry-run (`gh workflow run release.yml --ref main -f dry-run=true`) before tagging, so the 403 shows up before a tag is spent.
- **Platform:** macOS
- **First seen:** run 39144882739 (v0.21.0 pre-release dry-run, 2026-10-18)

### Row 14: `electron-vite build` runs out of JavaScript heap

- **Regex:** `Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory`
- **Human-readable symptom:** A build leg fails in "Bundle sources (electron-vite)" with a V8 `FATAL ERROR` ending in `JavaScript heap out of memory`, then `Abort trap: 6` and `Process completed with exit code 134`. Nothing was signed or notarized yet; the other leg can still pass.
- **Root cause:** The renderer bundle (about 12 MB in v0.23.0) needs more than Node's default heap on a hosted runner, which is sized from the runner's memory. The same commit can pass on one run and fail on the next, because a bare `node-version: 24` resolves to whichever patch the runner image caches. Reproduced locally: `NODE_OPTIONS=--max-old-space-size=2048 npx electron-vite build` exits 134, 3072 and 4096 exit 0.
- **Fix:** The bundle step in `build_mac.yml` and `build_win.yml` sets `NODE_OPTIONS: --max-old-space-size=4096`, and both legs pin an exact Node patch. If it returns, raise the heap further (the macOS arm64 runner has 7 GB) and look at why the bundle grew. The tag is burned: bump the patch.
- **Platform:** macOS (the Windows leg uses the same step)
- **First seen:** run 40669617826 (v0.23.0 tag run, 2026-10-28)

### Row 15: Signing secrets arrive empty

- **Regex:** `Decoded PFX is implausibly small \(0 bytes\)`
- **Human-readable symptom:** Both build legs fail before any build: Windows in "Decode Azure signing certificate to PFX file", macOS in "Import Developer ID cert into ephemeral keychain". The log shows `AZURE_CLIENT_ID:` with nothing after it instead of `***`.
- **Root cause:** The keys are not lost. The workflow reads them from a place where they are not. A called workflow gets an empty value, with no error, for a repository secret that `release.yml` does not pass.
- **Fix:** Compare `docs/build/release.md` § Where the signing keys are with the `secrets:` blocks of the `build_mac` and `build_win` jobs in `release.yml`. Each block must name every secret its workflow declares.
- **Platform:** All
- **First seen:** dry run 52803000521

## Operator-side failures (not `release.yml`)

These happen on the operator's machine or against the REST API, so no CI log carries them and the analyzer never matches them. They are kept here because they stop a release just as hard.

### `git push origin main` rejected with `GH006`

- **Symptom:** `remote: error: GH006: Protected branch update failed for refs/heads/main` followed by `7 of 7 required status checks have not succeeded`. Nothing is wrong with the commit; it is signed, the tree is clean and `main` is not behind.
- **Root cause:** required status checks on `main` are enforced on **push**, not only on merge, and they must already have reached `completed`/`success` **for that exact SHA**. A brand-new release-prep commit has no runs yet, so the push is refused. This is the push-side half of the same timing problem as Row 12 above (the tag-side half).
- **Fix:** land the same SHA on `develop` first, let it earn its checks, then push `main`:
  ```bash
  git push origin main:develop
  SHA=$(git rev-parse HEAD)
  # poll until both runs for this SHA read completed/success
  gh run list --branch develop --limit 10 --json name,status,conclusion,headSha \
    --jq "[.[] | select(.headSha==\"$SHA\")] | .[] | \"\(.name): \(.status) \(.conclusion)\""
  git push origin main
  ```
  Waiting on the **runs** (not on the seven check contexts) also clears Row 12 before Phase 2 tags. Keeping `develop` on the same SHA is a side benefit, not a detour: release-prep commits would otherwise live only on `main`.
- **First seen:** v0.20.0 release prep, twice (the version-bump commit and the release-notes commit).

### Approving `production-signing` returns HTTP 422 `not an integer`

- **Symptom:** `gh api -X POST repos/qodeca/erfana/actions/runs/<id>/pending_deployments -f state=approved -f comment=… -F "environment_ids[]=<id>"` fails with `422 Invalid request. For 'items', "<id>" is not an integer`.
- **Root cause:** `environment_ids` is a JSON array of integers. `-f`/`-F` can only send scalars and form fields, so the array arrives as a string.
- **Fix:** send the body as JSON: `printf '{"environment_ids":[%s],"state":"approved","comment":"release approved"}' "$ENV_ID" | gh api -X POST repos/qodeca/erfana/actions/runs/$RUN_ID/pending_deployments --input -`. A missing `comment` also returns 422, with a different message. The Actions UI route ("Review deployments") is unaffected.
- **First seen:** v0.20.0 release, run 35058594403.

### Adding a new row (template)

Copy this template, fill in each field, and insert at the end of the row list. Do not skip fields — the analyzer parser depends on every row having all six.

```markdown
### Row N: <short title — what fails>

- **Regex:** `<grep -E -i regex; escape special chars per POSIX ERE>`
- **Human-readable symptom:** <one or two sentences of what the operator sees>
- **Root cause:** <why it happens; cite source code or vendor docs if applicable>
- **Fix:** <exact recipe — env vars / config snippets / commands>
- **Platform:** <Linux | macOS | Windows | All>
- **First seen:** run <run-id> (or `<commit-hash>` if pre-CI debug)
```

### Diagnostic habits worth codifying

The fastest lessons from the v0.9.5 bring-up. Skill operators should adopt these reflexes:

- **For Windows signing failures, grep the literal `pwsh.exe -Command Invoke-TrustedSigning` invocation in the failed-step log.** That is the ground truth of what `Invoke-TrustedSigning` actually saw. Rows 3 and 9 above hid for ≥3 cycles because the workflow's diagnostic step printed env-var byte-lengths but never the command being executed. If you see literal `${env.X}` placeholders in the command, electron-builder's macro expander didn't run on that field — use a CLI `--config` override instead.
- **For macOS notarization "rejected" mysteries, always pull `xcrun notarytool log <id>` before any other action.** It's the only authoritative source for *why* Apple rejected. Row 5 was misdiagnosed for ~2 cycles before the rejection log was actually read.
- **electron-builder's macro expander (`util/macroExpander.ts`) only runs on pattern fields** (`artifactName`, dmg internals). Anything else (`azureSignOptions`, `mac.entitlements`, etc.) takes the YAML value verbatim. When you need env-driven config there, use CLI `--config.path.to.field=$VAR`.
- **macOS Sequoia+ rejects mismatched ad-hoc signatures across `@rpath`-loaded helpers.** Any post-electron-builder signing pass on macOS must be guarded by an env-var probe, not a `codesign -dv` check (the probe was unreliable in `afterSign` hook timing).
- **GitHub Actions `macos-latest` is 10× billing.** A single mac dry-run is ~$0.80 against the included minutes; two parallel macOS runs (e.g., a queued canary + a freshly dispatched fix run) burn $1.60 with overlap. Cancel one before dispatching the next.
- **The dry-run mode (`workflow_dispatch -f dry-run=true`) skips `gh release upload` but still signs + notarizes.** Use it to validate workflow changes without burning a tag. Real releases consume real Apple notary minutes; dry-runs do too, but you don't need to bump the patch on failure.

### How to use this cookbook

1. CI just failed — open the failed-step log via `gh run view <ID> --log-failed`.
2. For each row above, run `grep -E -i '<row-regex>'` against the log. Match → row found.
3. Read the matching row's **Root cause** and **Fix**.
4. Apply the fix (most are one-file YAML edits) and re-dispatch.
5. If no row matches, follow the diagnostic habits above. After the fix lands, **add a new row** using the template at the end of the row list so the next operator skips the discovery step.

---

## Other troubleshooting

### Build size too large (>300 MB)

Check the `files:` **allowlist** in `electron-builder.yml`. It must keep at least one non-negated pattern — a list of nothing but `!` exclusions is read by app-builder-lib as "no includes given" and packages the entire repository root into `Contents/Resources/app/` (issue #43):

```yaml
files:
  - 'out/**'
  - 'package.json'
  - '!**/{.env,.env.*,.npmrc}'
  - '!**/.vscode/**'
  - '!**/*.map'
  - '!node_modules/jsdom/**'
  # ...
```

Two guards should have caught it before you got here:

- `Guard - electron-builder packaging allowlist` in the `release-guards` job of `.github/workflows/checks.yml` — surfaces on every push (advisory; `release-guards` is not a branch-protection required check) if the list has no positive pattern, if a positive pattern starts with a wildcard, or if the `afterPack`/`afterSign` wiring is missing. The wiring and allowlist invariants are also enforced in the **required** Unit-tests job, via the `electron-builder.yml` binding test in `scripts/fuses.test.mjs` — that is the hard gate.
- `assertPackagedAppContents()` in `scripts/fuses.js` — runs last in `afterPack`, before signing, and refuses to continue if the packed `app/` tree holds anything outside `ALLOWED_APP_ENTRIES`. In a healthy build log, look for `✅ Packaged app contents verified`.

A build that grew without either firing is a real size regression (dependencies or the media binaries), not a packaging-config regression. Full mechanism: `docs/build/electron-builder.md` § `files` allowlist.

## Tests failing

```bash
# Run specific test suite for debugging
npm run test:renderer
npm run test:main
npm run test:preload
```

## TypeScript errors

```bash
# Check specific config
npm run typecheck:node
npm run typecheck:web
npm run typecheck:test:node   # main, preload and shared tests
npm run typecheck:test:web    # renderer tests
npm run typecheck:test:e2e    # Playwright specs
```

## Local signature verification

### Symptom: `git log --show-signature` reports "No signature" for an SSH-signed commit or tag

**Cause**: `gpg.format=ssh` is set, but `gpg.ssh.allowedSignersFile` is not configured. Git can sign with the SSH key, but cannot locally verify because it has no allowed-signers entry to map the public key to an identity. **Server-side verification (GitHub) succeeds regardless** — only `git log --show-signature` and `git verify-commit` are affected. Skill Phase 1.5 emits a WARN when this state is detected.

**Verify the commit really was signed** (independent of allowed-signers):

```bash
gh api repos/qodeca/erfana/commits/$(git rev-parse HEAD) --jq '.commit.verification'
# {"verified": true, "reason": "valid", ...}
```

**Fix** — write an allowed-signers file mapping your email to your SSH public key:

```bash
printf '%s namespaces="git" %s\n' \
  "$(git config --get user.email)" \
  "$(cat $(git config --get user.signingkey))" \
  > ~/.config/git/allowed_signers
git config --global gpg.ssh.allowedSignersFile ~/.config/git/allowed_signers
```

After this, `git log --show-signature` displays "Good signature" for both commits and tags signed with the configured SSH key.

## Rollback procedures

### If `release.yml` fails

The skill no longer builds locally — every binary is produced by `release.yml` on GitHub-hosted runners. There is no local `release/{version}/` directory to clean.

1. Read the `release-failure-analyzer` incident memo at `docs/release-incidents/v{version}-attempt-{N}.md`.
2. Match the failure signature against the cookbook above (Rows 1–14) using the typed regex field. Apply the matched fix verbatim.
3. If no row matches, follow the diagnostic habits and **add a new row** using the template — preserves the next operator's discovery cost.
4. Bump the patch version (`v{N}` is burned regardless of `release.yml` outcome) and re-invoke the skill from Phase 0.

### If a critical bug ships in a published release

1. Bump the patch version in `package.json` and append the hotfix entry to `docs/CHANGELOG.md`.
2. Re-invoke the skill — the new release becomes "latest" and update mechanisms route to it.
3. **Do not delete published releases.** Users may have download URLs cached; deletion breaks those. Leave the buggy release on GitHub as a historical record.
4. If the bug is a security vulnerability, also publish a GitHub Security Advisory referencing the affected version.

### If a draft (unpublished) release needs to be discarded

```bash
gh release delete "v${VERSION}" --yes --cleanup-tag=false
git tag -d "v${VERSION}"   # local only — see below
# Bump patch and re-invoke the skill from Phase 0.
```

Do **not** attempt `git push --delete origin "v${VERSION}"`. The `Protected release tags (v*.*.*)` ruleset carries a `deletion` rule with an empty `bypass_actors` list, so the push is rejected with `push declined due to repository rule violations` — for everyone, admins included. The remote tag stays.

That is harmless, because the tag is **burned regardless**: even after deleting a draft, the next attempt MUST use a fresh patch version. Re-using a tag that ever shipped a signed artifact is forbidden.

### Recovery checklist

- [ ] Incident memo written under `docs/release-incidents/`
- [ ] Cookbook updated if the failure signature was new
- [ ] Patch version bumped (next release uses `v{N+1}`, never re-uses `v{N}`)
- [ ] Stakeholders notified if the buggy release was distributed
