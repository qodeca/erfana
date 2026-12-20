# Own-distro build pipeline – re-check from zero

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo (machine detail beyond OS and CPU class, Windows build-root paths, and where signing keys are kept). Signing keys: kept as today (owner decision D-08).

**Date:** 2026-12-19 · **Area:** building, signing and publishing Erfana's own Electron (Electron 46 + PR #54314 + Erfana fixes) on the owner's three machines · **Status:** research only – nothing was built, installed, committed or pushed.

**Tags.** MEASURED = I ran a command or read a file today (source given). SOURCED = read on an official web page today (URL given). INFERRED = my reading; not proven.

**Main inputs read:** `.local/erfana-electron-backup/` (a local copy of `qodeca/erfana-electron` at `f150360`, 2026-12-18): `build/BUILD.md`, `UPDATE.md`, `COORDINATOR.md`, `build/lib/common.sh`, `build-macos.sh`, `build-linux.sh`, `build-windows.ps1`, `tools/port.sh`, `tools/port-check.sh`, the three build reports in `build/reports/`, `build/agent-prompts/windows-x64.md`; `.local/browser-tab-direction/own-electron-build-plan.md` and `own-electron-update-process.md`; `.local/electron-port/PORT-REPORT.md`; ADR 0014 on `origin/develop`; the live release `v46.0.0-beta.5-erfana.1` on `qodeca/erfana-electron` (read with `gh`, downloaded the small files into the scratchpad and verified them).

---

## 1. Summary in plain words

- **The pipeline works – it has already produced one release on all three machines.** `v46.0.0-beta.5-erfana.1` exists as a pre-release with 20 assets, and all three platform checksum files verify against their machine keys (MEASURED, today). Much of the older research is stale because it was written before this build.
- **Builds are much faster than the documents say.** A full release build took about 2–3 hours per machine, not the 6–10 hours BUILD.md still states. Each machine used 125–180 GB of disk, not 250 GB (MEASURED from the reports).
- **The biggest real gap is the signing scheme.** Two of the three machine keys (Windows, Linux) are post-quantum keys from minisign 2. Only minisign 2.0 or newer can check them. Ubuntu's package manager gives minisign 0.11 or 0.12, which cannot. Erfana's own release CI installs minisign with `apt-get` on Ubuntu, so it could not verify the Windows and Linux files as things stand (SOURCED + MEASURED).
- **Second gap: provenance.** No published binary was built from a clean checkout of the final patch series. All three machines patched their build trees by hand mid-build and resumed. The Windows build-info file holds a field (`kit_commit`) that no committed script writes. The patched-commit ids differ on every machine for the same source tree, because `port.sh` commits with the current time. A clean, from-zero rebuild is needed before anything ships (MEASURED).
- **Third gap: ADR 0014 and the docs disagree with the real design.** The ADR says one `SHASUMS256.txt` with one signature; the build makes three per-platform files signed by three keys. The research plan said a GitHub-hosted runner signs; the scripts sign on each machine. "Erfana pins their hashes" is not built yet – nothing in Erfana reads the own build today (MEASURED: grep).
- **The 3-day security limit is reachable on timing alone,** about 3–5 hours of machine time per platform when nothing conflicts. But every build needs the owner to paste a prompt into a session on each machine. There is no trigger, watcher or scheduler. The owner's availability is the real limit (INFERRED from COORDINATOR.md).
- **Two outside dependencies are not in the documents:** the Windows compiler package and the speed-tuning (PGO) profiles both download from `dev-cdn-experimental.electronjs.org`, an Electron-run server we do not control (SOURCED). If it disappears, the Windows build needs a local Visual Studio and all builds lose PGO.

---

## 2. What the first real build measured

