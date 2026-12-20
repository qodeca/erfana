# Plan section 1 – Engine and build pipeline

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)".

**Date:** 2026-12-19 · **Scope:** Erfana's own Electron build ("our own distro"): base line and version scheme, the build repo, the patch series, per-OS builds, outputs, hashing and signing, publishing, the first build on the macOS host, and what "done" means for one build. The Erfana-side consumer (lock file, install script, `electronDist`, e2e on the own build) and the app migration are in other sections; this one only fixes the interface they rely on.

**Tags.** MEASURED = a command run or a file read today (named). SOURCED = an official page (URL). INFERRED = reasoning, not proven. Machine time is an estimate unless marked measured. (changed 2026-12-20: person-day estimates removed – no person-days, owner decision D-04.)

**Inputs.** `research/build-pipeline.md`, `research/patch-series.md`, `research/electron-lines.md` (their challenge reviews applied – refuted numbers are not used), `decisions.md`, the corrected-facts list, and a local backup copy of the build repo (= `qodeca/erfana-electron` `main` at `f150360`, now `qodeca/erfana-engine`).

---

## 0. Review fixes applied (2026-12-19, binding over older text below)

The three reviews (`review/completeness.md` = C, `review/feasibility.md` = F, `review/risk.md` = R) found contradictions between sections. The rules below win over any older line in this file. The master overview, task-ownership table and timeline are in `../PLAN.md`.

| Fix | Finding | What changed in this section |
|---|---|---|
| X1 | C-H2, F-H2 | **Ship-line rule:** the first new-engine release ships on erfana-engine **46**, the newest 46.0.x stable tag when the release candidate is cut; 48 and 50 follow as normal rebases (PLAN U9). "48 → 50" below reads as "46 → 48 → 50". (changed 2026-12-20: D-01 ship on erfana-engine 46) |
| X2 | C-M1, F-H5, R-H3 | Withdrawn. Signing keys: kept as today (owner decision D-08). Hashes pinned in Erfana's lock file stay the trust anchor. (changed 2026-12-20: D-08 keys as today) |
| X3 | R-H3 (SOURCED) | The "pre-release-only token" is **not possible**: GitHub fine-grained tokens need `Contents: write` for both creating and editing a release (https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens). The control is: the token is scoped to the build repo only, the publish script refuses a non-pre-release, and promotion is an owner action. |
| X4 | C-M13, R-H3 | New task **T20 rebuild-and-compare** (below). |
| X5 | C-L4 | The two canaries are named: **tier 0** = daily no-compile apply + `lib/` type-check (GitHub-hosted); **tier 1** = weekly **Testing** build (DCHECKs on) on the Linux machine, owned by `02` § 4.6. The "`--rev 0 --no-upload` on `origin/main`" text below means tier 1. |
| X6 | F-M4 | Unattended starts: the timer runs the build **script** directly; an agent session starts only when a step is red. T15 here and `02` T09 are one task (owner: 02 T09). |
| X7 | R-H5 | The tier-0w watch also tracks commits and security-labelled bugs under Chromium `components/surface_embed/` (Surface Embed has no consumer in Chrome, so upstream security attention may be lower – INFERRED). |
| X8 | C-M6 | Duplicates owned elsewhere: provenance fixes (T2) = this section; canary (T4) = `02` T05/T06; clean rebuild (T13 Phase C) = this section, `02` T21 points here. Re-key (T5) is withdrawn. (changed 2026-12-20: D-08 keys as today, D-22 closed) |

New tasks added by the review:

| ID | Task | Machine time | Depends on |
|---|---|---|---|
| T20 | Rebuild-and-compare: rebuild Linux x64 of the first release candidate on a second machine (WSL2 on the Windows box – feasibility INFERRED, unverified) and compare the patched tree hash plus a `diffoscope` report of the zip. If byte-equal is not reached (PGO/official builds may not be reproducible – INFERRED), record the diff classes and accept the residual in writing (changed 2026-12-20: person-day estimate removed, D-04) | 6–10 h | T13, owner D-09 |
| T21 | Removed. Signing keys: kept as today (owner decision D-08). (changed 2026-12-20: D-08 keys as today) | – | – |

---

## 1. Result in short

- **The pipeline exists and has built once on all three OSes.** `v46.0.0-beta.5-erfana.1` (Chromium 160.0.8195.20) was compiled for macOS arm64, Windows x64 and Linux x64 and published as a pre-release (MEASURED in research; release reports in the build repo).
- **It is not yet fit to ship from.** No binary came from a clean run; provenance was hand-edited on Windows; publish can overwrite a promoted release; two of three signing keys cannot be checked by Ubuntu's minisign; the canary is not scheduled and does not type-check. These are script fixes. (changed 2026-12-20: person-day estimate removed, D-04)
- **The first build on this Mac should be a no-upload compile of the `46-x-y` branch head**, because that head carries the #56378 backport whose resolver has never been compiled, and `v46.0.0` (due 2027-01-05, tentative) will carry it too. Then a clean three-OS release build on `v46.0.0`.
- **Build and ship on 46.** Line 46 is where the pipeline is proven, and the first new-engine Erfana release ships on erfana-engine 46 (newest 46.0.x stable tag). (changed 2026-12-20: D-01 ship on erfana-engine 46)
- **New finding (MEASURED today):** the macOS beta.5 build ran on *this* host, but its report and `BUILD-INFO-darwin-arm64.json` describe a different Apple Silicon model and macOS version than the host's own `sysctl` and `sw_vers` output. Published machine data is therefore not trustworthy as written. See § 8 risk R10 and open item O9.

