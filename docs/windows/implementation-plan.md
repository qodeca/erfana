# Windows implementation plan

> **Note**: issue and PR numbers, commit SHAs, release tags and CI run links below predate the 2026-06 open-source migration and no longer resolve on `qodeca/erfana`; they are retained as provenance.

Phased roadmap for bringing Erfana to full Windows parity. Each phase ends with a concrete manual verification on Windows 11.

See [`gap-analysis.md`](gap-analysis.md) for the full finding-by-finding inventory and severity ratings referenced here (B1–B6, M1–M10, m1–m6).

---

## Status snapshot

*Last updated 2026-12-30, anchored on v0.30.0-beta.1 (beta, release prepared 2026-12-30 from `develop` `d59dc307`). v0.30.0-beta.1 is the first release on Erfana's own engine (Electron 46) and the first with the built-in browser. Windows-relevant scope: a prompt send checks what runs in the terminal at that moment, a long prompt waits longer before Enter ([#692](https://github.com/qodeca/erfana/issues/692)), and prompts sent from the Windows build no longer carry Windows line endings. A full `npm run test:e2e` in the Windows VM on 2026-12-30 ([#733](https://github.com/qodeca/erfana/pull/733)): 983 passed, 166 skipped, 1 failed (`clipboard-lock.e2e.ts:47`), which then passed 4 of 4 alone. No install of the signed `setup.exe` is recorded yet. The prior v0.24.1 anchor note follows. v0.24.1 (release prepared 2026-11-07 from `develop` `7d588b07`). v0.24.1 carries Windows-relevant scope: Ctrl+V, Ctrl+Shift+V and Shift+Insert paste in the terminal on Windows ([#463](https://github.com/qodeca/erfana/issues/463)), a long prompt pasted into the terminal waits for the output to go quiet before Enter instead of a fixed 200 ms ([#449](https://github.com/qodeca/erfana/issues/449)), and open previews keep following their file after a Windows write that leaves it missing or locked for a moment ([#464](https://github.com/qodeca/erfana/issues/464)). v0.24.1 was released on 2026-11-07 (tag `v0.24.1` on `main` `5aea6064`, release run [42367300364](https://github.com/qodeca/erfana/actions/runs/42367300364), after a green dry-run); `erfana-0.24.1-setup.exe` is published with it. The advisory `Windows checks` job on the release commit passed after one re-run of the `M-006` timer flake (see [`known-flakes.md`](known-flakes.md)). No Windows-host run and no install of the signed v0.24.1 `setup.exe` are recorded yet. The prior v0.24.0 anchor note follows. v0.24.0 (release prepared 2026-11-02 from `develop` `dab83789`). v0.23.0 was tagged but never published: its tag run's macOS build ran out of Node heap in `electron-vite build` while the Windows leg passed ([#427](https://github.com/qodeca/erfana/pull/427) raises the bundle step's heap to 4 GB and pins Node 24.22.1 on both legs), so v0.23.1 ships the v0.23.0 scope below. v0.23.0 carries Windows-relevant scope: the project tree now shows a file created before a folder's watch opened, which on Windows each folder's watch does a moment after the first read (`0f704ec6`); Electron 44.9.3, vitest 5 and Mermaid 12.2.0, verified on a Windows host on the `feature/windows-verify-post-v0.22.0` branch (merge `1d814e05`), which also fixed three Windows-host e2e failures and stopped Windows window occlusion from freezing the covered app in two-worker e2e runs (`81a5120a`, `5207067d`); and HTML Preview comments, a cross-platform feature that keeps the Windows mark of the web when it rewrites a file. On 2026-10-27 the `html-preview-drag-freeze` e2e flake returned on a Windows 11 ARM VM and reproduced on unchanged `develop`, so it is not caused by the comments work (see [`known-flakes.md`](known-flakes.md)). No Windows-host run of the release commit itself and no install of the signed v0.23.1 `setup.exe` are recorded yet. The prior v0.22.0 anchor note follows. v0.22.0 (released 2026-10-25, tag `v0.22.0` on `main` `5abf0f43`; validated before tagging, on `develop` `6b746b73`). v0.21.0 was never released, so v0.22.0 is the first Windows release since v0.20.1 and also ships the v0.21.0 scope in the note below. The first signed Windows build of v0.22.0 ran in release run [40177624416](https://github.com/qodeca/erfana/actions/runs/40177624416): every job that ran passed (the failure-cleanup job was skipped), and `erfana-0.22.0-setup.exe` is published with the release. The dry-run before it, [40172951976](https://github.com/qodeca/erfana/actions/runs/40172951976), had failed in Build Windows: once Azure had signed `Erfana.exe`, the `afterSign` step read its embedded asar integrity again and `resedit` refused the signed file (`Parsing signed executable binary is not allowed by default.`). [#407](https://github.com/qodeca/erfana/pull/407) passes `ignoreCert` to that read-only check (`readEmbeddedAsarIntegrity` in `scripts/fuses.js`) and adds a test that parses node-pty's signed `OpenConsole.exe` with the real `resedit`, so a mock can no longer hide it. The v0.22.0 Windows validation ran in two waves and a final pass on a Windows 11 25H2 host ([Wave 1 report](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-10-19-windows-v0.22.0-wave1-report.md), [Wave 2 report](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-10-23-windows-v0.22.0-wave2-report.md), [final validation](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-10-24-windows-v0.22.0-final-validation.md)): every PR in the release got a Windows check. The Windows-relevant scope includes a signed Whisper manifest checked without native BLAKE2b and pinned model hashes on the new download host ([#331](https://github.com/qodeca/erfana/pull/331), [#338](https://github.com/qodeca/erfana/pull/338)), no `soffice` launch on Windows to detect LibreOffice (`ea0c2ae8`), typographic single quotes escaped in PowerShell paths ([#327](https://github.com/qodeca/erfana/pull/327)) and one taskbar icon, because the runtime AppUserModelID now matches the installer ([#330](https://github.com/qodeca/erfana/pull/330)). Asar integrity with the `OnlyLoadAppFromAsar` and embedded-integrity fuses ([#324](https://github.com/qodeca/erfana/pull/324)) passed its Windows checks and is merged. The final pass also covers the terminal start and teardown rework with a screen-reader mode ([#354](https://github.com/qodeca/erfana/pull/354), [#355](https://github.com/qodeca/erfana/pull/355), [#358](https://github.com/qodeca/erfana/pull/358)), the `whisper-build-v1.8.4-erfana2` engine with install, upgrade and cancel ([#373](https://github.com/qodeca/erfana/pull/373), [#360](https://github.com/qodeca/erfana/pull/360)) and the layered directory watcher ([#375](https://github.com/qodeca/erfana/pull/375)). The final gate on `6b746b73` passes on this host: lint, `lint:css`, the design check, typecheck, `test:cov`, the build and the full e2e run ("365 passed", 2 skipped) all exit 0. It first found a false "Failed to Load Project" toast after two quick project opens, fixed in [#379](https://github.com/qodeca/erfana/pull/379). Not run, by owner decision or because the host cannot: NVDA and Narrator, the Explorer drop into the terminal, real display scaling, IME typing, the LibreOffice not-found case, the symbolic-link path fact, T1 on `subst`/UNC and T2, and the signed build (see the Wave 2 report § 6 and § 8). The host has no Azure signing credentials; the signed build has since run in the release run above, but no install of the signed `setup.exe` on a Windows host is recorded yet. The prior v0.21.0 anchor note follows (v0.21.0 was never released; its scope shipped in v0.22.0). v0.21.0 carries Windows-relevant scope: the Windows-only Whisper zip download is unpacked with `yauzl` directly and refuses symbolic-link entries ([#165](https://github.com/qodeca/erfana/issues/165)), Electron 39 → 44.9.0 moves the `postinstall` and CI setup to the `install-electron` bin, and `scripts/native-smoke.cjs` accepts the platform-prefixed `.forge-meta` that @electron/rebuild 4.2.1 writes – the Windows Native Smoke run passed on it. The Windows directory watcher is unchanged; macOS now uses the same `NativeRecursiveWatcher`, with a `platform` option that keeps the backslash and `\\?\` rules Windows-only. A 2026-10-18 Windows run passed lint, typecheck, `test:ci` and the build; e2e had three failures under full-run load that passed when rerun focused. The prior v0.20.1 anchor note follows. v0.20.1 carries Windows-phase scope: large-project tree reads are single-flight ([#208](https://github.com/qodeca/erfana/issues/208)), Windows directory watching moved from chokidar to a native `fs.watch` backend with a `files.exclude` list ([#211](https://github.com/qodeca/erfana/issues/211)), and `npm run test:cov` now passes on a Windows host ([#221](https://github.com/qodeca/erfana/pull/221)). The 2026-09-30 Windows run ([handoff](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-09-30-macos-pre-0.21.0-release.md) § 2) passed every local gate including `test:cov`, with two e2e failures that passed when rerun focused and are recorded in [`known-flakes.md`](known-flakes.md); a 2026-10-01 macOS run of the same gates and the handoff's manual checks found no defect. The release was planned as v0.21.0 and shipped as v0.20.1 on the owner's decision. The prior v0.20.0 anchor note follows. The 2026-09-15 Windows validation of everything since v0.19.0 ([report](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-09-15-windows-post-0.19.0-report.md)) found no product defect: every failure traced to a test with a macOS-shaped assumption, fixed in [#128](https://github.com/qodeca/erfana/pull/128)–[#130](https://github.com/qodeca/erfana/pull/130), and 51 tests Windows had never run now run there. Open items from that report: a dependency advisory gap (§7), the electron-builder bump verified on CI only, an intermittent drag-freeze flake, and five hands-on checks. The prior v0.19.0 anchor note follows. The 2026-09-03 Windows verification ([handoff](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-09-03-windows-release-verification.md)) ran 32 of the 34 manual HTML-preview checks and all nine automated gates on a Windows 11 host; it found two blockers – the host-approval band freezing on "Saving…" and an evicted preview tab never waking – plus a per-open/close OS-handle leak, and the fixes landed on `fix/windows-preview-blockers` (see [`CHANGELOG.md`](../CHANGELOG.md) § 0.19.0). A macOS-host run of the same suite on 2026-09-04 found the still-frame half of the evicted-tab fix failing there for a different reason — the retry that produces the only non-empty capture was abandoned when the tab was switched away inside its 250 ms window — fixed on `fix/preview-still-frame-capture`; the three `*-darwin.png` visual baselines, left stale by the 2026-09-04 capture-clip change, were regenerated in the same branch. Four checks were recorded as unrun on the day; a 2026-09-04 re-audit retested two of them – a project on a second drive letter and a UNC path – and both pass. **Two remain not run**: display scaling at 125% and 150% (needs a system-wide setting on a single-monitor host), and the Zoom In keystroke (no automation on this host can deliver it, though its route is now covered in CI by `src/main/menu.test.ts`). Both are detailed in [`known-flakes.md`](known-flakes.md) § "Untested on the 2026-09-03 Windows verification". The prior v0.18.0 anchor note follows (v0.18.0 adds the HTML preview and image-export/refresh features — both cross-platform, with no Windows-phase scope change; the prior v0.17.2 anchor note is retained below. Two v0.17.2 entries are Windows-relevant: `DirectoryWatcherService` unit tests were made deterministic under load on Windows hosts, and the 2026-08-12 Windows e2e flake observations were recorded in [`known-flakes.md`](known-flakes.md). The headline v0.17.2 fix — the large-project black-window crash plus the renderer and main-process error-containment layers ([#60](https://github.com/qodeca/erfana/issues/60)) — is cross-platform and applies on Windows unchanged). Release history relevant to Windows: **Phase 3 (screenshots) shipped in [v0.12.0](https://github.com/qodeca/erfana/releases/tag/v0.12.0)** (tag 2026-06-04) via [PR #208](https://github.com/qodeca/erfana/pull/208) (merge `9b2f91a`). **Phase 6 (polish, [#167](https://github.com/qodeca/erfana/issues/167)) partially shipped in [v0.13.0](https://github.com/qodeca/erfana/releases/tag/v0.13.0)** — items 1, 4, 7 (advisory CI), the single-bridge renderer platform detection, PII log redaction, and D5/D7 done and tagged; items 2 (CameraService) and 3 (ProjectLockService) verified working with no code change; D4 promoted to its own ticket ([#220](https://github.com/qodeca/erfana/issues/220)); items 5/6 + the forward-looking parity items remain (now tracked as [#221](https://github.com/qodeca/erfana/issues/221)–[#224](https://github.com/qodeca/erfana/issues/224)). **[v0.14.0](https://github.com/qodeca/erfana/releases/tag/v0.14.0) (tag 2026-06-06) added Windows-quality polish outside the formal Phase-6 issue scope**: bundled Cascadia Mono font for cross-platform terminal parity; project-tree header now shows the folder name on Windows instead of the full `C:\…` path; git-status worker prefers native `git` to fix CRLF false-positives and detects repo transitions; the OS window title shows project + version on both platforms; Claude Code context bar transcript selection is floored by `claude` process start time so a fresh session no longer mis-reports a prior session's percentage ([#225](https://github.com/qodeca/erfana/issues/225)). **[v0.15.0](https://github.com/qodeca/erfana/releases/tag/v0.15.0) (tag 2026-06-09) hardened multi-instance reliability on both platforms** — `ProjectLockService` lock files are HMAC-signed against same-user forgery, a heartbeat reclaims stale locks from a crashed window after 30 s, sleep/wake correctly refreshes held locks, symlinked lock paths are refused (junction-redirect / CVE-2025-68146 class), and the **Windows** process-liveness check (`isProcessRunning`) now fails closed on unknown errors rather than assuming a process is dead (closes the Phase-6 item 3 verification scope for `ProjectLockService`). **[v0.15.1](https://github.com/qodeca/erfana/releases/tag/v0.15.1) (tag 2026-06-10) fixed the Windows-specific parent-folder git-status dot** ([#237](https://github.com/qodeca/erfana/issues/237)) — `gitStatus.logic`'s parent-path lookup now recognises both `/` and `\`, restoring the colored folder indicator on Windows. Cross-platform companion: Project Tree git badges now auto-refresh after editing an existing file via a chokidar `change` listener in `DirectoryWatcherService` ([#241](https://github.com/qodeca/erfana/issues/241)). **Windows support for the Claude Code context status bar** ([PR #245](https://github.com/qodeca/erfana/pull/245), closes [#217](https://github.com/qodeca/erfana/issues/217)) landed on `develop` after v0.15.1 and first reached users in [v0.16.3](https://github.com/qodeca/erfana/releases/tag/v0.16.3) — `WinClaudeProcessDetector` (single static PowerShell `Win32_Process` BFS, fail-closed, liveness-cached, win32-path resolution), platform-branched `encodeCwd`, a shared `AbstractClaudeProcessDetector` base, turn-aware transcript selection (skips metadata-only sidecars), mid-session model-switch window tracking, and a shutdown chokidar timer-race fix that was the root cause of the Windows e2e EBUSY teardown timeout. Single-panel detection verified on a Windows host; two-panel UAT pending (see [technical-debt.md §12](../technical-debt.md)). **v0.16.0, v0.16.1 and v0.16.2 were never published** — v0.16.0 was superseded before tagging and v0.16.1/v0.16.2 were burned by Windows signing failures (Azure secret mismatch, then a legacy-RC2/3DES PFX rejected by OpenSSL 3.x). [v0.16.3](https://github.com/qodeca/erfana/releases/tag/v0.16.3) (tag object dated 2026-06-17; GitHub release published 2026-06-18) was the first public open-source release, shipping the macOS arm64 DMG + Windows NSIS installer pair; **[v0.17.0](https://github.com/qodeca/erfana/releases/tag/v0.17.0) (tag 2026-08-08) shipped** the macOS Screen Recording grant-and-relaunch flow (macOS-only; other platforms keep the existing toast fallback), the camera hot-plug/mirroring fixes, and the Claude Code context-meter model-id fix (both cross-platform, applying on Windows unchanged). **[v0.17.1](https://github.com/qodeca/erfana/releases/tag/v0.17.1) (tag 2026-08-10) shipped** the DOCX-export SSRF strip and 250 MB import cap ([#57](https://github.com/qodeca/erfana/issues/57)), the electron-builder packaging-guard extensions to `extraFiles`/`extraResources` ([#55](https://github.com/qodeca/erfana/issues/55), [#43](https://github.com/qodeca/erfana/issues/43)), and the Claude Code context-meter post-compaction freeze fix ([#47](https://github.com/qodeca/erfana/issues/47)) — all cross-platform or build-side and applying on Windows unchanged. **[v0.17.2](https://github.com/qodeca/erfana/releases/tag/v0.17.2) (tag 2026-08-12) shipped** the large-project black-window fix plus the renderer and main-process error-containment layers ([#60](https://github.com/qodeca/erfana/issues/60)) — cross-platform — together with the Windows `DirectoryWatcherService` test-determinism fix. **[v0.18.0](https://github.com/qodeca/erfana/releases/tag/v0.18.0) (tag 2026-08-25) shipped** the sandboxed live HTML preview ([#74](https://github.com/qodeca/erfana/issues/74)), PNG/PDF/clipboard image export ([#73](https://github.com/qodeca/erfana/issues/73)) and the image-viewer disk-refresh fix ([#70](https://github.com/qodeca/erfana/issues/70)) — all cross-platform, applying on Windows unchanged. **[v0.19.0](https://github.com/qodeca/erfana/releases/tag/v0.19.0) (tag 2026-09-04) shipped** the per-tab HTML previews, in-preview link handling, page zoom and the preview toolbar ([#74](https://github.com/qodeca/erfana/issues/74) follow-ups), including the two blockers the 2026-09-03 Windows verification found. **[v0.20.0](https://github.com/qodeca/erfana/releases/tag/v0.20.0) (tag 2026-09-16) shipped** same-project frames, same-tab links with Back and Forward, Open in default browser and keyboard entry into the page ([#124](https://github.com/qodeca/erfana/issues/124)) — cross-platform, with the win32-specific paths validated on a Windows host on 2026-09-15 (frames, 8.3 short names, alternate data streams; the open items are listed at the top of this snapshot).*

**Current state:** Phases 0, 1, 2 shipped to `develop` in **v0.9.3** (merge `c1e085d`, release `0b593a1`, tag `v0.9.3` on 2026-04-22). **Phase 4 (local Whisper parity, [#165](https://github.com/qodeca/erfana/issues/165)) shipped in [v0.9.4](https://github.com/qodeca/erfana/releases/tag/v0.9.4)** (merge `110f1b9`, tag 2026-04-23) — see the Phase 4 section below and [`docs/build/whisper-binaries.md`](../build/whisper-binaries.md). In parallel, the Windows-host test-flake remediation pool ([#172](https://github.com/qodeca/erfana/issues/172)) + ThrottledWorker offset-deque refactor ([#173](https://github.com/qodeca/erfana/issues/173)) shipped the same day (`c3cc005`).

Since v0.9.4 the project shipped seven non-Windows-phase releases before Phase 3 landed: **v0.9.5** (multi-platform signed release pipeline via [#174](https://github.com/qodeca/erfana/issues/174) — Azure Artifact Signing for Windows, macOS notarization; SmartScreen reputation tracked in [#177](https://github.com/qodeca/erfana/issues/177)), **v0.9.6** (`spawn-helper` `chmod 0755` fix in `afterPack`), **v0.10.0–v0.10.1** (apply-to-document footer for mutation prompts, 22-diagram Visualize, terminal expand), and **v0.11.0–v0.11.2** (Linux distribution discontinued via [#206](https://github.com/qodeca/erfana/pull/206); macOS now arm64-only; clipboard service via [#203](https://github.com/qodeca/erfana/issues/203)). **Phase 3 (screenshot parity, [#164](https://github.com/qodeca/erfana/issues/164))** shipped in [v0.12.0](https://github.com/qodeca/erfana/releases/tag/v0.12.0) (tag 2026-06-04) via [PR #208](https://github.com/qodeca/erfana/pull/208) (merge `9b2f91a`) — alongside the chokidar v3 pin against FD exhaustion (`1139bf2`): `ScreenshotService` is a thin dispatcher selecting `MacScreenshotCapturer` (existing `screencapture` flow) or `DesktopCapturerScreenshotCapturer` (Electron `desktopCapturer` + `nativeImage` + a per-display transparent `AreaSelectOverlay` BrowserWindow); the renderer ships `WindowPickerDialog` for in-app window selection (thumbnail grid with roving tabindex) and a Tab-keyboard mode in `ScreenshotOverlay`; security boundary uses a dedicated `screenshotOverlay.ts` preload + per-capture UUID nonce + frame-scoped IPC + sender-frame URL validation on the four public `screenshot:*` handlers; the renderer hook + UI gate are `isScreenshotSupported` (was `isMacOS` pre-PR). UAT verified on Windows host 2026-06-04 (screen / window / area / camera all captured). Phase 5 (#166) remains narrowed to NSIS UX only — auto-updater and Windows signing both shipped via #174 in v0.9.5. Phase 6 (#167) work continues on `feature/windows-phase-6-*` branches off `develop`.

**Phase issue state (pre-migration snapshot, last refreshed 2026-06-05):**

The *phase* states below are canonical. The *issue* numbers are provenance only — verified
2026-08-07 that none of #164–#177 exist on the public `qodeca/erfana` repository (its issue
numbering restarts at #1; it topped out at #42 on 2026-08-07 and at #120 on 2026-09-05), so the
OPEN/CLOSED column records the state in the private pre-migration tracker, not something you can
look up today. As the public tracker grows, a pre-migration number at or below its current high
water mark (#120) resolves to an unrelated public issue – do not follow such a link.

| Phase | Issue | State | Notes |
|---|---|---|---|
| 3 | [#164](https://github.com/qodeca/erfana/issues/164) | ✅ Shipped in [v0.12.0](https://github.com/qodeca/erfana/releases/tag/v0.12.0) ([PR #208](https://github.com/qodeca/erfana/pull/208), `9b2f91a`, merged 2026-06-03, tagged 2026-06-04) | strategy + dispatcher, dedicated overlay preload + per-capture nonce, in-app `WindowPickerDialog`, keyboard area-select; UAT passed on Windows 2026-06-04 |
| 4 | [#165](https://github.com/qodeca/erfana/issues/165) | Shipped v0.9.4 (`110f1b9`) | Issue closure pending in alignment pass |
| 5 | [#166](https://github.com/qodeca/erfana/issues/166) | OPEN, narrowed to NSIS UX only | Auto-updater + signing landed via #174 in v0.9.5 |
| 6 | [#167](https://github.com/qodeca/erfana/issues/167) | OPEN, partially shipped in v0.13.0 | Items 1/4/7 + D5/D7 + platform-detection bridge + PII log redaction shipped in v0.13.0 (tag 2026-06-05); items 2/3 verified (no code change); D4 promoted to own ticket (#220); item 6 (visual baselines) done 2026-09-04; item 5 + parity items (#221–224) remain. `#158` reference dropped (#158 closed 2026-04-22); D6 owned by Phase 5 not Phase 6 |
| meta | [#168](https://github.com/qodeca/erfana/issues/168) | OPEN | D1 amended out 2026-04-21 (whisper not probe-style); D2/D3 re-evaluate after Phase 4 closed without trigger |
| post | [#177](https://github.com/qodeca/erfana/issues/177) | OPEN | SmartScreen reputation tracking; closes at v0.9.9 or "clean" status |

**Versions shipped:** `0.9.3` (Phases 0–2), `0.9.4` (Phase 4 local Whisper), `0.12.0` (Phase 3 screenshots + chokidar v3 pin), `0.13.0` (Phase 6 partial), `0.16.3` (Windows Claude-status bar, first public OSS release), `0.22.0` (first release since v0.20.1: terminal start and quit rework, cmd.exe output fix, asar integrity fuses, `erfana2` Whisper engine; signed by the release run after the #407 fix). The version `develop` carries is whatever is in [`package.json`](../../package.json) — read it there, never from this line; `main` lags `develop` and is not in sync with it. (No head SHA is pinned here on purpose — it goes stale the moment anything lands. Read it with `git rev-parse --short origin/develop`.) Future Windows phase work ships per the `feature/windows-phase-<N>-*` branch convention.

## Next session — start Phase 5 (NSIS UX)

**Phase 3 (screenshot parity) shipped in [v0.12.0](https://github.com/qodeca/erfana/releases/tag/v0.12.0)** (merged to `develop` 2026-06-03 via [PR #208](https://github.com/qodeca/erfana/pull/208), merge `9b2f91a`; tagged 2026-06-04) — UAT verified on a Windows host 2026-06-04. **Phase 4 (local Whisper) merged to `develop` on 2026-04-23 ahead of Phase 3** — the order was driven by [#165](https://github.com/qodeca/erfana/issues/165) scope becoming urgent once step-zero verification surfaced the ggml-org macOS gap. Every phase that has been started is therefore released; Windows work resumes on **Phase 5 (NSIS UX, [#166](https://github.com/qodeca/erfana/issues/166))** — the next unstarted phase, since auto-updater and Windows signing already shipped via #174 in v0.9.5.

### Open Windows work items (issue numbers are pre-migration provenance)

Verified 2026-08-07 against the public repository: **none of the issue numbers below exist there.**
`qodeca/erfana` renumbered from #1 at the 2026-06 open-source migration (it topped out at #42 on
2026-08-07 and at #120 on 2026-09-05), so #166/#167/#168/#177 resolve to nothing — they name the
item, they do not track it. Pre-migration numbers at or below #120 are worse than dead: they now
resolve to unrelated public issues, so treat any bare number in this folder as provenance only. The
work itself is still open, and nothing has been re-filed on the public tracker yet. Run
`gh issue list --repo qodeca/erfana --label windows --state open` for what is actually tracked today.

- [#166](https://github.com/qodeca/erfana/issues/166) — Phase 5: NSIS UX only (next up; auto-updater + Windows signing shipped via #174 in v0.9.5)
- [#167](https://github.com/qodeca/erfana/issues/167) — Phase 6: polish, Windows CI guard, visual baselines (#158 reference dropped; D6 owned by Phase 5). Partially shipped in v0.13.0 — item 6 (visual baselines) landed 2026-09-04, so item 5 is what remains
- [#168](https://github.com/qodeca/erfana/issues/168) — D1–D8 deferred items meta (D1 amended out; D2/D3 re-evaluate after Phase 4 closed without trigger)
- [#177](https://github.com/qodeca/erfana/issues/177) — SmartScreen reputation tracking (closes at v0.9.9 or "clean" status)

Already closed before the migration (never in the open list): #158 (closed 2026-04-22), #163 (deferred-decision, closed 2026-04-21).
Closure queued in the 2026-06-03 alignment pass: #164 (Phase 3 shipped v0.12.0), #165 (Phase 4 shipped v0.9.4 — closure posts the trust-chain summary as a comment), #169 (Dependabot — `npm audit` re-run before closing to confirm clean per CHANGELOG v0.11.2; falls back to body-trim if not). None of these issues survived the 2026-06 repository migration, so the closures were never posted.

---

## Feature status on Windows today

Honest per-feature assessment of what an end user running an NSIS install of v0.22.0 gets today (v0.21.0 was never released, so an upgrade from v0.20.1 gets everything listed under 0.22.0 and 0.21.0 in [`CHANGELOG.md`](../CHANGELOG.md)). Phases 0–4 are shipped; Phase 5 is narrowed to NSIS UX and Phase 6 is partially shipped.

### ✅ Working

| Feature | Notes |
|---|---|
| App launches, renders, fuses applied | Erfana's own Electron 46 build since v0.30.0-beta.1; releases up to v0.24.1 used stock Electron 44. Since v0.22.0 the `OnlyLoadAppFromAsar` and embedded asar integrity fuses are on ([#324](https://github.com/qodeca/erfana/pull/324)), and `afterSign` re-checks the integrity in the signed `Erfana.exe` ([#407](https://github.com/qodeca/erfana/pull/407)). The running app groups with its pinned taskbar shortcut, because the runtime AppUserModelID matches the installer's `appId` ([#330](https://github.com/qodeca/erfana/pull/330)) |
| Markdown editor (Monaco, live preview, Mermaid, scroll sync, frontmatter, in-file search) | Pure renderer, no platform branches |
| Project tree (file explorer, drag-drop, context menu, markdown filter) | Cross-platform FS APIs |
| **Terminal** (Git Bash + PowerShell 7 / Windows PowerShell 5.1 + cmd.exe, cwd handshake, Ctrl+C, file links, drag-drop) | **Phase 1 (#154) landed; Git Bash added + ConPTY reflow fixed during Phase-2 UAT hardening.** v0.22.0: cmd.exe terminals show their output and prompt again ([#335](https://github.com/qodeca/erfana/pull/335); a shell whose start never reports in shows its output after 10 s), a PowerShell terminal is one process, and quitting ends the shells, the programs they started and their console hosts without a crash ([#305](https://github.com/qodeca/erfana/issues/305)). Dropped and inserted paths use the terminal's own shell quoting, including curly apostrophes in PowerShell ([#327](https://github.com/qodeca/erfana/pull/327)). |
| Prompt templates, settings overlay, project settings (`.erfana/settings.json`) | Pure web / JSON I/O |
| PDF export | Electron's headless print API is cross-platform |
| Image preview (PNG, JPG, SVG, etc.) | Pure renderer |
| File watching (autorefresh, save races, session tokens) | Since v0.20.1 project folders are watched by a native `fs.watch` backend on Windows, started after the first tree load and honouring `files.exclude` ([#211](https://github.com/qodeca/erfana/issues/211)). Since v0.22.0 macOS uses the same backend and Linux keeps chokidar (`directoryWatchBackend.ts`; `ERFANA_DIRECTORY_WATCHER=chokidar` forces chokidar everywhere). The layered watcher ([#375](https://github.com/qodeca/erfana/pull/375)) passed the v0.22.0 final validation |
| Media transcription via **OpenAI API** | HTTP + ffmpeg-static (bundled, cross-platform) |
| Document import without LibreOffice (LiteParse spatial text and OCR) | LiteParse 2.x is a native module with a Windows build and its own Tesseract engine; the English tessdata is bundled in `resources/tessdata`. Since v0.22.0 images (JPG, PNG, GIF, BMP, TIFF, WebP) import without ImageMagick ([#250](https://github.com/qodeca/erfana/issues/250)) |
| Keyboard shortcuts, quit confirmation, multi-instance project lock | Cross-platform Electron |
| **Git status in project tree** (#160) | Auto-discovers `git.exe` at Program Files / Chocolatey / Scoop with `--version` liveness probe (now in `src/main/utils/hardenedGit.ts`). Since v0.22.0 the hardened git call works with Git for Windows again, so status no longer falls back to the slower built-in reader |
| **Reserved filename rejection** (#161) | `CON.md`, `PRN.md`, etc. produce friendly toast `"…" is not a valid filename — try "_…"` instead of cryptic EINVAL. Bidi-override stripping defends against Trojan-Source RTL attacks |
| **DOCX import via LibreOffice** (#162) | DependencyDetector finds `C:\Program Files\LibreOffice\program\soffice.exe` when not on PATH; since #329 it never runs it on Windows (the #162 `--version` liveness check ran the very file it meant to vet and is removed on purpose). Since v0.22.0 **Settings > Import tools** says whether LibreOffice was found and offers a download button on Windows ([#250](https://github.com/qodeca/erfana/issues/250)) |
| **Screenshot capture** (screen / window / area) (#164) | Phase 3, shipped v0.12.0. `ScreenshotService` dispatches to `DesktopCapturerScreenshotCapturer` on win32 (Electron `desktopCapturer` + per-display area-select overlay + in-app `WindowPickerDialog`) |
| **Local Whisper transcription** (offline, model download) (#165) | Phase 4, shipped v0.9.4. `classifyPlatform()` accepts `win32-x64`; self-hosted signed binaries with the 4-layer trust chain. v0.22.0 pins `whisper-build-v1.8.4-erfana2` ([#373](https://github.com/qodeca/erfana/pull/373)), checks the signed manifest without native BLAKE2b ([#331](https://github.com/qodeca/erfana/pull/331)), pins model hashes on the new download host ([#338](https://github.com/qodeca/erfana/pull/338)) and can cancel a model download. Windows ARM64 and pre-SSE4.2 CPUs are still rejected by design |
| **Signed NSIS installer** (#174) | Shipped v0.9.5. Azure Artifact Signing via X.509 certificate auth; SmartScreen reputation ramp tracked in [#177](https://github.com/qodeca/erfana/issues/177). The v0.22.0 installer `erfana-0.22.0-setup.exe` was built and signed by release run [40177624416](https://github.com/qodeca/erfana/actions/runs/40177624416) |

### ❌ Not available on Windows

Three of the four rows that used to sit here have shipped and moved to the ✅ table above: **screenshot capture** (Phase 3, v0.12.0 — `ScreenshotService` dispatches to `DesktopCapturerScreenshotCapturer` on win32), **local Whisper transcription** (Phase 4, v0.9.4 — `classifyPlatform()` in `whisper-assets.ts` accepts `win32-x64`; the `WhisperModelManager.getArchSuffix()` throw described here no longer exists anywhere in `src/`), and **signed installs** (#174, v0.9.5 — Azure Artifact Signing).

| Feature | Why | Tracked |
|---|---|---|
| **Auto-updater** | Not broken — **deliberately absent on both platforms.** `electron-builder.yml` sets `publish: null`; in-app auto-update is an explicit non-goal of [#174](https://github.com/qodeca/erfana/issues/174), recorded as an architectural decision in [`gap-analysis.md`](gap-analysis.md) row B6. Users update by downloading the next release. | Closed by decision, not by code |
| **SmartScreen reputation** | Installers *are* signed (Azure Artifact Signing, v0.9.5+), but a new certificate accumulates SmartScreen reputation over time; early downloads may still see an "unrecognized app" prompt | [#177](https://github.com/qodeca/erfana/issues/177) |

### ⚠️ Degraded / works only under specific conditions

| Feature | Condition | Tracked |
|---|---|---|
| **Long paths (>260 chars)** | Works only if user enabled Win32 long-paths GP setting + `git config --global core.longpaths true`. `isWindowsLongPath` helper kept in source with promotion criteria | [#163](https://github.com/qodeca/erfana/issues/163) (deferred to Phase 6) |
| ~~**Camera photo capture**~~ | ✅ Verified working on a Windows host — Phase 6 item 2 (2026-06-05, pure WebRTC + `os.tmpdir()`, no code change) and again during the Phase 3 UAT on 2026-06-04 | Resolved |
| ~~**Stale project-lock recovery**~~ | ✅ Verified Phase 6 item 3 (2026-06-05) and hardened in v0.15.0 — HMAC-signed lock files, 30 s heartbeat reclaim of stale locks, symlinked lock paths refused, Windows `isProcessRunning` fails closed | Resolved |
| **Packaged OCR** (tessdata resolution in NSIS install) | Unverified in packaged build vs. dev | Phase 6 |
| **`test:cov` clean exit on Windows** | ~~Tests pass; vitest v8 coverage aggregator hits ENOENT race on NTFS~~ — **superseded 2026-09-04**: the aggregator race is not the cause. Every test passes; two **per-file coverage floors** (`scripts/fuses.js`, `src/main/utils/tarArchive.ts`) are missed because both suites skip their symlink cases on win32. ✅ **Resolved 2026-09-30** – `npm run test:cov` passes on Windows | [#158](https://github.com/qodeca/erfana/issues/158) closed 2026-04-22 without code change. Real reason and status in [`known-flakes.md` § `npm run test:cov` cannot pass on a Windows host](known-flakes.md#npm-run-testcov-cannot-pass-on-a-windows-host) |
| **Duplicate-instance focus attention** | macOS bounces dock via `app.dock?.bounce`; Windows steals focus via `setAlwaysOnTop` without taskbar flash | Phase 6 polish (untracked GH issue) — `focusWindow.ts:43-63` should call `BrowserWindow.flashFrame(true)` |
| **Recent projects in jumplist / dock menu** | Not wired; `app.addRecentDocument` never called on project open. Both OSes silently miss recent projects | Phase 6 polish (untracked GH issue) — `main/index.ts:612-643` (dock menu and jump list carry only "New Window") |
| **Windows menubar About / Help entry** | macOS app menu has About via `role: 'about'`; Windows menubar has File/Edit/View/Window only; users cannot see app version in-product | Phase 6 polish (untracked GH issue) — `createApplicationMenu` in `menu.ts:76-158` |
| ~~**File deletion**~~ | ✅ #486: the project tree's Delete goes to the Recycle Bin / Trash via `shell.trashItem`; a permanent `fs.rm` only after a second prompt when the trash refuses the item | #486 — `src/main/ipc/file-delete-handlers.ts`, `src/main/services/file/trashEntry.ts` |

---

## Phase 0 — Unblock the Windows dev loop

**Tracking:** [#153](https://github.com/qodeca/erfana/issues/153) — **closed 2026-04-20** after macOS regression verification.

**Why first:** Nothing else can be validated until a Windows contributor can actually run `npm install` + `npm run dev`. Fixing blockers in code you can't build is wasted effort.

### Acceptance criteria status

| AC | Status / notes |
|---|---|
| #1 `npm run test:cov` completes on Windows | ⚠️ Tests pass (238 files / 7405 tests / 0 failures at the time); recorded then as a v8 aggregator race → [#158](https://github.com/qodeca/erfana/issues/158). **Superseded 2026-09-04**: the real cause is two per-file coverage floors missed because the win32-skipped symlink cases never execute. ✅ **Resolved 2026-09-30** — see [`known-flakes.md` § `npm run test:cov` cannot pass on a Windows host](known-flakes.md#npm-run-testcov-cannot-pass-on-a-windows-host) |
| #2 `npm run build:win` produces NSIS installer | ⚠️ Met 2026-04-20 (Developer Mode required; documented), **regressed by 2026-09-15** — a local build now stops on the unconditional Azure signing config, see [#132](https://github.com/qodeca/erfana/issues/132). CI still builds the installer on `windows-latest`. |
| #3 `docs/build/windows.md` exists, linked, includes contributor guidance | ✅ Met |
| #4 macOS `test:cov` + `build:mac` regression check | ✅ **Met — verified 2026-04-20** (7532/7532 pass, both DMGs built; separate flake tracked in [#159](https://github.com/qodeca/erfana/issues/159)) |
| #5 `devDependencies` includes portability packages | ✅ Met (`rimraf`, `shx`) |

### Changes landed

1. **Portable `test:cov` and `prebuild` scripts** (fixes B4, B5) — landed in `1f0ae81`
   - `scripts/test-cov.mjs` — cross-platform coverage runner with try/finally restore of `out/`
   - `scripts/prebuild.mjs` — cross-platform aproba shim
   - `rimraf` and `shx` added to `devDependencies`
2. **Windows build prerequisites doc** (fixes M8) — `docs/build/windows.md` landed in `1f0ae81`, updated in `c5e5d61`
   - Node 24+, Python 3.12 (**not 3.13**), VS 2022 Build Tools, `msvs_version`, Developer Mode (step 4), long-path support (step 5), troubleshooting
   - **Contributor guidance** (added `c5e5d61`): Windows contributors must run `npm run test:main` locally before merging PRs touching `src/main/`. Compensates for deferred CI guard.
3. **Test path portability** ([#157](https://github.com/qodeca/erfana/issues/157)) — landed in `3196314` / `75877a8`, closed
   - 24 test files; `path.join(os.tmpdir(), ...)` inline replacements
   - `os.tmpdir()` mock passthrough via `importOriginal` (fixes `startsWith(tmpdir())` guards)
   - Platform-aware regex assertions, NTFS-slow test timeout, import ordering
   - Zero production code changes
4. **`app.setJumpList` mock** ([#156](https://github.com/qodeca/erfana/issues/156)) — landed in `ebc3088` / `54e8300`, closed
   - Was cascading as 21 failures on Windows where `process.platform === 'win32'` branch is exercised
5. **SearchBar focus-trap Windows fix** — landed in `370dc19` / `c5e5d61`
   - Rewrote `userEvent.keyboard('{Tab}')` to direct `KeyboardEvent` dispatch (matches adjacent Shift+Tab test pattern)
   - userEvent's Tab simulation relies on jsdom's tabindex walk — platform-dependent and unreliable on Windows

### Manual validation

- [x] Clean Windows 11 box → clone → `npm install` → `npm run dev` launches — **verified 2026-04-20**
- [x] `npm run build:win` → NSIS installer produced — **verified 2026-04-20** (requires Developer Mode enabled per `docs/build/windows.md` step 4)
- [x] `npm run test:cov` + `npm run build:mac` on macOS — **verified 2026-04-20** (7532/7532 tests pass; x64 + arm64 DMGs produced)

---

## Phase 1 — Terminal parity

**Tracking:** [#154](https://github.com/qodeca/erfana/issues/154) — **landed and UAT-verified 2026-04-21** (see Merge-to-develop readiness gate below).

**Why second:** The terminal is core to the app and was silently dead on cmd.exe. Fast to fix because the existing `markerDetector` state machine could be reused as-is.

### Changes as shipped

1. **cmd.exe bootstrap** (fixes B3) — `TerminalService.ts` win32 branch
   - Spawns with `['/D', '/K', '@echo off && cd /d "<cwd>" && cd && echo <marker>']`. `/D` disables AutoRun; `/K` keeps cmd.exe interactive. **`@echo off` is critical**: without it, cmd.exe echoes the bootstrap commands back into the PTY and `markerDetector` mis-parses the echoed `echo <marker>` line as the cwd.
   - Bare `cd` (no args) prints the working directory — the cmd.exe analog of `pwd`. The marker triggers the same handshake (`markerDetector` in `TerminalService.ts`).
   - *Superseded by #335 (v0.22.0):* `CmdExeBootstrapBuilder` now returns one command-line string, `/D /S /K "@echo off && cd && echo <marker> … & echo on"`, and the cwd comes from `pty.spawn` rather than `cd /d`.
2. **PowerShell `-LiteralPath`** (fixes M4) — `TerminalService.ts` PS branch
   - `Set-Location -LiteralPath '<single-quote-doubled cwd>'`. `-LiteralPath` disables wildcard and variable expansion; single quotes disable `$` interpolation. Marker is also single-quoted defensively (`Write-Output '<marker>'`).
   - Shell-kind detection regex: `/(?:^|[/\\])(pwsh(?:-preview)?|powershell)(?:\.exe)?$/i` — covers forward-slash Git Bash paths and `pwsh-preview.exe`.
3. **`resolveWindowsShell()`** (fixes M6) — replaces the bare `'powershell.exe'` fallback
   - Ordered chain: `$SHELL` (if `existsSync`) → `%ProgramFiles%\PowerShell\7\pwsh.exe` → `%ProgramFiles(x86)%\PowerShell\7\pwsh.exe` → `<%SystemRoot%>\System32\WindowsPowerShell\v1.0\powershell.exe` → `%COMSPEC%` (validated) → `<systemRoot>\System32\cmd.exe` (validated). Never returns a bare command name. Logs `logger.warn` if nothing resolves.
   - **Intentionally deferred to a future phase**: Microsoft Store pwsh under `%LOCALAPPDATA%\Microsoft\WindowsApps`, Git Bash auto-discovery when `$SHELL` is unset, WSL (`wsl.exe`).
4. **cwd validation deny-list** (BLOCKER #2 from review) — `validateWindowsCwd` rejects cwds containing any of `["&|^<>\r\n]` before constructing the bootstrap. `createTerminal` returns `{ error }` (was `null` before v0.19.0), logs an error, and emits an `'error'` event. **Hard contract**: callers must surface the error to the user. Since v0.19.0 a cwd over 260 chars is refused the same way, with a sentence naming the Win32 limit. **(Phase-2 UAT update)**: `(` and `)` were removed from the deny-list so paths under `C:\Program Files (x86)\…` are accepted; parens are cmd metacharacters only outside quotes and are literal inside `cd /d "<cwd>"`.
   - *Superseded by #404:* `&` was removed from the deny-list too, so a terminal opens in a folder such as `R&D`. The list is now `["|^<>\r\n]`; why `&` is safe: [Bootstrap Pattern § cwd validation](../terminal/bootstrap-pattern.md#2-cwd-validation-windows-and-normalization).
5. **Trailing-backslash normalization** (BLOCKER from round 2) — `normalizeWindowsCwd` strips trailing separators (preserving drive roots like `C:\`) so `cd /d "C:\path\"` doesn't parse as escaped-quote.
6. **`WindowsBootstrapBuilder` strategy extraction** (architecture-reviewer finding) — `src/main/services/WindowsTerminalBootstrap.ts` (~240 LOC). Strategy pattern: `PowerShellBootstrapBuilder` → `GitBashBootstrapBuilder` → `CmdExeBootstrapBuilder` (precedence order). Git Bash was added during Phase-2 UAT when dev-build testing surfaced that a `$SHELL=…\bash.exe` value fell through to the cmd.exe catch-all and exited with code 126. WSL is still deferred. Each builder also emits a ConPTY screen-clear step (CSI 2J/3J/H) after the marker to wipe the Windows screen-buffer before the interactive shell takes over — without it, a subsequent terminal resize replays the pwd+marker lines through the ConPTY reflow.
7. **POSIX bootstrap hardening** — `cwd` single-quote escape (`'` → `'\''`) + newline rejection for parity.
8. **SIGINT / Ctrl+C** — `node-pty` uses ConPTY on modern Windows and maps Ctrl+C correctly. No code change; covered by manual UAT.

### Manual UAT (verified during Phase-2 UAT session, 2026-04-21)

- [x] Open a project at `C:\Users\<me>\Dev\$weird-name` → PowerShell terminal opens cleanly, prompt shows the correct cwd, no `$weird-name` expansion.
- [x] Open the same project with cmd.exe forced as the shell → terminal opens cleanly, `cd` shows the correct cwd, marker handshake completes (no "stuck clearing" state). *(Recorded at the time; a later finding showed cmd.exe terminals showing no output because of node-pty's argument quoting. Fixed in `fix/cmd-terminal-bootstrap` ([#335](https://github.com/qodeca/erfana/pull/335)) and re-verified on Windows on 2026-10-23: 20/20 opens detected ([Wave 2 report](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/handoffs/2026-10-23-windows-v0.22.0-wave2-report.md)); shipped in v0.22.0.)*
- [x] `ping -t 8.8.8.8` then `Ctrl+C` in both PowerShell and cmd.exe → command interrupts cleanly.
- [x] Try opening a project at a path containing a literal `&` (e.g. `C:\tmp\a&b`) → app surfaces a clear error rather than spawning a broken terminal. Confirms the cwd validation contract.
- [x] macOS terminal still opens unchanged (regression check — run during Phase 0 AC #4 macOS session).

---

## Phase 2 — Build scripts / media helpers that need Windows branches

**Tracking:** [#155](https://github.com/qodeca/erfana/issues/155) (umbrella, **CLOSED**) split into four sub-issues per 2026-04-20 plan. All four landed or decision-deferred 2026-04-21.

### Execution order (as shipped)

1. **[#160](https://github.com/qodeca/erfana/issues/160) — Git allowlist** (P1, smallest) — `workers/git-status.worker.ts:28`
   - Added Windows entries: `C:\Program Files\Git\cmd\git.exe`, `…\bin\git.exe`, `C:\Program Files (x86)\Git\…`, `C:\ProgramData\chocolatey\bin\git.exe`, Scoop user-profile path (USERPROFILE-validated).
   - Replaced `fs.access(X_OK)` with `F_OK` + `git --version` liveness probe on Windows (X_OK is existence-only on Windows per Node docs).
   - **Landed:** `5e86349` (8 new tests in `git-resolver.test.ts`).
2. **[#161](https://github.com/qodeca/erfana/issues/161) — Reserved filename guard** (P1, largest, own test surface) — new util `src/main/utils/validateFilename.ts`
   - Three exports: `assertValidUserFilename` (throws), `deriveSafeFilename` (total transform), `validateFilename` (pure inspection with discriminated union).
   - Cross-platform policy: Unicode bidi-override stripping + control chars + length checks on every platform; reserved names + forbidden chars + trailing dots/spaces on Windows only.
   - Wired into `FileService.createFile`/`createFolder`/`rename` (throws), `PdfService.getSavePath` + `DocxService.sanitizeFilename` (transforms). Renderer formatters use `INVALID_FILENAME_MARKER` shared constant from `shared/errors.ts` since `AppError.code` does not survive Electron IPC.
   - **Landed:** `612192b` (271 new validateFilename tests + 7 renderer formatter tests).
3. **[#162](https://github.com/qodeca/erfana/issues/162) — LibreOffice Windows detection** (P2, import polish) — `DependencyDetector.ts`
   - On `win32` after the `soffice` PATH probe, looked up `C:\Program Files\LibreOffice\program\soffice.exe` with a `--version` liveness probe (mirrors #160's pattern). *Superseded by #329:* the `--version` check ran the very file it meant to vet, and always timed out on Windows, so it is removed on purpose; the file check alone is the answer.
   - Optional registry probe (`reg query HKLM\SOFTWARE\LibreOffice\UNO\InstallPath`) deferred unless filesystem probe proves insufficient.
   - **Landed:** `13bd3b8` (5 new DependencyDetector tests).
4. **[#163](https://github.com/qodeca/erfana/issues/163) — `isWindowsLongPath`** (P2, decision-deferred) — `PlatformConfig.ts:205`
   - Decision recorded inline at `PlatformConfig.ts:190` (comment block) with promotion criteria: re-activate as P1 if any real >260-char path victim surfaces in UAT, OR any Phase 3+ feature produces >200-char default paths.
   - **Decision deferred to Phase 6** (`a2b5bd0`); helper kept in source (deletion would be worse churn).

### Post-Phase-2 review

Four parallel reviewers (architecture, solution, code, security) audited #160-#163 and produced 15 findings (1 CRITICAL, 3 HIGH, 6 MEDIUM, 5 LOW). All addressed in `d268f72`. Notable post-review fixes: bidi regex `u` flag (CRITICAL), `FileService.createFile` path-separator strip (HIGH path-traversal), LibreOffice `--version` liveness probe (HIGH security), `INVALID_FILENAME_MARKER` shared constant for IPC contract (HIGH). 8 explicitly deferred items (D1–D8) tracked in [`deferred-work.md`](deferred-work.md).

### Manual validation (post-merge)

- Open a git repo on stock Windows (no git in PATH but installed to Program Files) → tree shows status indicators (#160)
- Create a file named `CON.md` → see user-friendly error toast `"CON.md" is not a valid filename — try "_CON.md"` (#161)
- Import a `.docx` via LibreOffice on Windows with `soffice` not on PATH (#162)
- (Deferred) Open a deeply nested project (>260 char path) → files open per #163 promotion criteria

### Status

All four sub-issues + umbrella closed 2026-04-21. Phase 2 **shipped in v0.9.3** on 2026-04-22 (merge `c1e085d`, release `0b593a1`). Phase 3 (screenshots, [#164](https://github.com/qodeca/erfana/issues/164)) **shipped in [v0.12.0](https://github.com/qodeca/erfana/releases/tag/v0.12.0)** (merged to `develop` 2026-06-03 via [PR #208](https://github.com/qodeca/erfana/pull/208), `9b2f91a`; tagged 2026-06-04). Next phase up: Phase 5 (NSIS UX, [#166](https://github.com/qodeca/erfana/issues/166)).

---

## Phase 3 — Screenshot parity — ✅ Shipped in [v0.12.0](https://github.com/qodeca/erfana/releases/tag/v0.12.0) (tag 2026-06-04)

**Why:** Feature parity with the macOS modes (full screen, window, area) on Windows.

**What shipped in v0.12.0** (merged to `develop` 2026-06-03, `9b2f91a`, via [PR #208](https://github.com/qodeca/erfana/pull/208); tagged 2026-06-04)**:**

1. **Strategy + dispatcher** — `ScreenshotService` is a thin factory + dispatcher that picks `MacScreenshotCapturer` (existing `/usr/sbin/screencapture` flow) on darwin or `DesktopCapturerScreenshotCapturer` (Electron `desktopCapturer.getSources` + `nativeImage`) on win32; everything else returns `SCREENSHOT_NOT_SUPPORTED`. Capabilities live on each capturer (`getCapabilities()`); the service owns truncation + the `availability` discriminator. `createScreenshotService(capturer?)` factory enables test injection without `process.platform` shims.
2. **Per-display area-select overlay** (`src/main/services/screenshot/ScreenshotOverlayWindow.ts`) — frameless transparent always-on-top BrowserWindow per display, owned via constructor injection. `Promise.allSettled` + per-overlay 5 s `did-finish-load` watchdog so a slow display does not block the round. `setFullScreen` is intentionally not called on Windows (kept transparent via `screen-saver` always-on-top level).
3. **In-app window picker** (`src/renderer/src/components/Dialog/WindowPickerDialog.tsx`) — thumbnail grid with roving tabindex, `useId()` titles, real width/height from `source.thumbnail.getSize()`, forced-colors `Highlight` + `HighlightText` pairing. Used on Windows; macOS keeps the native `screencapture -iw` picker (no in-app dialog).
4. **Keyboard area selection** (`src/renderer/src/components/Screenshot/ScreenshotOverlay.tsx`) — Tab from idle initialises a 240×160 rectangle centred in the viewport; arrows translate by 10 px, Shift+arrows resize, Alt+arrows step by 50 px, Space/Enter capture, Esc cancel. `role="group"` + `aria-describedby` shortcut help discoverable before Tab. WCAG 2.2 SC 2.1.1 / 2.5.7.
5. **Security boundary** — dedicated `src/preload/screenshotOverlay.ts` exposes the overlay-only `areaSelected` / `areaCancelled` verbs; the main editor renderer never receives them. Per-capture UUID nonce delivered via `webPreferences.additionalArguments`; frame-scoped IPC listeners reject token mismatches and `senderFrame.url` mismatches. The four public `screenshot:*` handlers (`getDisplays`, `getCapabilities`, `enumerateWindows`, `capture`) validate `event.senderFrame.url` against the main renderer's loaded URL (mirrors `clipboard-handlers`). Mount discriminator in `main.tsx` is `window.overlayApi !== undefined` (the dedicated preload's mere presence) — `will-navigate` does not fire on hash changes, so the hash is content only.
6. **Schema split + tightening** — `ScreenshotCaptureRequestSchema` is a `.strict()` discriminated union on four modes: `'screen'`, `'window'` (Windows; `windowId: string` required), `'window-native'` (macOS native picker), `'area'`. `EnumerateWindowsResponseSchema` is a discriminated union on `availability` (`sources: z.tuple([])` for non-enumerable variants); `thumbnailDataUrl` is bounded to 600 KB and refined to `data:image/`.
7. **shellKind plumbing** — `terminal:create` returns `{ terminalId, shellKind }`; the screenshot path-paste reads it from a `shellKindRef` and routes through `escapePathForShell(path, shellKind)` so PowerShell paths quote with `'...''` (doubled single quotes), cmd uses `"..."`, Git Bash / POSIX uses `'...'` with `'\''` escape.

**Verification (2026-06-04):** all three modes (screen / window / area) captured successfully on a Windows host; camera capture also exercised; clean app quit. Path quoting verified in cmd. The darwin-host regression check named in the PR test plan was never recorded as executed; it is closed as superseded rather than passed — `MacScreenshotCapturer` carries the pre-#164 `screencapture` flow unchanged, and it has shipped in every macOS build from v0.12.0 through v0.16.3 (five subsequent releases) with no reported regression.

**Out-of-scope follow-ups (FT-1..FT-7):** broader `webPreferences` hardening on the main window; cross-package `ErrorCode` / Zod enum sync pattern; E2E screenshot coverage once a macOS or Windows e2e run exists on CI; overlay-only design-token entry; `validateTerminalOwner` audit across all terminal IPC handlers; configurable `WINDOW_PICKER.MAX_SOURCES`. None are blocking; tracked in the PR thread for the follow-up backlog.

---

## Phase 4 — Local Whisper parity — ✅ MERGED to `develop` on 2026-04-23 (`110f1b9`) for 0.9.4

> **Post-mortem: the pre-0.9.4 macOS code path was broken, not just Windows.**
>
> Phase 4 started as a feature-add ("port local Whisper to Windows"). Step-zero verification surfaced that `ggml-org/whisper.cpp` has never published a macOS CLI binary at any recent version (v1.7.0–v1.8.4). The pre-0.9.4 macOS code path constructed a URL that would 404 on first download — `Local (whisper.cpp)` had been showing as enabled on macOS for the entire v0.6–v0.9.3 window but would never have worked.
>
> No user had reported it because: (a) the feature was gated to macOS-only, (b) macOS users would download whisper via `brew` or other means and never exercise Erfana's built-in path, (c) the binary download happens lazily on first transcription, not on app launch. Silent failure mode.
>
> Consequence: Phase 4 became "rebuild a never-worked feature on both platforms" rather than "add Windows parity to a working macOS feature". Scope expanded accordingly — see [ADR 0001](../adrs/0001-self-host-whisper-binaries.md) for the Option A (self-host) vs Option B (pin ggml-org) decision.


**Why it's harder than first imagined:** Step-zero verification uncovered that **ggml-org publishes no macOS CLI binary at any recent version** (v1.7.0–v1.8.4); only Windows zips, a macOS xcframework-for-iOS, and CUDA/BLAS variants exist. The pre-0.9.4 macOS code path referenced a filename that never existed — `Local (whisper.cpp)` had been showing as enabled on macOS but would 404 on first download. So Phase 4 became "rebuild a never-worked feature on both platforms", not "add Windows parity to a working macOS feature".

**What shipped (merged to `develop` on 2026-04-23, `110f1b9`, for 0.9.4):**

**Option A — self-host signed binaries via dedicated CI workflow.** Rejected Option B (pin ggml-org releases) because of the macOS gap. All Phase 4 work lives across two commit streams:

**Branch A (`chore/whisper-binaries-ci`)** — CI infrastructure:
- `.github/workflows/whisper-binaries.yml` — 4-job workflow (`validate-inputs` on ubuntu-latest, `build-macos` on macos-15, `build-windows` on windows-latest, `publish-release` on ubuntu-latest) gated on the `production-signing` GitHub Environment.
- `docs/build/whisper-binaries.md` — ops runbook with diff-review checklist + cert-revocation procedures.
- First release published as pre-release tag `whisper-build-v1.8.4-erfana1` with minisign-signed `manifest.json`, SHAs recorded in `docs/windows/phase4-binary-spec.md`.

**Branch B (`feature/windows-phase-4-whisper`)** — app-side integration:
- `B1` — `src/main/utils/zipArchive.ts` + `tarArchive.ts` + `secureDownloader.ts` + `verifyManifest.ts` (minisign Ed25519 + BLAKE2b-512 prehashed variants, dual-pubkey acceptance).
- `B2a` — `WhisperModelManager` 9-step install flow (manifest-sig → revision-floor → source-drift guard → SHA-verified download → platform-extract → MOTW/quarantine strip → per-file SHA integrity → schema sentinel); legacy-cruft migration for pre-0.9.4 users.
- `B2b` — `LocalWhisperService` argv hardening (`validateAudioPath` rejects UNC, reserved names, NTFS ADS), TOCTOU close via pre-spawn `verifyInstalledBinary()`, DLL-sideload mitigation (`cwd: binDir` on Windows), SIGILL → `WHISPER_CPU_UNSUPPORTED` detection, orphan `${audioPath}.txt` cleanup.
- `B2c` — merge-blocker fixes from 3-reviewer audit: persistent `lastSeenRevision` (manifest replay defense), pre-flight `checkCpuSupport()` probe, streaming SHA re-verify in `isBinaryInstalled()`, workflow input regex validation + concurrency guard + tag-collision pre-check, Zone.Identifier strip log at warn.
- `B3` — `SettingsOverlay` gate: `isLocalWhisperSupported = darwin || (win32 && x64)`; ARM64-specific disabled copy; `api.utils.getArch()` preload helper; first-use disclosure corrected to ~8 MB.
- `B4` (this doc commit) — CHANGELOG 0.9.4, known-issues, implementation-plan closure, `deferred-work.md` D1 amendment.

**Known limitations carried into 0.9.4:**
- Windows binary is **unsigned** (Phase 5 procures cert).
- Windows ARM64 unsupported (upstream gap).
- Pre-SSE4.2 CPUs rejected with `WHISPER_CPU_UNSUPPORTED`.
- Cancellation on Windows is abrupt (TerminateProcess).
- Whisper updates are manual (no in-app auto-update for the subprocess).

**Deferred to Phase 5+ as follow-up tickets (tracked in [`deferred-work-phase4.md`](deferred-work-phase4.md)):**
- D9 forensic logging correlation-ID grouping.
- D10 tagged-union purity — `WhisperPlatform` discriminator refactor.
- D11 ISP split of `IWhisperModelManager`.
- ~~D12 rewrite of `WhisperModelManager.test.ts` skipped tests~~ — ✅ resolved 2026-04-23 (commit `fb3365e`); see test inventory table below.

### Phase 4 test inventory

Phase 4's ~55 new tests span 8 files. Table below is the authoritative coverage map as of 2026-04-23. When adding tests for future Phase 4 follow-ups, update this table.

| File | Total | Skipped | Covers |
|------|-------|---------|--------|
| `src/main/utils/zipArchive.test.ts` | ~10 | 0 | `assertSafeEntry` — zip-slip, UNC, drive letters, NTFS ADS colons, absolute paths, `..` traversal |
| `src/main/utils/tarArchive.test.ts` | ~8 | 0 | Symlink/hardlink rejection, `..` traversal rejection, happy path |
| `src/main/utils/secureDownloader.test.ts` | ~12 | 0 | Hostname allowlist, manual-redirect 5-hop max, size caps (Content-Length + live-byte), streaming SHA-256, abort handling |
| `src/main/utils/verifyManifest.test.ts` | ~10 | 0 | `Ed` legacy + `ED` prehashed variant detection, dual-pubkey accept, malformed sig rejection, wrong key-id rejection. **Fixture = real published `whisper-build-v1.8.4-erfana1` manifest.** |
| `src/main/services/WhisperModelManager.test.ts` | 41 | 0 | Path helpers (platform-aware), `isBinaryInstalled()` full verification chain, `isModelInstalled` + cache, `listInstalledModels`, `getModelInfo`, `ensureBinary()` fast-path + 9-step install flow + legacy-cruft migration + error paths (unsupported platform, SecureDownloaderError, abort), `ensureModel()` via downloadToFile, `deleteModel`, singleton/factory. D12 resolved 2026-04-23 via full rewrite against Phase 4 mock boundaries. |
| `src/main/services/WhisperModelManager.downgrade.test.ts` | 5 | 0 | **B5b regression tests**: revisionIndex below `MIN_REVISION_INDEX`, below persisted `lastSeenRevision`, boundary `===`, `WHISPER_SOURCE_PIN_DRIFT`, `verifyManifest` failure → `WHISPER_MANIFEST_INVALID` |
| `src/main/services/LocalWhisperService.test.ts` | 55 | 0 | 40 pre-existing + 9 `validateAudioPath` argv-hardening + 6 `checkCpuSupport` cases + 1 spawn-path INFO log shape assertion |
| `src/renderer/src/components/Settings/SettingsOverlay.test.tsx` | 74 | 0 | 71 pre-existing + 3 platform-gate tests (Windows x64 enabled, Windows ARM64 disabled with specific copy, Linux disabled with generic copy) |

**Test infrastructure notes**:
- `WhisperModelManager.downgrade.test.ts` is a **separate file** from `WhisperModelManager.test.ts` because the mock layers diverged (`fetch`-level mocks vs `secureDownloader`+`verifyManifest` module-boundary mocks). Policy documented in [`contributing.md`](contributing.md) §"Test-file split policy".
- `verifyManifest.test.ts` uses a real published manifest as fixture. Policy: don't synthesise test manifests with test keypairs — see [ADR 0002](../adrs/0002-minisign-over-cosign-sigstore.md) "Ed/ED variant detection" note.
- `checkCpuSupport` is mockable via `vi.spyOn(os, 'cpus')` + `__resetCpuProbeForTests()` — see `LocalWhisperService.test.ts` `describe('checkCpuSupport() pre-flight probe')` for the pattern.

**Full workspace total** (Phase 4 branch, post-D12 rewrite 2026-04-23): 249 files / 7868 passed / 78 skipped / 0 failed. The 78 remaining skips are all correct platform-gates (77 POSIX-only `pathSecurity.test.ts` cases that skip on Windows, 1 macOS-only `LiteParseConverter.test.ts` path case). Zero tech-debt skips remain.

---

## Phase 5 — Distribution hygiene

> **Superseded in part by [#174](https://github.com/qodeca/erfana/issues/174) (release pipeline).** The auto-updater URL problem (B6) and Windows signing (M7) are now handled by the multi-platform release workflow shipped with v0.9.5. `electron-builder.yml` uses `publish: null` (auto-updater explicitly disabled per #174 non-goals). Windows signing moved from `.pfx`-in-secret to **Azure Artifact Signing via X.509 certificate auth against the app registration** (electron-builder 26 doesn't support OIDC `AZURE_FEDERATED_TOKEN_FILE`; cert auth is the security-equivalent substitute — public cert on the app reg, rotatable PFX in GitHub Secrets). See [`docs/build/release.md`](../build/release.md). What remains of Phase 5 here narrows to NSIS UX tweaks.

**Remaining live work in #166 (everything else shipped via #174 in v0.9.5):**

1. **NSIS tweaks** — `electron-builder.yml`
   - Consider `oneClick: false` + `allowToChangeInstallationDirectory: true` for a better first-run UX.
   - `perMachine: false` (default) to install per-user and avoid UAC.

**Shipped via #174 (historical reference):**
- ~~Fix auto-updater URL~~ — `electron-builder.yml` now uses `publish: null` (auto-update is an explicit non-goal).
- ~~Code signing config~~ — Azure Artifact Signing configured in `electron-builder.yml` `win.azureSignOptions`. `.pfx`-in-secret path abandoned.

**Manual validation:** NSIS installs cleanly on Windows 11; end-to-end signed flow verified via `release.yml` runs since v0.9.5. **Correction 2026-09-15**: `npm run build:win` does *not* produce unsigned output locally — it produces nothing. `win.azureSignOptions` is declared unconditionally, so a machine without Azure credentials stops at `Unable to find valid azure env field AZURE_TENANT_ID for signing`, and `build:unpack` fails the same way. Tracked as [#132](https://github.com/qodeca/erfana/issues/132). The CI release path is unaffected.

---

## Phase 6 — Polish & DX

**Tracking:** [#167](https://github.com/qodeca/erfana/issues/167) — **partially shipped in [v0.13.0](https://github.com/qodeca/erfana/releases/tag/v0.13.0)** (tag 2026-06-05): items 1, 4 and 7, plus the renderer platform-detection bridge, PII log redaction and D5/D7. Item 5 is still open; item 6 was not in v0.13.0 and landed later, on 2026-09-04; item 3's `ProjectLockService` scope was closed later, in v0.15.0. Per-item status as of the v0.13.0 cut is below.

Changes:

1. ✅ **Migrate renderer platform detection** (fixes m1) — **done 2026-06-05.** All 6 sites (5 `navigator.platform` + `filePathLinks.logic.ts` `process.platform`) migrated to `window.api.utils.getPlatform()` via a new `src/renderer/src/utils/platform.ts` (`isMacOS` / `isWindows`). `filePathLinks.logic.ts` `isWindows()` was reading `process.platform` in the sandboxed renderer where it is `undefined` (dead / always-false) — now fixed via the bridge.
2. ✅ **Verify `CameraService`** (fixes M9) — **verified working on Windows as-is 2026-06-05**, no code change: pure WebRTC + `os.tmpdir()` + `path.join`.
3. ✅ **Verify `ProjectLockService`** (fixes M10) — **verified working on Windows as-is 2026-06-05**, no code change *at the time*. The empirical test on Win11 / Node 24 confirmed `process.kill(pid, 0)` throws `ESRCH` for dead PIDs (disproving a prior no-op claim), so `isProcessAlive()` / stale-lock recovery behaved correctly for the dead-PID case. **v0.15.0 superseded the "no code change needed" conclusion**: `isProcessRunning` now fails closed on *unknown* errors instead of assuming the process is dead — the 2026-06-05 check covered `ESRCH` only, not the ambiguous-error path — alongside HMAC-signed lock files, a 30 s heartbeat reclaim of stale locks and refusal of symlinked lock paths.
4. ✅ **Write Windows section in `docs/known-issues.md`** (fixes m3) — **done 2026-06-05** (OneDrive / AV EPERM-storm subsection added; SmartScreen + long-path opt-in already present).
   - ✅ 2026-04-23: Windows test-flake remediation pool landed (#172). Fixes ThrottledWorker O(n²) eviction, FileService.copyItem 1000-conflict, directory-watcher e2e budget, SettingsOverlay focus race. See [`known-flakes.md`](known-flakes.md) for the register + follow-up audit candidates.
5. ⏳ **Verify Tesseract `tessdata` path** on packaged Windows build (fixes m4) — **not done** (requires a packaged NSIS build to verify).
6. ✅ **Generate `-win32.png` visual baselines** (fixes m6) — **done 2026-09-04.** All six baselines are generated and committed, and `npx playwright test --project=visual` passes 6/6 on a Windows 11 host. The page-level captures (welcome, editor, terminal) were clipped to the requested 1280x800 first, so those three no longer record host window chrome. **Residual**: `settings-overlay` and `confirm-dialog` are overlay *elements* that fill the window, so their capture is the element bounds and the committed baselines still carry this host's 1384x861 content size — a Windows host with a different content size will diff on those two until they are re-captured or given an explicit size.
7. ✅ **Windows CI guard** (deferred from Phase 0) — **done 2026-06-05 as an advisory (non-required) check.** Added a `windows-checks` job to `.github/workflows/checks.yml` running `typecheck + design-sync check + test:main` on `windows-latest` (split over seven runners since December 2026). **NOT a required status check.** Since 31 December 2026 the job runs each night and by hand in `.github/workflows/e2e-nightly.yml`, and a release needs it green. Wiring visual regression into this job is queued behind a cause for the CI hang of the visual suite ([ci.md](../ci.md#visual-regression-on-ci)), not behind baselines: item 6 landed the `-win32.png` set on 2026-09-04.
8. ~~Resolve #158 (v8 coverage race)~~ — **#158 closed 2026-04-22** without code change; verify the wrapper exit-1 no longer reproduces on Windows before considering this row truly done.

**Item 8 / deferred items (D-series):** D5 (log-redaction for filename PII) and D7 (40-char truncation review) **resolved 2026-06-05** — see [`deferred-work.md`](deferred-work.md). New `src/main/utils/redactUserInput.ts` strips filename PII from log messages for `ErrorCode.INVALID_FILENAME` at the create/rename handlers (applied at call-site as an interim; centralize-in-`LoggingService` is the documented follow-up trigger before any telemetry ships). The 40-char toast truncation is intentional UX and stays. **D4 (structured-error IPC serialization to retire `INVALID_FILENAME_MARKER`) is deferred to its own ticket** — a design review found it larger / riskier than the umbrella implied; recommended transport is the documented Option B (the 3 filename handlers return a `{ ok, data, error: { code } }` object instead of throwing, renderer reads `result.error.code` — not a message-string prefix), and the marker's consumer list spans ~8 code files plus docs.

**Forward-looking parity items deferred to their own follow-up tickets:** `flashFrame` focus (Windows), `addRecentDocument` jumplist wiring, Windows About / Help menu entry (`shell.trashItem` for file deletion landed with #486; see §"Degraded" for file:line references).

---

## Multi-session / cross-platform workflow

Erfana development happens across two hosts (Windows 11 + macOS). Each session with Claude Code should follow this pattern to avoid losing context or stepping on in-progress work.

### Host-specific work matrix

| Work item | Windows host | macOS host | Either host |
|---|---|---|---|
| Phase 0 AC #4 (macOS regression check) | ❌ | ✅ | — |
| Phase 1 manual UAT (4-item terminal checklist) | ✅ | ❌ (macOS regression check subsumed) | — |
| Phase 2 implementation (#160, #161, #162, #163) | ✅ (verification) | ✅ (cross-platform work) | ✅ |
| Phase 3 screenshot implementation | ✅ (verification) | ✅ (development) | — |
| Phase 4 whisper research + implementation | ✅ (research + verification) | — | ✅ (dev) |
| Phase 5 signing / auto-update | ✅ (Windows cert) | ✅ (macOS notarization) | — |
| ~~Phase 6 visual baselines `-win32.png`~~ — **done 2026-09-04** (all six committed, `--project=visual` 6/6 on a Windows host) | ✅ | ❌ | — |
| Phase 6 CI guard filing | — | — | ✅ |
| Filing new Windows issues | — | — | ✅ |
| `#158` v8 coverage fix verification | ✅ (reproduction) | ✅ (baseline) | — |

### Session-start checklist (for both hosts)

1. **Sync with develop:**
   ```bash
   git fetch --all --prune
   git status
   git log --oneline HEAD..origin/develop   # commits you are missing
   git log --oneline origin/develop..HEAD   # commits you have locally (push or stash)
   ```
   If on a `feature/windows-phase-*` branch, rebase onto `develop` periodically to keep up.

2. **On Windows: ensure Developer Mode is on** (for `build:win` NSIS step) and long-paths are enabled (for deep `node_modules`). Both documented in `docs/build/windows.md` steps 4–5.

3. **Check open Windows issues:** `gh issue list --repo qodeca/erfana --label windows --state open`. The `windows` label exists on the public repository (verified 2026-08-07 via `gh label list`) and is the session-start filter used across this folder.

4. **Read `implementation-plan.md`** (this file) for current status snapshot — it's the canonical source.

### Switching between hosts (during a single Phase)

Before switching, push in-flight work on your feature branch:

```bash
git add -A && git commit -m "wip: <what's in flight>"
git push origin feature/windows-phase-<N>-<slug>
```

On the other host:

```bash
git fetch origin && git checkout feature/windows-phase-<N>-<slug>
git pull --ff-only
```

- **Windows after switch:** run `npm run test:main`; on failure, look for hardcoded Unix paths (see #157 pattern).
- **macOS after switch:** run `npm run test:cov` + `npm run build:mac` for the regression check before merging.

### Per-phase branch pattern

- Phase work on feature branch: `feature/windows-phase-<N>-<slug>` off `develop` (e.g. `feature/windows-phase-3-screenshots`)
- Merge back to `develop` via PR with `--no-ff` (or `gh pr merge --merge`) to preserve review trail
- Phase 0–1–2 historical pattern (`fix/windows-*` → integration branch `windows` → `develop`) is retired; the `windows` integration branch was deleted after v0.9.3 (2026-04-22)

### Merge-to-develop readiness (historical – gate satisfied 2026-04-22)

All items below were satisfied before the `windows` → `develop` merge (`c1e085d`, 2026-04-22):

- [x] Phase 0 `#153` closed (all 5 ACs met, macOS regression verified 2026-04-20)
- [x] Phase 1 `#154` manual UAT checklist all passing on Windows 11 Pro host (verified during Phase-2 UAT session 2026-04-21)
- [x] Phase 2 `#160` (git allowlist + liveness) merged 2026-04-21
- [x] Phase 2 `#161` (reserved filename guard + bidi stripping) merged 2026-04-21
- [x] Phase 2 `#162` (LibreOffice Windows detection + liveness probe) merged 2026-04-21 (bonus — not required by gate)
- [x] Phase 2 `#163` (long-path activation) decision-deferred to Phase 6 with promotion criteria
- [x] Clean `npm run test:main` + `npm run test:renderer` + `npm run test:preload` on both hosts (7887 tests / 244 files / 0 failures)
- [x] No uncommitted changes on either host
- [x] Merge-commit captured scope, UAT results, known gaps, tracking issues (#164–#169)

---

## Critical files to modify (quick reference)

- `src/main/services/TerminalService.ts` — Phase 1 (landed)
- `src/main/services/WindowsTerminalBootstrap.ts` — Phase 1 (landed; new strategy file)
- `src/main/services/ScreenshotService.ts` — Phase 3 (full rewrite, strategy pattern)
- `src/main/services/WhisperModelManager.ts` — Phase 4 (cross-platform arch, binary layout)
- `src/main/services/whisper-assets.ts` — Phase 4 landed; canonical `classifyPlatform()` + per-platform `reason` strings live here. Edit when changing the cross-platform Whisper support matrix; `SettingsOverlay.tsx:114-126` mirrors this logic by comment (kept in lockstep manually).
- `src/main/services/import/DependencyDetector.ts` — Phase 2 (#162 LibreOffice Windows paths)
- `src/main/utils/hardenedGit.ts` — Phase 2 (#160 git allowlist; moved here from `workers/git-status.worker.ts`)
- `src/main/services/watcher/PlatformConfig.ts` — Phase 2 (#163 wire up `isWindowsLongPath`)
- `src/main/services/FileService.ts`, `DocxService.ts`, `PdfService.ts` — Phase 2 (#161 filename validation, #163 long-path prefix)
- `src/main/utils/validateFilename.ts` — Phase 2 (#161 new file)
- `src/shared/constants.ts` — Phase 4 (`LOCAL_WHISPER` folder names; the per-platform binary filenames live in `ARTIFACTS` in `whisper-assets.ts`)
- `package.json` — Phase 0 (landed)
- `scripts/test-cov.mjs`, `scripts/prebuild.mjs` — Phase 0 (landed; new files)
- `electron-builder.yml` — Phase 5 NSIS UX only (publish URL + signing already shipped via #174 in v0.9.5)
- `docs/build/windows.md` — Phase 0 (landed; updated with contributor guidance)
- `docs/build/README.md` — Phase 0 (landed)
- `docs/known-issues.md` — Phase 6 (Windows section)
- Renderer platform call sites — Phase 6 (6 files for m1)

## Existing utilities to reuse

- `window.api.utils.getPlatform()` preload bridge (`getPlatform` in `src/preload/index.ts`) — already exists; renderer usage is consolidated on it via `src/renderer/src/utils/platform.ts`
- `PlatformConfig.isWindowsLongPath()` (`PlatformConfig.ts:207`) — since v0.19.0 `TerminalService` uses it to refuse a terminal cwd over 260 chars; wiring it into file I/O is the deferred #163 work
- `foldCase` in `ProjectService.ts:86-88` — case-insensitive path comparison pattern; reuse in any new path equality check
- `WINDOWS_SYSTEM_ENV` / `WINDOWS_SYSTEM_FALLBACK` in `src/main/utils/pathSecurity.ts:62-72` — Windows system-folder blocklist (it used to live in `file-handlers.ts`); reuse its shape for any new path deny-list
- `AppError` + `ErrorCode` — all new errors go through this
- `execFile` (not `exec`) — existing pattern throughout; maintain for injection safety
- `ffmpeg-static` / `ffprobe-static` — already cross-platform, no changes
- Existing `markerDetector` handshake in `TerminalService.ts` (search for `markerDetector`) — reused by the cmd.exe bootstrap (Phase 1 landed)
- `WindowsBootstrapBuilder` strategy (`WindowsTerminalBootstrap.ts`) — Phase 1 landed; Git Bash builder added during Phase-2 UAT hardening; **add new builder for WSL (`wsl.exe`) in Phase 6**, don't re-branch

## Intentional platform-divergent sites (not gaps — recognized divergences)

These are platform-specific by design. They live with no parity-matrix entry because they cannot or should not converge to a single implementation. Listed so a future contributor recognizes them as deliberate rather than missing.

- `src/main/index.ts:613-624` — macOS dock menu (`app.dock.setMenu`). Windows has no equivalent (jumplist serves the same purpose; see next entry).
- `src/main/index.ts:626-643` — Windows jumplist (`app.setJumpList`). macOS uses dock menu instead.
- `src/main/utils/focusWindow.ts:43-63` — three-way focus strategy. macOS calls `app.dock?.bounce`; Windows uses the `setAlwaysOnTop` trick; Linux falls back to plain `focus()`. **Forward-looking gap:** Windows should also call `BrowserWindow.flashFrame(true)` (tracked in §"Degraded" below).
- `src/main/utils/spawnNewInstance.ts:84,114` — three-way spawn strategy for new instances (`darwin` branch at `:84`, `win32` at `:114`).
- `src/main/menu.ts:76-158` — macOS app menu (`role: 'about'`, Hide/HideOthers/Unhide); Windows menubar has File/Edit/View/Window only. **Forward-looking gap:** Windows menubar should expose About/Help (tracked in §"Degraded" below).
- `src/main/services/LocalWhisperService.ts:849-852` — POSIX vs Win32 CPU-unsupported exit-code sets (declared at `:92-100`). POSIX set is macOS-only by accident-of-support (Linux is rejected upstream at `whisper-assets.ts:207-210`); any Linux enablement must validate the set against Linux SIGILL exit codes.

---

## Manual verification checklist (end-to-end)

Target: clean Windows 11 VM, no prior Erfana install, no Python / VS Build Tools pre-installed (to catch docs gaps).

1. **Dev loop (Phase 0):** follow `docs/build/windows.md` from scratch → `npm install` → `npm run dev` → app launches.
2. **Terminal (Phase 1):** open a project at `C:\Users\<me>\Dev\$weird-name` → PowerShell terminal opens, prompt is clean. Switch to cmd.exe → opens clean, CWD is correct, marker handshake completes, `Ctrl+C` interrupts a `ping -t` loop.
3. **File ops (Phase 2):** create `CON.md` → user-friendly error toast (#161). Drag-drop a `.docx` with LibreOffice not on PATH → converts via Program Files probe (#162). (Long paths >260 chars still require user-enabled Win32 long-path GP setting per #163 deferral.)
4. **Git status (Phase 2):** open a git repo → tree shows status indicators → manual refresh (`Ctrl+Alt+R`) works (#160).
5. **Screenshots (Phase 3):** full-screen, window-picker, area-selection all capture; dual-monitor picks the right display; path pastes into terminal.
6. **Whisper (Phase 4):** settings → enable local Whisper → download `tiny` model → import an MP3 → transcription succeeds offline.
7. **File watching:** edit a file externally (Notepad) → tree + editor refresh. Rename a file → the native `fs.watch` watcher reports it, no EPERM spam.
8. **Camera (Phase 6):** take a photo via webcam → path pastes.
9. **Document import:** OCR an image → text extracted correctly, tessdata found.
10. **Build (Phase 0 + 5):** `npm run build:win` → NSIS installer produced → install on a second Windows box → launches → all above features still work. (Locally `build:win` stops on the Azure signing config, [#132](https://github.com/qodeca/erfana/issues/132); use the signed `setup.exe` from a `release.yml` run instead.)
11. **Auto-update (Phase 5):** nothing to verify — `electron-builder.yml` sets `publish: null` and in-app auto-update is an explicit non-goal (#174). Confirm the app makes no update request on launch.

## Open research item (before Phase 4)

Confirm the **current** whisper.cpp Windows release asset naming and whether binaries require VC++ Redistributable or bundle their DLLs. Do this check immediately before implementing Phase 4 so URLs don't go stale.

## Out of scope (explicitly deferred)

- **GitHub Actions `windows-latest` CI matrix** — moved to Phase 6 (formerly Phase 0 out-of-scope; now folded into polish with visual baselines).
- **`-win32.png` visual regression baselines in CI** — Phase 6.
- **Windows ARM64 native builds** — defer until x64 is stable; requires separate whisper.cpp ARM64 work.
- **MSIX / AppX / Microsoft Store distribution** — NSIS is sufficient for initial release.
- **Linux parity gaps** — Windows-only plan; Linux issues tracked separately.