From `build/reports/*-v46.0.0-beta.5-erfana.1.md` (MEASURED – read today; the numbers are the reporting agents' own).

| | macOS arm64 | Windows x64 | Linux x64 |
|---|---|---|---|
| Machine | Apple Silicon, macOS 27.3 | Intel Xeon, Windows 11 | Intel Core i7, Fedora 45 |
| Toolchain | Xcode 27.3 (27C47), SDK 27.3, Node 24.21, Python 3.14.7, minisign 0.12 | Electron's packaged toolchain `8254f4cd2f` (VS "2026"); local VS 18.13 installed but unused; Node 24.22.2; Python 3.14.7; minisign 2.0.1 | Chromium's own clang; Node 26.15.1; Python 3.15.3; minisign 2.0.1; `ERFANA_BUILD_JOBS=14` |
| Sync (`gclient`) | 40 min | 104 min | 53 min |
| Compile, summed over partial runs | 121 (failed at a type check) + 62 + 2 + 2 min | 68 (stopped: 280-char path) + 52 + 8 min | 79 (failed: type check) + 57 + 5 min |
| Spec tests (G1) | 410 min first run (7 environment failures), 3 min final | 4 min | ~3 min a run |
| Publish | 3 min | 5 min | 3 min |
| Disk used by the build root | ~179 GB | ~125 GB | 147 GB |
| Result | G1 PASS 966 | G1 958 pass, 1 accepted failure (`net share` needs admin) | G1 970 pass, 2 accepted host failures (fonts, USB) |

What this tells us (INFERRED from the table):

- A clean full release compile is roughly **2 h (Windows, Linux) to 3 h (Mac)**. The first failed runs did real compile work that later runs reused, so the true single-run number is somewhere between the sum of the parts and the largest part.
- First sync is 40–104 minutes. Windows is slowest – disk and Defender are the likely reasons (not measured).
- **The Mac is the critical path**, as expected.
- 32 GB RAM works on Linux with 14 parallel jobs.

---

## 3. Toolchains and prerequisites – re-checked

### 3.1 Version pins for the Electron 46 line

| Fact | Value | Basis |
|---|---|---|
| Electron 46 dates | Alpha 2026-10-23, beta 2026-12-07, **stable 2027-01-05 (tentative)**, end of life 2027-06-22 (tentative), M160, Node 26.15.0 | SOURCED https://releases.electronjs.org/schedule |
| Electron 47 | Stable 2027-03-02 (tentative), M164 | SOURCED same page |
| Newest 46 tag today | `v46.0.0-beta.6`. The build used beta.5. No `v46.0.0` yet | MEASURED `git ls-remote --tags https://github.com/electron/electron.git` |
| Chromium pinned by the `46-x-y` branch head today | **160.0.8195.45**, Node **v26.15.1** | MEASURED `curl …/electron/46-x-y/DEPS` |
| Chromium of the built beta.5 | 160.0.8195.20, Node 26.15.0 | MEASURED release `BUILD-INFO-*.json`; G7 output in reports |
| PR #54314 head | `d2ebbd30a5…` – unchanged, still the head | MEASURED `git ls-remote … refs/pull/54314/head` |
| build-tools pinned commit `ed66b881…` | Is **today's `main` HEAD** of electron/build-tools (committed 2026-12-14) | MEASURED `git ls-remote https://github.com/electron/build-tools.git`; GitHub API |
| macOS SDK Chromium 160 asks for | `mac_sdk_official_version = "27.2"` (build `26B118`) | MEASURED `build/config/mac/mac_sdk.gni` at tag `160.0.8195.45` (Gitiles) |
| Windows SDK / VS Chromium 160 asks for | `SDK_VERSION = '10.0.28000.0'`, `TOOLCHAIN_HASH = '3bfcb536c8'`; `MSVS_VERSIONS` lists **2026 and 2022** | MEASURED `build/vs_toolchain.py` at the same tag |
| build-tools remaps that hash | `GYP_MSVS_HASH_3bfcb536c8: '8254f4cd2f'`, base URL `https://dev-cdn-experimental.electronjs.org/windows-toolchains/_` | MEASURED `src/utils/depot-tools.ts` at `ed66b881` |
| Linux sysroot | Debian bullseye sysroot from `commondatastorage.googleapis.com/chrome-linux-sysroot` | MEASURED `build/linux/sysroot_scripts/sysroots.json` at the tag |
| Node.js for building | ≥ 22.18.0 | SOURCED `docs/development/build-instructions-macos.md` / `-windows.md` on `46-x-y` (raw.githubusercontent.com/electron/electron/46-x-y/…) |

### 3.2 Per OS – what BUILD.md says vs what is true

| OS | BUILD.md claim | Verdict | Basis |
|---|---|---|---|
| macOS | Xcode with macOS 27.2 SDK or newer; proven Xcode 27.3 | Correct | Chromium pin 27.2 (MEASURED); report |
| macOS | "build-tools downloads the exact SDK Electron pins by itself" | **Unproven.** The report shows the build used the installed Xcode 27.3 SDK, not a downloaded one. Electron's macOS doc only mentions a build-tools Xcode folder in a troubleshooting note | Report (MEASURED); SOURCED build-instructions-macos.md |
| macOS | Rosetta optional | Correct for arm64 | Report |
| macOS | Metal toolchain needed | Kept; preflight checks it | `build-macos.sh` |
| Windows | Packaged toolchain is the default; no local VS needed | Correct, proven | Report; `depot-tools.ts` |
| Windows | With `-UseLocalVs`: VS **2026** required | **Too strict.** Chromium 160 still lists VS 2022 in `MSVS_VERSIONS`. Whether 2022 still compiles 160 was not tested | MEASURED `vs_toolchain.py` |
| Windows | Electron's own doc "still says VS 2019/2022 – out of date" | Correct – the `46-x-y` doc still says VS 2019/2022 | SOURCED build-instructions-windows.md on 46-x-y |
| Windows | Short real root (a one-letter folder at a drive root), no subst, no junction | Correct and proven (error 206 at 280 chars; subst failed) | Report |
| Windows | Default root folder named `b` | **Should change to `e`.** BUILD.md itself says `\b` becomes a control character in some spec code (seen in the report). The script default is still `b` | `build-windows.ps1` line 12; report |
| Windows | Defender exclusion (admin) | Needed. The report could not confirm it was in place (needs admin to read) | Report |
| Linux | Ubuntu 24.04 is "what Chromium documents" | Only **Fedora 45** was proven. The Ubuntu path (`install-build-deps.sh`, apt `minisign`) has never run | Reports |
| Linux | `sudo apt-get install minisign` | **Gives the wrong version.** Ubuntu 24.04 ships minisign 0.11, 26.04 ships 0.12 – both cannot verify the existing SLH-DSA keys (§ 6) | SOURCED https://packages.ubuntu.com/search?keywords=minisign |
| Linux | `vm.max_map_count ≥ 262144` | Kept; Fedora default is 1,048,576 | Report |
| All | Time: "release build 6–10 h on the Mac (estimate)" | **Stale.** Measured about 3 h | § 2 |
| All | Disk: 250 GB free, stop below 200 GB | Conservative but fine for **one** line. Two lines at once (46 shipped + 48 being ported) need about 300–360 GB per machine (INFERRED from 125–180 GB per root) | § 2 |
| All | Memory: 32 GB works, 64 GB recommended | Correct (Linux proved 32 GB with 14 jobs) | Report |
| All | "sync … about 33 GB" | That figure came from the PR's older Chromium 155 build. The measured whole root is 125–180 GB | README; reports |

### 3.3 Release build settings

- `release.gn` sets `is_official_build = true`, `is_component_ffmpeg = true` and points V8 at Electron's PGO profile. `all.gn` sets `proprietary_codecs = true`, `ffmpeg_branding = "Chrome"`, `enable_widevine = true` (SOURCED https://raw.githubusercontent.com/electron/electron/46-x-y/build/args/release.gn and `all.gn`). BUILD.md's description matches. It does not mention Widevine.
- **PGO profiles come from Electron's server.** The `46-x-y` DEPS has four gclient hooks that run `script/pgo/download-profiles.py`. It downloads from `https://dev-cdn-experimental.electronjs.org/pgo/` (override `ELECTRON_PGO_CDN_URL`) and checks a sha256 (SOURCED, DEPS and script on `46-x-y`). The older plan's open point "can outsiders fetch the profiles?" is now answered: yes. The sync stops with an error when a download fails, and all three syncs passed (INFERRED from the script and the reports).
- Electron builds its own `LICENSES.chromium.html` (`generate_about_credits = false` with a note that `//electron:chromium_licenses` builds it) – relevant to the legal duty (SOURCED `all.gn`).
- The macOS arm64 snapshot-toolchain argument matches Electron's CI (BUILD.md; not re-checked against Electron's CI files today).