---

## 2. Goal

One repeatable, script-only pipeline that, for any Electron tag on the line Erfana ships, produces three signed, verifiable, rebuildable engine zips within the security clock, with no hand edits between "source" and "published", and a plain test of "done".

---

## 3. Design

### 3.1 Base line and version scheme

| Item | Design | Basis |
|---|---|---|
| Proving line | Electron **46**. Build on the `46-x-y` branch now; on `v46.0.0` once it is tagged | 46 stable 2027-01-05†, EOL 2027-06-22† (SOURCED https://releases.electronjs.org/schedule). Newest tag today `v46.0.0-beta.6`; `46-x-y` head `9001cc02c6` (MEASURED `git ls-remote`, 2026-12-19) |
| First shipping line | Electron **46** – the newest 46.0.x stable tag when the release candidate is cut (changed 2026-12-20: D-01 ship on erfana-engine 46) | Owner decision D-01 |
| Rhythm after that | Every second line: 46 → 48 → 50 (changed 2026-12-20: D-01, D-28). Hard hop window ~8 weeks (new line stable → old line EOL) | INFERRED (SOURCED schedule pattern). 48 = M168, stable ~2027-04-27, EOL ~2027-10-12; 50 = M176, stable ~2027-08-17, EOL ~2028-02 (INFERRED, corrected) |
| Beta lines | Never in a published Erfana release. Beta builds are allowed as build-repo pre-releases or `--no-upload` canaries | decisions.md secondary default |
| Tag | `v<electron-version>-erfana.<n>`, e.g. `v46.0.0-erfana.1`. `<n>` starts at 1 per Electron version and goes up when only the series changes, including a release that drops an optional patch | BUILD.md "Names" (MEASURED); drop rule INFERRED |
| `<n> = 0` | Reserved for local, never-uploaded canary builds (new convention) | INFERRED design |
| Version text in the binary | Stays upstream (`override_electron_version = <upstream>`), so `process.versions` and native-module headers equal stock | MEASURED (BUILD-INFO gn args). Consequence: the binary cannot tell itself apart from stock, so **engine identity is checked by zip sha256 pinned in Erfana**, not by version text (corrected fact 21) |
| Semver note | `46.0.0-erfana.1` is, to semver, a pre-release of `46.0.0`. Harmless because Erfana pins exact versions and hashes | INFERRED |
| Binary branding | Keep Electron's `shell/app/BRANDING.json` stock (`product_name "Electron"`, `com.github.Electron`) for now. Changing it renames `Electron.app`, breaks Electron's zip manifests and electron-builder's input naming (INFERRED). The packaged Erfana app is renamed by electron-builder and shows a visible `-erfana.N` suffix (PLAN E6; **must be measured** on the own build, task T19). Standalone zips carry the "not official Electron" note (PLAN E5) (changed 2026-12-20: D-12 no lawyer question; D-23 naming) | MEASURED `git show erfana/46-x-y:shell/app/BRANDING.json`, `BUILD.gn:145-148` |

### 3.2 Build repo layout (`qodeca/erfana-engine`)

The repo is renamed `qodeca/erfana-electron` → `qodeca/erfana-engine` (owner decision D-23/D-37, PLAN E5). GitHub redirects after a rename (SOURCED in PLAN E5). (changed 2026-12-20: D-23/D-37 rename decided)

```
<build repo>/
├── LICENSE                 # MIT for our scripts; patches keep upstream licence headers
├── README.md               # what this is, trademark line, how to verify, where the source is
├── series/
│   ├── electron/           # pr54314.bundle (pinned PR commits), erfana-fix-3.diff, erfana-fix-6.diff,
│   │                       # + new fix-9 (attachToIframe specs) and Electron-level specs for fixes 1/2/4/5
│   ├── chromium/           # fix 1, 2, 4, 5 patch files + order.txt  (new column: required|optional)
│   └── lines.json          # NEW: target refs – shipping line, next line, main – and which is "shipping"
├── tools/                  # port.sh, port-check.sh, chromium-check.sh, resolvers, NEW typecheck step
├── build/
│   ├── BUILD.md, UPDATE.md, COORDINATOR.md, agent-prompts/
│   ├── build-macos.sh, build-linux.sh, build-windows.ps1, lib/common.sh
│   ├── keys/<platform>.pub # published copies; the trust anchor is the copy pinned in Erfana (§ 3.6)
│   └── waivers/<platform>.txt  # NEW: the only accepted G1 failures, with reason and expiry
├── .github/workflows/canary.yml   # NEW (owner question 5): daily no-compile port-check + typecheck
└── archive/                # the Surface Embed evaluation backup (surface-embed-pr54314/, research/) moved out of the way
```

- **One copy of the tools.** `.local/electron-port/` and the build repo drift today (decisions.md § 3, MEASURED). The build repo becomes the only copy; `.local/electron-port/` is retired after T4.
- **Branches.** `main` holds scripts and series. `reports/<platform>-<tag>` branches carry build reports, as today. No long-lived patched-Electron branch in this repo.
- **Patched source.** Each release's exact patched Electron tree is pushed as a tag to a source repo – design: a GitHub fork of `electron/electron` under Qodeca, renamed without "Electron", tag on the patched commit (PLAN E8). Today the three patched commits (`f274706d`, `ba268fe5`, `6b423194`) are not on GitHub (MEASURED in research, HTTP 422). With fixed commit dates (T2) all three platforms produce the **same** commit id, so one tag covers all three.
- **Chromium source archive.** Removed: no per-release Chromium source archive is hosted; source tags are kept (PLAN E8). (changed 2026-12-20: D-12 owner takes legal responsibility)

### 3.3 Patch series management

**Today (MEASURED, corrected numbers):** 8 commits on `erfana/46-x-y` (tip `a7248f7215`, tree `d78af046` – the tree all three builds name). PR #54314 commit 1 (+181/−348) and its gn-format commit; Electron-side fixes 3 (+97) and 6 (+18/−4); Chromium patches fix 1 (+26/−2), fix 2 (+42/−10), fix 4 (+1,280, ~78 % of 991 carried Chromium product lines), fix 5 (+256/−7).

| Rule | Why |
|---|---|
| The series is applied only by `tools/port.sh`, never by hand in a build tree | All three beta.5 builds were hot-patched, so no clean build of the published series exists (MEASURED, reports) |
| Fixed author **and** committer dates and identity for every commit `port.sh` makes; record the patched **tree** hash and commit in BUILD-INFO | Same tree must give the same commit on all machines; today only author dates of the PR picks are fixed (MEASURED `tools/port.sh`) |
| `order.txt` gets a `required|optional` column. Fix 4 is `optional`. A build may drop an optional patch with `--drop <name>`; BUILD-INFO lists dropped patches and the tag gets a new `<n>` | Fix 4 is the most fragile piece and droppable by decision (decisions.md § 8); the in-page mark is the fallback |
| One series serves every target ref while it ports to all of them (resolvers are conditional, as for #56291/#56378). Split into `series/<line>/` only when a patch must differ between lines | Today one series passes on `46-x-y` and `main` (MEASURED, PORT-REPORT logs) |
| Never re-export patches with 3-line context in sorted lists (`build.gni`) | Fix 4 already broke once this way (MEASURED PORT-REPORT § 3) |
| Do not remove upstream Electron's old-`<webview>` patches, even if they look dead | A removal is a carried revert and grows our delta (INFERRED); watch `webview_fullscreen.patch` vs fix 6 |
| The canary reports "no longer needed" (like the `tolerate` drop) as well as "does not apply" | Keeps the set shrinking when upstream fixes a defect (INFERRED) |
| Two test commits join the series: fix 9 rewrites the two `attachToIframe` specs; Electron-level specs for fixes 1, 2, 4, 5 | Lets G1 grow to the full suite and proves fixes 1/2/4/5 on every build; today none of them is measured on Chromium 160 (corrected fact 9) |
| On 162+ (Electron 47/48) wire Chromium's token filter / message validation | Engine-level attach guard; renderer-reachable CHECKs exist in 160 (corrected fact 16). Belongs to the security section; listed here because it is a series change |

**Canary (decision 3).** Daily on a free GitHub-hosted runner of the public build repo (owner question 5, option (a) assumed): `tools/port-check.sh` on the shipping line's newest tag, its branch head, the next line's branch (from alpha) and `origin/main`; then the `lib/` type-check `node build/bundle/typecheck.mjs --project tsconfig.electron.json` (MEASURED in PORT-REPORT to reproduce TS2769); open or update a GitHub issue on failure. It compiles nothing, so it does not break "nothing rented / no self-hosted CI" (INFERRED; owner confirms). A **compile canary** runs weekly on the Linux machine (`--rev 0 --no-upload` on `origin/main`); ADR decision 3 asks for "build" breakage and decision 13 forbids compiling on CI, so the owner's machine is the only place for it (challenge review, build-pipeline.md).

Also watched by the canary (one `gh` query each, no code): #54314 activity; `kGuestViewMPArch` default; callers of `AttachInnerWebContents` (corrected fact 13).

### 3.4 Per-OS build procedure and machines

All three machines run the same steps: `preflight → tools → checkout → init → sync → build → package → test → publish` (MEASURED `build/lib/common.sh`, `build-windows.ps1`). Release settings equal stock: `release.gn` (official build, PGO, `proprietary_codecs`, `ffmpeg_branding="Chrome"`), `--remote-build none` (MEASURED).

| | macOS arm64 | Windows x64 | Linux x64 |
|---|---|---|---|
| Machine | **This host:** Apple Silicon, macOS 27.2 (MEASURED `sysctl`, `sw_vers`, 2026-12-19). The beta.5 report names a different machine – see R10 (changed 2026-12-20: machine detail beyond OS and CPU class removed for the public repo) | Intel Xeon, Windows 11 (report) | Intel Core i7, Fedora 45 (report) |
| Toolchain | Xcode 27.3 (27C47), SDK 27.3, Metal present, Node v24.22.2, `/usr/bin/python3` 3.9.6 first on `PATH` (Homebrew 3.12/3.14 also present), gh 2.103.3, minisign 2.0.1 (MEASURED today) | Electron's packaged toolchain (hash `8254f4cd2f`, from `dev-cdn-experimental.electronjs.org`), Node 24.22.2, Python 3.14.7, minisign 2.0.1 (report) | Chromium clang + Debian sysroot, Node 26.15.1, Python 3.15.3, minisign 2.0.1, `ERFANA_BUILD_JOBS=14` (report) |
| Root | `<clone>/.local/build` (default). Existing beta.5 root: 172 GB (MEASURED `du`) | A short drive-root folder; new roots get a new short name (the old name had an escape-sequence risk, BUILD.md) | `<clone>/.local/build` |
| Measured first build | sync 40 min; compile 62 min after a failed 121-min run; G1 3 min when awake, 410 min when not (report + `logs/*/timings.txt`, MEASURED) | sync 104 min; compile 68 (failed) + 52 + 8 min | sync 53 min; compile 79 (failed) + 57 + 5 min |
| Proven host | Yes | Yes | Fedora 45 only; Ubuntu path never ran |

**Clean single-run compile time and repeat-build time are not measured on any machine** (challenge review). Task T13 measures both on this Mac.

**Load (INFERRED):** ~1.6–2.4 Chromium-carrying stable releases a week per line (corrected fact), so about 2 builds a week on each machine, up to ~4 during a line hop. Two lines at once need ~300–360 GB per machine (INFERRED); this Mac has room with the old beta.5 root removed.

**How a build starts.** Design for owner question 4 option (a) – unattended starts: a small watcher on each machine (launchd on macOS, systemd timer on Linux, Task Scheduler on Windows) checks the newest stable tag of the shipping line once an hour and starts the build script with that tag and `--rev 1`. It may publish a **pre-release** unattended; only the owner promotes (§ 3.7). Until the watcher exists (T15), the coordinator hands out prompts as in COORDINATOR.md. Rule: newest tag only – a newer tag of the same line cancels an older queued build.

**Build-cache rule.** Release builds always `--remote-build none`. build-tools' `siso` mode "will fall back to cache-only depending on the auth provided" (SOURCED in build-pipeline challenge, `src/e-init.ts` at `ed66b881`), so preflight must also fail if a cache token is configured. Electron's cache-only token may be tried for the compile canary only (owner question in build-pipeline.md; default: not used).

### 3.5 Outputs

Per platform, per release (MEASURED on beta.5, 20 assets): `electron-v<ver>-<plat>.zip`, `chromedriver-…`, `mksnapshot-…`, `BUILD-INFO-<plat>.json`, `SHASUMS256-<key-platform>.txt` + `.minisig`; one `node-v<ver>-headers.tar.gz`; Windows also `node-v<ver>-win-x64.lib`.

Changes:

- **BUILD-INFO is written only by scripts** and gains: `series_commit` read **at checkout** (from `state/`), `patched_tree`, `patched_commit`, `dropped_patches`, `clean_build` (true when the output folder was empty at start), `kit_commit` (script repo commit at run start), hardware (`sysctl`/`wmic`/`/proc/cpuinfo`, not typed by an agent), Xcode/SDK or toolchain hash, sha256 of each PGO profile and of the Windows toolchain package. Today Windows `series_repo_commit` and `kit_commit` were hand-edited (MEASURED in challenge review).
- **Debug symbols** (dSYM / pdb / symbols zips; the `release_build` target already makes them): kept **privately** per shipped release (decisions.md secondary default). Where: open item O6.
- **`LICENSE` and `LICENSES.chromium.html`** stay inside every zip (beta.5 has 494 entries, MEASURED in legal research). The publish step checks they exist.
- No `electron.d.ts` or `ffmpeg-*.zip` assets: Erfana does not need them (INFERRED).

### 3.6 Hashing and signing

| Item | Design | Basis |
|---|---|---|
| Checksum files | Keep one `SHASUMS256-<platform>.txt` per platform, each signed by its own machine key. Amend ADR 0014 decision 13, which says one file | MEASURED (release); stops machines overwriting each other |
| Key type | Keys stay as today: macOS Ed25519, Windows and Linux SLH-DSA; verify with minisign 2.x and `-x` (changed 2026-12-20: D-08 keys as today, D-22 re-key closed) | SLH-DSA needs minisign ≥ 2.0 (SOURCED https://github.com/jedisct1/minisign/releases) |
| Verify command | Always pass `-x <file>.minisig`. Fix COORDINATOR.md § 3, which omits it | MEASURED (both docs) |
| Trust anchor | **Erfana's own repo** pins, per engine version: the sha256 of each zip, the three public-key ids, and the tag. A new or changed key enters only through an owner-approved Erfana commit | Closes the bootstrap path where a build agent adds the key that verifies its own binaries (build-pipeline challenge, INFERRED) |
| Stale anchor | `RELEASE-ASSETS.sha256` in the build repo covers only old `pr54314-*` releases (MEASURED in distribution research) → remove it or keep it current; design: remove | Avoid two anchors |
| Secret keys | Signing keys: kept as today (owner decision D-08). (changed 2026-12-20: D-08 keys as today) | Owner decision D-08 |
| GitHub token | Fine-grained token per machine, limited to the build repo (and the source fork), contents: write. It **cannot** be limited to pre-releases (§ 0 X3); the publish script refuses non-pre-releases instead (changed 2026-12-20: split-duty rule of § 0 X2 withdrawn, D-08) | build-pipeline § 7; SOURCED GitHub token docs |
| Code signing | Engine zips stay ad-hoc signed like stock (MEASURED, identical fuse wire). Developer ID signing and notarization happen in Erfana's packaging; **one signed + notarized dry run on the own build is required** before first ship (distribution section) | MEASURED / INFERRED |

### 3.7 Publishing

- Target: GitHub Release on the build repo, created as **pre-release**, tagged at the **series commit saved at checkout** (today: HEAD at publish time – MEASURED `common.sh`). The step refuses when the three machines' BUILD-INFO name different series commits or patched trees.
- **No `--clobber` on a promoted release.** Publish refuses when `isPrerelease` is false, in both `common.sh` and `build-windows.ps1` (MEASURED: both use `--clobber` with no check).
- Release title and body: "Erfana engine `<ver>` build `<n>` – a modified build of Electron® `<ver>`", the trademark line, a link to the source tag, and the list of dropped patches. (changed 2026-12-20: D-12 no lawyer wording step)
- **Promotion** (clearing pre-release) stays an owner action after § 5 "done" and Erfana's own gates.
- Clean-up of today's repo: take a private copy of every asset of the "Latest" release `pr54314-ci-builds-2026-12-17` first, then relabel it – not "Latest", title and body say "upstream PR CI test build, sample credits, not for use" (PLAN E5 steps 1–2; its runtime zips hold a sample `LICENSES.chromium.html`, MEASURED in legal research). The PR's CI test builds expire **2026-12-23 20:38 UTC** (corrected fact 12); that release holds the only other copy. (changed 2026-12-20: D-17 relabel after a private copy)

---

## 4. First-build plan on the macOS host (step by step)

**Why this build first.** `v46.0.0-beta.6` lacks #56378; `46-x-y` (head `9001cc02c6`, MEASURED today) has it; the scripted resolver for #56291/#56378 has **never been compiled** (corrected fact 8). `v46.0.0` will carry it. Compiling the branch head now turns the biggest unknown of the first real release into a measured fact, and it measures a clean single-run compile time on this host.

**Preconditions.** Scripts fixes T2, T3, T6 landed on the build repo's `main` (the agent prompt rule: build only pushed commits). If the owner wants the compile before the fixes land, Phase A can run on today's `main` (`f150360`) because it uploads nothing – fixes are about provenance and publishing, not compiling.

### Phase A – no-upload compile of the 46 branch head (this Mac)

Done 2026-12-19 as PLAN task E0. `<engine clone>` below is the local clone of the build repo.

| # | Step | Command (from BUILD.md § 6 / UPDATE.md § 1 unless marked NEW) | Expected |
|---|---|---|---|
| A1 | Check the clone is clean and current | `git -C <engine clone> status --short` · `git -C <engine clone> fetch origin` · `git -C <engine clone> rev-parse HEAD origin/main` | Clean; both equal (`f150360` today, or the commit with T2/T3/T6) |
| A2 | Check toolchain | `xcodebuild -version` · `xcrun --sdk macosx --show-sdk-version` · `xcrun -f metal` · `node -v` · `python3 --version` · `df -h <projects folder>` | Xcode 27.3, SDK 27.3, metal found, Node ≥ 22.18, ≥ 250 GB free. **Fix needed:** plain `xcrun --show-sdk-version` (no `--sdk`) fails on this host by looking at the Command Line Tools SDK (MEASURED today); use `--sdk macosx`. If a Chromium step rejects Python 3.9.6, put `/opt/homebrew/bin` first on `PATH` (3.12 present) – INFERRED risk, Chromium mostly uses its own vpython |
| A3 | Canary on the exact ref | `cd <engine clone>` · `tools/port-check.sh 9001cc02c6bb1618f34099b8c405e4a75597ead0` | `== PASS`, log line `#56291(outer-frame code dropped)` |
| A4 | Choose a new root, keep the beta.5 root for now | NEW: `export ERFANA_BUILD_ROOT=<engine clone>/.local/build-46` | New empty folder; no `node_modules` above it |
| A5 | Start detached, no upload, revision 0 | `mkdir -p .local` · `nohup build/build-macos.sh --ref 9001cc02c6bb1618f34099b8c405e4a75597ead0 --rev 0 --no-upload > .local/run-46xy-0.out 2>&1 &` · `echo $! > .local/run-46xy-0.pid` | Preflight skips key and `gh` checks under `--no-upload` (MEASURED `step_preflight`) |
| A6 | Keep the Mac awake for the whole run (G1 took 410 min when it slept) | `caffeinate -dimsu -w "$(cat .local/run-46xy-0.pid)" &` | Until T7 builds this into the script |
| A7 | Watch, do not start a second copy | `tail -n 40 "$ERFANA_BUILD_ROOT/logs/latest/main.log"` every 30–60 min | Steps advance; `timings.txt` grows |
| A8 | On failure | Read the step log; series failure → UPDATE.md § 2 on a branch, push, then `--from checkout`; never patch the tree in place | No hot-patching (rule § 3.3) |
| A9 | Record | Copy `REPORT-draft.md`, `timings.txt`, `state/tests.txt` and `BUILD-INFO-darwin-arm64.json` into a report on `reports/macos-arm64-46xy-0`; take hardware from `sysctl -n machdep.cpu.brand_string hw.ncpu hw.memsize` and `sw_vers`, not from memory | Fixes R10 for this run |

Note: the version text comes from the nearest tag (`git describe` in `step_checkout`, MEASURED), so it should read `46.0.0-beta.6` (INFERRED: beta.6 sits 6 commits behind the branch head per the electron-lines challenge review) although the tree is newer. Pass `--version` explicitly if that guess is wrong. Acceptable only because revision 0 is never uploaded.

**Machine time (INFERRED from beta.5 timings on this root):** checkout ~5 min, init ~3, sync ~40, compile ~1–3 h, G1 ~3 min awake → **~2–4 h**, unmeasured on a clean run.

### Phase B – measure repeat-build time (this Mac)

| # | Step | Command | Expected |
|---|---|---|---|
| B1 | Rebuild the same root on the next 46 tag or branch head (Chromium moves) | `build/build-macos.sh --ref <next 46 ref> --rev 0 --no-upload` with the same `ERFANA_BUILD_ROOT` | `timings.txt` gives the first measured repeat-build time (corrected fact: "repeat-build time unmeasured") |

### Phase C – first release candidate on `v46.0.x` (all three machines)

| # | Step | Command | Expected |
|---|---|---|---|
| C1 | When `v46.0.0` exists (2027-01-05†) | `tools/port-check.sh v46.0.0` | PASS |
| C2 | Clean output (NEW `--clean-out` from T7; until then delete `<root>/electron/src/out/Release` by hand – coordinator's decision, logged) | `build/build-macos.sh --ref v46.0.0 --rev 1 --clean-out`, signed as today (changed 2026-12-20: signing-key location removed for the public repo; signing keys: kept as today, owner decision D-08) | `clean_build: true` in BUILD-INFO |
| C3 | Windows and Linux | `pwsh -File build\build-windows.ps1 -Ref v46.0.0 -Rev 1 -CleanOut` (on a new short Windows root) · `build/build-linux.sh --ref v46.0.0 --rev 1 --clean-out` | Same tree and patched commit on all three |
| C4 | Independent verify from this Mac (COORDINATOR.md § 3, with the fixed command) | `minisign -V -p build/keys/<K>.pub -x SHASUMS256-<K>.txt.minisig -m SHASUMS256-<K>.txt` · `shasum -a 256 -c SHASUMS256-<K>.txt` – with minisign 2.x (changed 2026-12-20: no 0.12 check, re-key withdrawn – D-08, D-22) | Both verify |
| C5 | Push the source tag | NEW: push the patched commit as `v46.0.x-erfana.N` to the source fork (PLAN E8) | Reachable on GitHub |
| C6 | Hand over to Erfana | Lock-file entry with the three zip hashes (distribution section) | – |

The old beta.5 root (172 GB) was deleted on 2026-12-20 after the 46 build passed its checks (owner answer Q-7). (changed 2026-12-20: Q-7 done)

---

## 5. What "done" means for one build

A platform build is **done** when every row holds; a release is done when all three platforms are done and agree.

| # | Check | How measured |
|---|---|---|
| D1 | Built by script from a pushed series commit, `--from checkout` or earlier, no in-place edits | BUILD-INFO `series_commit` is on the repo's `main`; run log shows one uninterrupted `checkout → package` sequence or resumes only from `checkout` |
| D2 | Same source on all platforms | `patched_tree` and `patched_commit` identical in the three BUILD-INFO files and equal to `port-check` output for that ref |
| D3 | Clean output (release candidates only) | `clean_build: true` |
| D4 | G0 and G7 pass | `state/tests.txt` |
| D5 | G1 has zero failures outside `build/waivers/<platform>.txt` | Parser in `common.sh` (`g1_summary`) + waiver diff; a waiver older than its expiry fails the build |
| D6 | Fix-specific specs for fixes 1, 2, 4 (if not dropped), 5 and fix 9 pass (once T10 lands) | G1 list |
| D7 | Binary sanity | Zip manifests match Electron's; macOS framework `Versions/Current` symlinks present (`unzip -Z`); Linux newest `GLIBC_` ≤ the stock level (`objdump -T … \| grep GLIBC_`); `LICENSE` + `LICENSES.chromium.html` in the zip |
| D8 | No remote cache | BUILD-INFO `remote_build: none`, no cache token found by preflight |
| D9 | Signed and verified | The machine's own check, then the coordinator's check with minisign 2.x and `-x`, plus fresh-download sha256 (changed 2026-12-20: no 0.12 check – D-08, D-22) |
| D10 | Provenance complete | BUILD-INFO has every field of § 3.5, written by script; hardware matches the machine |
| D11 | Source published | Source tag reachable on GitHub; release body links it |
| D12 | Still a pre-release | `gh release view <tag> --json isPrerelease` → `true` until the owner promotes |

"Done" here means **fit for Erfana to test**. Shipping needs Erfana's own gates (testing and security sections).

---

## 6. Tasks

(changed 2026-12-20: the person-day estimate column is removed – no person-days, owner decision D-04; only machine time is kept. Task IDs map to PLAN.md stream E and U tasks.)

| ID | Task | Machine time | Depends on |
|---|---|---|---|
| T1 | Re-verify the build host facts and resolve the machine mismatch of the beta.5 report (R10): which Mac, which macOS, which Node | – | – |
| T2 | Provenance fixes in `port.sh`, `common.sh`, `build-windows.ps1`: fixed author+committer dates; series commit saved at checkout; tree hash; `kit_commit`; hardware read by script; tag targets the saved commit; refuse mismatched series across platforms | – | – |
| T3 | Publish safety: refuse upload when the release is not a pre-release; check `LICENSE` files in the zip | – | – |
| T4 | Canary: add `lib/` type-check; "no longer needed" report; `lines.json`; daily GitHub-hosted workflow with issue on failure; watchers (#54314, `kGuestViewMPArch`, `AttachInnerWebContents`); retire `.local/electron-port` copy | – | Owner Q5 |
| T5 | Signing: fix COORDINATOR.md `-x`; test verify with minisign 2.x. Keys stay as today (changed 2026-12-20: re-key and key-store work removed – D-08, D-22) | – | D-08 |
| T6 | Docs: BUILD.md (measured times and disk, SDK wording, minisign 2.x with `-x`, VS 2022/2019 untested, the new short Windows root), UPDATE.md, COORDINATOR.md, README; amend ADR 0014 decision 13 text (three files, three keys) | – | T2, T5 |
| T7 | Script options and guards: `--clean-out`, `--drop <patch>`, built-in `caffeinate`, framework-symlink check, smaller disk floor (~60 GB) when `out/` exists, fail on cache token; new short Windows default root | – | T2 |
| T8 | Phase A: no-upload compile of `46-x-y` head on this Mac + report (done 2026-12-19, PLAN E0) | ~2–4 h | T1 (T2/T3/T6 optional) |
| T9 | Phase B: repeat-build measurement | one night | T8 |
| T10 | Series test commits: fix 9 (`attachToIframe` specs), Electron-level specs for fixes 1, 2, 4, 5; waiver files; grow G1 towards the full suite | – | T8 |
| T11 | Run Chromium tests of fixes 4 and 5 once (`blink_unittests`, `content_browsertests`; ~3,300–3,500 extra steps each, MEASURED in fix READMEs) and chase the fix 5 DCHECK race | 2–4 h | T8 |
| T12 | Provenance of outside inputs: record PGO and Windows-toolchain hashes in BUILD-INFO; mirror them for shipped releases only | – | T2 |
| T13 | Phase C: `v46.0.x` clean build on three machines, coordinator verify, source tag | ~3–5 h per OS (planned 6–10 h) | T2–T7, T5, T16, `v46.0.0` tag |
| T14 | Repo hygiene: private copy then relabel of the sample-credits release, rename to `qodeca/erfana-engine`, `LICENSE`, titles and "not official Electron" line, remove `RELEASE-ASSETS.sha256`, move backup material to `archive/` (changed 2026-12-20: no lawyer step – D-12; rename decided – D-23/D-37; PLAN E5) | upload/download time | D-17, D-23/D-37 |
| T15 | Unattended starts: watcher per machine (launchd, systemd timer, Task Scheduler), newest-tag-only rule, pre-release publish, notification on result | – | Owner Q4, T2–T7 |
| T16 | Source fork under Qodeca, tag push in the publish step | – | Repo name decided (D-23/D-37) (changed 2026-12-20) |
| T17 | Private store for debug symbols per shipped release | – | O6 |
| T18 | Next-line readiness: `port-check` on `origin/47-x-y` from its alpha (2027-01-07†), on `48-x-y` from ~2027-03-04; disk check for two roots on all machines (~300–360 GB) | – | T4 |
| T19 | Measure what the packaged Erfana app shows as name, bundle id and icon when built from the own zip (branding question) | – | Distribution section's packaging dry run |

(changed 2026-12-20: the person-day total is removed – D-04.) The critical path to a first clean release candidate on 46 is T2 → T3/T5/T7 → T13; T8 is done.

---

## 7. Dependencies

| Kind | Dependency | Effect if it moves |
|---|---|---|
| Owner | Q1 first shipping line – answered: erfana-engine 46 (changed 2026-12-20: D-01) | – |
| Owner | Q4 unattended starts (closed by D-07); Q5 canary runner (routine default D-18); Q9 key type (answered: keys as today, D-08); Q10 rename (answered: `qodeca/erfana-engine`, D-23/D-37) (changed 2026-12-20) | – |
| Lawyer | Removed (changed 2026-12-20: D-12 owner takes legal responsibility) | – |
| Upstream | `v46.0.0` on 2027-01-05†; 47 branch at alpha 2027-01-07†; 48 ~2027-03-04 (INFERRED) | Phase C timing; hop windows |
| Upstream | `dev-cdn-experimental.electronjs.org` (Windows toolchain, PGO) and build-tools `ed66b881` | Rebuilds of old releases may fail if files vanish |
| Other plan sections | Erfana lock file, install script, `electronDist` + `electronVersion`, engine-identity check; security clock; testing gates G3–G6 | "Done" here ≠ shippable |
| Separate task | Removed: Erfana stays on stock 44.9.3 until the first new-engine release; no separate stock-Electron release (changed 2026-12-20: D-02) | The stock fallback is the lock's `stock` entry on stock 46 (PLAN § 5) |

---

## 8. Risks and mitigations

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | The #56378 resolver compiles badly or changes behaviour | Unknown / blocks `v46.0.0` | Phase A compiles it now; G1 webview specs |
| R2 | PR commit 1 conflicts again on an Electron update (happened twice in 2 days, MEASURED) | High / delays a security build | Daily canary on branch heads, not only tags; resolvers in `port.sh` |
| R3 | Fix 4 fails on a Chromium roll | High over a year / delays a build | `optional` + `--drop`; in-page mark fallback |
| R4 | Fixes 1, 2, 4, 5 regress unseen | Medium / wrong size, keys to the wrong place, touch leak | T10, T11 |
| R5 | Outside download points vanish | Low–medium / old releases unrebuildable, Windows needs local VS | T12 hashes + mirror for shipped releases |
| R6 | A build agent introduces its own key | Low / forged binaries | Keys pinned in Erfana via owner commit; fine-grained tokens; replace-key procedure |
| R7 | Mac sleeps or is busy during G1; owner's machines are needed for other work | Medium / missed clock | `caffeinate` built in; unattended night runs (T15) |
| R8 | Two lines at once exhaust disk | Medium during hops | Delete the oldest root after promotion; disk floor checks |
| R9 | Silent use of Electron's remote cache in a release build | Low / binaries from an unaudited cache | Preflight fails on a cache token; BUILD-INFO `remote_build` |
| R10 | Report data typed by an agent is wrong (beta.5 macOS report names a machine this host is not, MEASURED) | Happened / misleading provenance | Hardware and toolchain read by script only (T2); reports copy script output |
| R11 | Load of ~2 builds a week × 3 machines is too much for hand-started runs | High without T15 / clock missed | T15; if Q4 = (b), relax the 3-day limit (security section) |
| R12 | Upstream reshapes #54314 before merging | Medium / exit becomes a second migration | Watchers in the canary; exit rule in the decisions review |
| R13 | Version text equals stock, so a stock zip could pass as ours | Medium / wrong engine in tests or release | Erfana pins zip sha256 and checks at install and test start (distribution section) |

---

## 9. Acceptance criteria (for this section's work)

1. `tools/port-check.sh` and the `lib/` type-check run daily without a person, and a failure opens or updates a GitHub issue within 24 h (check: one forced failure on a test branch).
2. Phase A completes: G0, G7 pass and G1 has 0 unexplained failures on the `46-x-y` head with #56378; the report holds script-read hardware and a measured clean compile time.
3. Phase B records a repeat-build time on this Mac.
4. Two runs of `port.sh` on the same ref, on two machines, give the same patched commit id (today they differ, MEASURED).
5. Publish refuses to upload into a release whose pre-release flag is cleared (check on a throw-away test release).
6. All three `SHASUMS256-<platform>.txt` verify with minisign 2.x and `-x`. (changed 2026-12-20: no 0.12 check – D-08, D-22)
7. The first `v46.0.x-erfana.1` meets every row of § 5 on all three platforms, with no hand-edited BUILD-INFO field (diff of BUILD-INFO against what the scripts print in their logs).
8. The patched source commit of that release is reachable on GitHub.
9. BUILD.md contains no figure that contradicts the newest build reports (times, disk, SDK, minisign).

---

## 10. Open items

- **O1** Closed: first shipping line is erfana-engine 46 (changed 2026-12-20: D-01).
- **O2** Closed: repo renamed to `qodeca/erfana-engine`; release wording per § 3.7 (changed 2026-12-20: D-23/D-37). Name of the source fork still to pick.
- **O3** Removed: no Chromium source archive (changed 2026-12-20: D-12).
- **O4** Removed: no lawyer question; naming per PLAN E5/E6 (changed 2026-12-20: D-12).
- **O5** Owner Q4/Q5: unattended starts on own machines (closed by D-07); free GitHub-hosted runner for the no-compile canary (routine default D-18).
- **O6** Where debug symbols are kept privately (size per release not measured).
- **O7** Closed: keys as today, minisign 2.x with `-x` (changed 2026-12-20: D-08, D-22).
- **O8** Closed: private copy first, then relabel (PLAN E5 steps 1–2) (changed 2026-12-20: D-17).
- **O9** Which machine built `v46.0.0-beta.5-erfana.1`? The build root and logs are on this host, but the report and BUILD-INFO name a different Mac model, macOS version and Node version. Cause unknown (MEASURED discrepancy). It matters for the provenance claim.
- **O10** Is Python 3.9.6 (first `python3` on this host's `PATH`) accepted by every Chromium 160 build step? The beta.5 report names 3.14.7. Unverified.
- **O11** Closed: the 172 GB beta.5 root was deleted 2026-12-20 (changed 2026-12-20: Q-7 done).
- **O12** Does Electron's cache-only token have any place (compile canary only)? Default: not used.