---

## 4. Build system options: siso, reclient, remote cache, local caches

| Option | Status | Fits us? | Basis |
|---|---|---|---|
| **siso, local** (what we run) | build-tools' `e build` runs siso. `--remote-build` accepts `siso` (default), `reclient` or `none`; we pass `none` | Yes – proven on three machines | SOURCED https://github.com/electron/build-tools README; `common.sh` `step_init` |
| **Electron's remote build cluster** | "restricted to Electron Maintainers" | No | SOURCED `docs/development/reclient.md` on `46-x-y` |
| **Electron's "Cache Only" token** | "Non-maintainers … can sign in to receive a `Cache Only` token … access to the cache-only CAS backend" | **Maybe – owner's call.** Could cut a rebuild a lot, because most of Chromium is unchanged by our patches (INFERRED). Costs: the doc describes reclient, and whether the token works with siso through build-tools today is not documented; and it trusts Electron's cache for **shipped** binaries – the same trust we already give stock Electron, but now inside our own release (INFERRED). Safer use: only for the weekly compile canary, never for release builds | SOURCED reclient.md |
| ccache / sccache | Chromium's docs say ccache is not useful with siso | No | Earlier research cites Chromium's Linux doc; not re-read today |
| **Keep the output folder** (incremental builds) | Scripts never delete `out/Release`; disk check skipped when it exists | Yes – the main cache we have | `common.sh` lines 129, 208–209 |
| **Shared git cache** `GIT_CACHE_PATH=<root>/git-cache` | Set by `write_gn_args` | Yes | `common.sh` line 170 |
| Sharing the git cache between machines over SMB | Electron documents it, one user at a time | Not worth it for three separate OSes | SOURCED build-instructions-gn.md |

**How much incremental builds help (INFERRED).** Nearly every Electron security release moves the Chromium version. That touches headers used everywhere, so most updates will be close to a full rebuild (~2–3 h). Incremental gains are biggest when only our series or an Electron-side file changes (the measured 2–8 min rebuilds after fix 6).

---

## 5. Reproducibility and provenance

| Finding | Evidence | Why it matters |
|---|---|---|
| **No published binary came from a clean run of the final series.** Every machine hot-patched its build tree (fix-3 typings, fix-6 fullscreen) and resumed `--from build` | All three reports, WARNINGS (MEASURED) | The claim "this release = series commit `09065a6` + upstream" rests on tree equality checked by hand, not on a clean build. Before shipping, one clean `--from checkout` run per platform should reproduce it |
| **Patched-commit ids differ per machine for the same tree.** mac `f274706d`, Windows `ba268fe5`, Linux `6b423194`; trees match (`d78af046`, stated in mac and Windows reports) | Release BUILD-INFO files (MEASURED) | `port.sh` sets author and date only for the PR picks. The fix-3, fix-6 and Chromium-patch commits get the current time, so ids never repeat. Fix: fixed `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE` in `port.sh`, and record the **tree** hash in BUILD-INFO |
| **The Windows BUILD-INFO has a `kit_commit` field no committed script writes** | `grep -rn kit_commit build/` finds nothing; `git log -S kit_commit` empty (MEASURED) | The file was edited by hand or written by an uncommitted script. Published provenance must come from committed code only |
| **`series_repo_commit` is read at package time, not checkout time** | `step_package`: `git -C "$REPO" rev-parse HEAD` (`common.sh` line 256). Linux report: series built from `09065a6`, kit at publish `56699c02` | If the clone moves between checkout and package, BUILD-INFO names the wrong source. Fix: save the commit to `state/` at checkout and read it from there |
| **The release tag targets the HEAD of whichever machine created the release first** | `step_publish` `--target "$head"` (line 327); today it is `09065a6` (MEASURED `gh release view`) | Correct today by luck. Should target the saved checkout commit and refuse if machines disagree |
| `node-v…-headers.tar.gz` is not byte-identical across platforms | Windows report: own copy 358,587 bytes vs 358,611 on the release | Harmless (first upload wins and only one checksum file lists it), but it shows the build is not bit-for-bit reproducible |
| Bit-for-bit reproducible builds | Not attempted; not required by the GPL | Earlier plan; INFERRED. "Anyone can rebuild it" (pinned refs + scripts) is the realistic bar, and the first two rows above break even that |
| Outside download points a rebuild depends on | Chromium/Google git and storage; `dev-cdn-experimental.electronjs.org` (Windows toolchain, PGO); GitHub | MEASURED from DEPS, `depot-tools.ts` | An old release may become impossible to rebuild if Electron removes old toolchain or PGO files. Mitigation: mirror the toolchain package hash and PGO files used for each shipped release into the release (or a private store) – an owner decision on size |

---

## 6. Outputs, hashing and signing

### 6.1 What a release holds (MEASURED, `gh release view v46.0.0-beta.5-erfana.1`)

Per platform: `electron-v<ver>-<plat>.zip`, `chromedriver-…zip`, `mksnapshot-…zip`, `BUILD-INFO-<plat>.json`, `SHASUMS256-<key-plat>.txt` + `.minisig`. Plus one `node-v<ver>-headers.tar.gz` and, from Windows, `node-v<ver>-win-x64.lib`. 20 assets, pre-release, tag at `09065a6`.

**Missing compared with stock Electron releases (INFERRED; the full stock asset list was not re-read today):** debug symbols (`*-symbols.zip`, `*-dsym.zip`, `*-pdb.zip`), `ffmpeg-*.zip`, `electron.d.ts`. Symbols matter: without them a crash dump from an Erfana user cannot be read. The build already makes them (`release_build` target, BUILD.md § 1), so publishing is cheap – but they are large.

### 6.2 Checksums and keys

| Item | Today | Basis |
|---|---|---|
| Checksum files | One per platform, `<sha256> *<file>` format, sorted | `common.sh` lines 348–349 |
| Keys | One minisign key per machine; macOS **Ed25519** ("minisign public key"), Windows and Linux **SLH-DSA** ("minisign2 public key") | MEASURED – the build repo's public key files |
| Verification today | All three verify with minisign 2.0.1 on the Mac, given `-x <file>.minisig` | MEASURED (`minisign -V … -x …` → "Signature and comment signature verified") |
| minisign 2.x behaviour | New keys are SLH-DSA by default; Ed25519 with `-E`; signatures default to `<file>.minisig2`; "Minisign 0.12 and earlier can't verify SLH-DSA signatures" | SOURCED https://github.com/jedisct1/minisign/releases (2.0.0, 2.0.1) |
| Ubuntu packages | noble 0.11, resolute 0.12 | SOURCED packages.ubuntu.com |
| Erfana's release CI | Installs minisign with `sudo apt-get install -y minisign` | MEASURED `.github/workflows/release.yml:216-220` |

**Gaps (ranked):**

1. **Consumers on Ubuntu cannot verify two of three platforms.** Erfana's CI (and the required Linux e2e job, which will need the Linux zip) runs on Ubuntu. Two fixes: (a) re-key Windows and Linux with Ed25519 (`-E`), so every minisign version works; or (b) install minisign 2.x from a pinned, hash-checked release binary everywhere we verify. (a) is simpler; (b) keeps post-quantum signatures. **Owner decision.** Either way, Erfana should pin the sha256 of each zip in its own repo, which does not depend on minisign at all (ADR 0014 decision 13 already says "Erfana pins their hashes").
2. **COORDINATOR.md § 3 verify command omits `-x`.** `minisign -V -p … -m SHASUMS256-$K.txt` makes minisign 2 look for `.minisig2` (not present) and minisign 0.x fail on the SLH-DSA keys. BUILD.md § 4 says always pass `-x`; COORDINATOR.md contradicts it (MEASURED, text of both).
3. **Three keys, no root of trust.** A consumer must hold three public keys. Erfana should commit the zip hashes in **its own** repo, so a change there is a reviewed Erfana commit.
4. Signing keys: kept as today (owner decision D-08).
5. **`@electron/get` mirror mode will not work as-is.** It downloads a file named `SHASUMS256.txt` from the mirror unless a `checksums` object is passed (MEASURED `node_modules/@electron/get/dist/index.js:23-50`). Our releases have only `SHASUMS256-<platform>.txt`. Not a problem if Erfana uses `electronDist` (recommended), which accepts a folder of zips named `electron-v${version}-${platformName}-${arch}.zip` (MEASURED `node_modules/app-builder-lib/out/configuration.d.ts:478-483`).

### 6.3 Code signing of the binaries

- Stock Electron for macOS is **ad-hoc, linker-signed** – no Team ID (MEASURED `codesign -dv node_modules/electron/dist/Electron.app` → `Signature=adhoc`, `flags=0x20002(adhoc,linker-signed)`). Our build is the same kind of thing, so electron-builder's Developer ID signing and notarization should treat it the same (INFERRED; **not yet tested** with a self-built framework – do one signed, notarized dry run before the first release).
- Windows: Erfana signs through Azure Artifact Signing in electron-builder; `electron-builder.yml` has no `signExts`, so DLLs stay unsigned, as with stock (MEASURED). A never-seen Chromium build may draw more antivirus suspicion than stock (INFERRED).

---

## 7. Publishing to `qodeca/erfana-electron`

| Check | Finding | Basis |
|---|---|---|
| Repo | Public, not archived, ~35 MB of git | MEASURED `gh repo view` |
| Releases | The Electron build is a pre-release. The repo's "Latest" release is the PR CI backup (`pr54314-ci-builds-2026-12-17`), whose assets "expire on GitHub's CI on 2026-12-23" (README) – those copies are the backup | MEASURED `gh release list`; README |
| Asset size limit | GitHub caps a release asset at 2 GB (the repo already split a 4.4 GB tarball for this reason). Our largest asset is 165 MB | README; release list |
| **Re-publish can overwrite a promoted release** | `step_publish` uploads with `--clobber` and never checks `isPrerelease`. After the owner clears the pre-release flag, a rerun of `--only publish` would silently replace shipped binaries (Erfana's pinned hashes would then catch it) | MEASURED `common.sh` lines 320–358 |
| Write access on each machine | `gh auth login` with write access to the repo. An agent runs with the owner's token, which most likely reaches every Qodeca repo (INFERRED – I did not read tokens). Prefer a fine-grained token limited to `qodeca/erfana-electron`, contents: write | BUILD.md § 3; agent prompts |
| Release created before all platforms finish | Visible as a pre-release with partial assets; acceptable | `step_publish` |

---

## 8. The three owner machines and the 3-day limit (no CI runners)

| Step | Time (one platform, no conflict) | Basis |
|---|---|---|
| Owner starts a session and pastes the agent prompt | Depends on the owner | COORDINATOR.md § 1 step 3 |
| `port-check.sh` on the new tag | ~1 minute | PORT-REPORT § 1 (MEASURED by its author) |
| Sync (Chromium moved) | 40–104 min | § 2 |
| Compile | ~2–3 h | § 2 |
| G7 + G1 | 3–10 min (when the machine stays awake) | § 2 |
| Publish + verify | 3–5 min | § 2 |
| **Machine time, three in parallel** | **About 3–5 h**, the Mac last | INFERRED from § 2 |

- **The 3-day limit (ADR 0014 decision 6) fits on timing,** but only if someone notices the upstream release and starts three sessions. Nothing watches for new Electron tags today; `port-check.sh` exists but nothing runs it on a schedule (I did not find a scheduler in the repo; I did not check the machines' cron or launchd).
- The Mac's first G1 run took 410 minutes because the machine slept or throttled background work ("passed in an awake targeted rerun"). Keep the Mac awake during G1 (`caffeinate`) – a cheap script fix (INFERRED from the report).
- **A cheap watcher fits within the ADR:** `port-check.sh` needs no compile, so a daily job (launchd on the Mac, or a free GitHub-hosted runner on the public repo) could run it on the newest 46 tag and `main` and open an issue on failure. Whether a GitHub-hosted runner breaks "no self-hosted CI runners / nothing rented" is an **owner question** (it is free and not self-hosted).

---

## 9. Errors and gaps in BUILD.md and the scripts – full list

| # | Where | Problem | Severity | Fix |
|---|---|---|---|---|
| 1 | Keys / § 4, `release.yml` | SLH-DSA keys cannot be verified by Ubuntu's minisign (0.11/0.12) | High | Re-key with `-E`, or pin minisign 2.x; Erfana pins zip hashes |
| 2 | Reports | No clean from-zero build of the final series; all three were hot-patched | High | One clean `--from checkout` per platform before shipping; compare zip contents |
| 3 | Win BUILD-INFO | `kit_commit` written outside committed code | Medium | Only scripts write BUILD-INFO; add `kit_commit` to the scripts if wanted |
| 4 | `port.sh` | Non-fixed commit dates → different patched-commit ids per machine | Medium | Fixed dates; record tree hash |
| 5 | `step_package`, `step_publish` | Series commit read at package/publish time | Medium | Save at checkout; tag that commit |
| 6 | `step_publish` | `--clobber` can replace assets on a promoted release | Medium | Refuse when `isPrerelease` is false |
| 7 | COORDINATOR.md § 3 | Verify command lacks `-x …minisig` | Medium | Add `-x` |
| 8 | ADR 0014 d13, update-process doc | Say one `SHASUMS256.txt` / CI-hosted signing; reality is three files, three machine keys | Medium | Amend ADR / docs |
| 9 | BUILD.md § 2 | 6–10 h estimate stale (measured ~3 h on the Mac) | Low | Replace with measured numbers |
| 10 | BUILD.md § 3 Linux | Ubuntu path never run; apt minisign wrong version | Low | Mark Fedora as the proven host; give the minisign 2 install |
| 11 | `build-windows.ps1` default root | Folder `b` despite the documented `\b` escape risk | Low | Default `e` for new machines |
| 12 | BUILD.md § 3 Windows | `-UseLocalVs` demands VS 2026; Chromium 160 also lists 2022 | Low | Say "2026 (proven); 2022 listed by Chromium, untested" |
| 13 | `step_preflight` | Free-disk check is skipped entirely once `out/` exists | Low | Keep a smaller floor (e.g. 60 GB) for incremental runs |
| 14 | BUILD.md § 3 macOS | "build-tools downloads the exact SDK" not shown by the build | Low | Remove or prove |
| 15 | macOS script | Incremental rebuild lost framework symlinks; only G7 caught it | Low | After build, check `Versions/Current` symlinks in `dist.zip` (`unzip -Z`) |
| 16 | Release contents | No symbols; crash dumps cannot be read | Low–Medium | Publish symbol zips (or keep them privately per release) |
| 17 | Outside dependencies | `dev-cdn-experimental.electronjs.org` for the toolchain and PGO undocumented | Medium | Document; mirror the files for each shipped release |
| 18 | Test gates | G3 (Surface Embed probe) is manual and macOS-only; G4–G6 depend on an Erfana consumer that does not exist yet | Medium | Out of this area; flag for the testing plan |
| 19 | Target ref | Built `beta.5`; `beta.6` exists; `46-x-y` now pins Chromium 160.0.8195.45 | Info | Run `port-check.sh v46.0.0-beta.6` and later `v46.0.0`; the series must be re-checked on every Chromium bump |
| 20 | Input given to this review | The task said the port was "NOT compiled". That is stale: the port was compiled and published on 2026-12-18 | Info | – |

---

## 10. What the Erfana side still needs (pipeline view only)

- Nothing in Erfana consumes the own build today: no `electronDist`, no install script, no pinned hashes; `package.json` still has `electron ^44.9.0` and `postinstall` runs stock `install-electron` (MEASURED grep of the repo and `package.json:60,129`).
- Needed: a pinned list (version → sha256 per zip, plus the key ids) committed in Erfana; a script that downloads, checks and unpacks for dev and e2e (`ELECTRON_OVERRIDE_DIST_PATH`); `electronDist` pointing at the checked zips for packaging; minisign 2.x (or Ed25519 keys) in CI. The update-process research describes this design; it is still the right one (INFERRED).

---

## 11. Questions for the owner

1. Re-key the Windows and Linux machines with Ed25519 (`-E`) so any minisign can verify, or keep post-quantum keys and install minisign 2.x everywhere we verify? (Recommended: Ed25519 plus hashes pinned in Erfana – simplest, and the pinned hashes are the real check.)
2. May a free GitHub-hosted runner on the public repo run the daily `port-check.sh` watcher and open an issue on failure? It compiles nothing and is not self-hosted. (Recommended: yes – it is the only way to meet the 3-day limit without you watching release feeds.)
3. Use Electron's "Cache Only" remote cache token for the weekly compile canary only (never for release builds)? (Recommended: try it for the canary only.)
4. Publish debug symbols with each release (large) or keep them privately per release? (Recommended: keep privately at first; publish only if crash reports become a workflow.)
5. Should each shipped release also carry a copy of the Windows toolchain hash and PGO files it used, so it can be rebuilt if Electron's experimental server removes them? (Recommended: record the hashes in BUILD-INFO now; mirror the files only for releases that ship in Erfana.)

---

## Challenge review

**Reviewer:** adversarial check, 2026-12-19. I tried to refute each key claim from primary sources. Read only; nothing else in this file was changed. Tags as above: MEASURED (command run today), SOURCED (URL), INFERRED.

### Result in short

- 18 key claims checked. **13 hold**, **5 are weak** (true in part, or the source does not say quite what the report says). No key claim is wholly wrong.
- Two side claims in the body are **wrong**: the `--remote-build` choices (§ 4) and the cause given for the differing patched-commit ids (§ 5).
- Most important addition: the Windows `BUILD-INFO` was hand-edited in **two** fields, not one – `series_repo_commit` too.

### Claims that hold (re-measured or re-sourced today)

| # | Claim | My check |
|---|---|---|
| 1 | Release is a pre-release, 20 assets, tag at `09065a6`; all three checksum files verify with `-x` | MEASURED: `gh release view … --json isPrerelease,targetCommitish,assets` → `true`, `09065a6ef1…`, 20 assets; `git ls-remote` tag → `09065a6`; `minisign 2.0.1 -V -p <public key> -x … -m …` → "Signature and comment signature verified" for all three |
| 4 | minisign 2 makes SLH-DSA keys by default; 0.12 and earlier cannot verify; noble 0.11, resolute 0.12 | SOURCED: `gh release view 2.0.0 -R jedisct1/minisign` body ("Minisign 0.12 and earlier can't verify SLH-DSA signatures"); packages.ubuntu.com exact search: noble 0.11-1, resolute 0.12-1build1, and also 26.10 "stonking" 0.12-1build2 – no Ubuntu release has 2.x |
| 5 | Windows and Linux keys are minisign2; macOS key is Ed25519 | MEASURED: header lines of the three public key files |
| 7 | All three builds hot-patched; patched-commit ids differ, trees match | MEASURED: all three report WARNINGS; tree `d78af046` named in all three reports (Linux: "tree b3e9e47e -> d78af046") |
| 8 | No committed script writes `kit_commit` | MEASURED: `grep -rn kit_commit` in the backup → nothing; `git log --all -S kit_commit` → nothing; backup `main` = remote `main` = `f150360` (`git ls-remote`) |
| 9 | `step_publish` uses `--clobber`, never checks `isPrerelease` | MEASURED: `common.sh` 320–358; the Windows script does the same (`build-windows.ps1` line 444) |
| 10 | Electron 46: stable 2027-01-05†, EOL 2027-06-22†, M160, Node 26.15.0; beta.6 newest; `46-x-y` pins 160.0.8195.45 / v26.15.1 | SOURCED: releases.electronjs.org/schedule; MEASURED: `git ls-remote --tags` (beta.1–beta.6, no `v46.0.0`), `46-x-y` DEPS |
| 12 | PGO profiles from `dev-cdn-experimental.electronjs.org/pgo/` with a sha256 check | SOURCED: `download-profiles.py` on `46-x-y`. Nuance: the hash is checked only when the state file carries one ("legacy hash-less form" is still accepted). MEASURED: the state files on `46-x-y` **and** at tag `v46.0.0-beta.5` both carry a sha256, so the claim holds for our builds |
| 13 | Remote cluster is maintainers only; non-maintainers can get a cache-only token | SOURCED: `docs/development/reclient.md` on `46-x-y`, lines 6–9 |
| 14 | `ed66b881` is today's build-tools HEAD | MEASURED: `git ls-remote https://github.com/electron/build-tools.git HEAD` → `ed66b88160bd…` |
| 15 | Stock macOS Electron is ad-hoc, linker-signed, no Team ID | MEASURED: `codesign -dv` on app and framework → `Signature=adhoc`, `TeamIdentifier=not set`. Scope: measured on stock **44.9.3** only (the installed package), not on stock 46 |
| 16 | `@electron/get` needs `SHASUMS256.txt` or `checksums`; `electronDist` accepts a folder of correctly named zips | MEASURED: same lines; also `ElectronFramework.js` 172–201 |
| 17 | Erfana does not consume the own build | MEASURED: `package.json:60,129`; no hit for `electronDist`, `ELECTRON_OVERRIDE_DIST_PATH` or `erfana-electron` in `src`, `scripts`, `e2e`, `.github`, `electron-builder.yml` |

### Weak claims

| # | Claim | Why weak |
|---|---|---|
| 2 | Timings and "disk used about 179/125/147 GB" | The three disk numbers use **two different methods**. macOS and Windows are free-space drops (632→453, 795→670), which count anything else written to that disk during a 650-minute session. Linux "147 GB" is the root's own size; its free-space drop was only **88 GB** (461→373, Linux report line 6). So "125–180 GB per root" mixes measures. Compile sums include failed runs (Mac 121 min run failed); the report says so in § 2, but the summary line "A full release build took about 2–3 hours" reads as a clean-run fact. No clean single-run compile time exists yet |
| 3 | "BUILD.md's 6–10 h and 'about 33 GB' sync figure are stale" | 6–10 h: fair – BUILD.md's 6–10 h is compile only (sync is listed separately as 1–2 h), and the measured compile sums are 2.1–3.1 h. **33 GB: not shown.** BUILD.md calls 33 GB the *sync* (source); its own § 3 line splits disk into ~35 GB source + 16–30 GB git cache + 100+ GB output. The reports measure only the whole root, so they cannot prove the source figure wrong. Comparing 33 GB with a 125–180 GB whole root is apples to oranges |
| 6 | "release.yml installs minisign via apt-get" – and so "could not verify the Windows and Linux files as things stand" (§ 1, § 6.2) | The line is right (MEASURED `release.yml:216-220`, job `finalize`, `ubuntu-latest`). But that minisign **signs** Erfana's own `SHA256SUMS` (line 299); no job verifies Electron zips, and release.yml has no Linux build at all (`needs: [prepare, build_mac, build_win]`). The gap is real for a **future** consumer step, not for the CI "as things stand". Which Ubuntu `ubuntu-latest` is today was not checked (INFERRED noble) |
| 11 | Chromium 160 asks for macOS SDK 27.2, Windows SDK 10.0.28000.0, hash `3bfcb536c8` (VS 2026 and 2022); remap to `8254f4cd2f` | Values are right (MEASURED Gitiles at `160.0.8195.45`; `depot-tools.ts` line 130). Two gaps: (a) `mac_sdk.gni` says the 27.2 pin applies to the **hermetic** Xcode path only; with `use_system_xcode` (what the Mac build did, SDK 27.3) the SDK is any version ≥ `mac_sdk_min`. So "asks for 27.2" is not a requirement for our builds. (b) `MSVS_VERSIONS` lists **2026, 2022 and 2019**, not just 2026 and 2022 – being listed there is version detection, not proof a version can compile 160 |
| 18 | 3-day limit feasible on machine time, gated by the owner | Labelled INFERRED, which is right, but it counts only the happy path. It leaves out: a security release that breaks the series (UPDATE.md rework on the Mac, then three rebuilds – the beta.5 build itself needed two hotfix rounds and took ~650 min wall time on the Mac); the coordinator's independent verify (COORDINATOR.md § 3); the manual macOS-only G3 probe; and the Windows sync alone at 104 min. A realistic bound should be stated as a range with the broken-series case |

### Wrong side claims in the body

| Claim | Evidence |
|---|---|
| § 4: "`--remote-build` accepts `siso` (default), `reclient` or `none`" | SOURCED/MEASURED: build-tools README at `ed66b881` line 129: "`siso` (default) or `none`"; `src/e-init.ts` lines 168–172 `.choices(['siso', 'none'])`. `reclient` survives only as a config-file value (README line 790) |
| § 4: "whether the token works with siso through build-tools today is not documented" | `src/e-init.ts` line 169 at `ed66b881`: "The "siso" mode will fall back to cache-only depending on the auth provided". So cache-only with siso **is** the documented path. This also means a release build that does not pass `none` could silently use Electron's cache if a token is present – the scripts should keep forcing `none` for release builds |
| § 5: "`port.sh` sets author and date only for the PR picks. The fix-3, fix-6 and Chromium-patch commits get the current time, so ids never repeat" | MEASURED `tools/port.sh`: the PR picks pass `--author` and `--date` (author date) only; the **committer** date is never fixed (no `GIT_COMMITTER_DATE` anywhere), so ids diverge from the very first pick, not only at fix 3. And the final published ids differ chiefly because the two hotfixes were committed **by hand** on each machine (Windows report: "committed there as Qodeca"), not by `port.sh`. The fix (fixed author **and** committer dates; record the tree hash) stays right |

### What the report missed

1. **The Windows `BUILD-INFO` was hand-edited in two fields, not one.** `build-windows.ps1` line 346 writes `series_repo_commit = git rev-parse HEAD` at package time. The Windows report says the kit at package time was `3ae16f8b`, so the script would have written `3ae16f8b`. The published file says `series_repo_commit: 09065a6` **and** `kit_commit: 3ae16f8b` (MEASURED: downloaded `BUILD-INFO-win32-x64.json`). So the published provenance field was rewritten by hand too. The Linux file shows the same mismatch from the other side: its `series_repo_commit` is `09065a6`, but its report says the kit at publish time was `56699c02` – also not what the script would write at package time unless packaging ran before the clone moved (INFERRED; the Linux log was not read).
2. **The Windows script has the same flaws as `common.sh`.** Package-time `series_repo_commit` (line 346), `--target $head` and `--clobber` (lines 420–444). Any fix must land in both scripts; § 9 names only `common.sh` steps.
3. **`electronDist` alone is not enough.** electron-builder names the zip it looks for from the Electron version it detects (by default the installed `electron` npm package, today 44.9.3). A switch needs `electronVersion` set to the own build's version, or a matching `electron` package (INFERRED from `configuration.d.ts` 478–483; not tested).
4. **The weekly "build" canary of ADR 0014 decision 3 has no machine to run on.** The report covers the daily `port-check.sh` watcher but not that decision 3 also asks the canary to report patches that "no longer … build" – a compile, which ADR decision 13 rules out on rented or CI runners. That is an ADR inconsistency the owner must settle.
5. Signing keys: kept as today (owner decision D-08). Pinning zip hashes in Erfana (the report's gap 3) is the trust anchor.

### Verdict

The report is sound on facts that can be measured. Its biggest risks (SLH-DSA keys vs Ubuntu minisign, no clean from-zero build, hand-edited provenance, `--clobber` on a promoted release) all hold. Correct the disk numbers, the "33 GB stale" line, the SDK-pin wording, the `--remote-build` choices and the commit-id cause before the plan relies on them.
