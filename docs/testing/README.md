# Erfana Testing Documentation

Complete guide for testing Erfana. This covers both automated tests (Vitest/Playwright) and visual/manual testing using Circuit Electron MCP.

> **Note**: bare issue numbers below without a `github.com/qodeca/erfana` link (#104, #137, #157, #159, #168, #211, #237) predate the 2026-06 open-source migration and no longer resolve on `qodeca/erfana`; they are retained as provenance. A pre-migration number at or below #120 now points at an unrelated public issue, so do not follow it.

## 📚 Documentation Index

**Manual tests of the whole app:** [manual/README.md](./manual/README.md) – every case, written for a computer-use agent, with test data and servers from `npm run manual`. Start with its [smoke set](./manual/smoke.md).

### Automated Tests (Unit/Integration)
- Runner: Vitest projects (`main`, `main-perf`, `preload`, `renderer`). `main-perf` holds the main process's timing-budget suites (`*.perf.test.*`), which run last and one at a time – see [ci.md § Quality checks](../ci.md#quality-checks-checksyml), "Timing-budget suites run alone"
- Commands:
  - `npm run test` — run all projects once
  - `npm run test:renderer` — renderer tests
  - `npm run test:main` — main process tests
  - `npm run test:preload` — preload tests
- Run `npm run test` for current test count

#### Comment measurement reports (opt-in, never in the default suite)
- `npm run test:corpus` – the real-file corpus round trip (024-NFR-003, 024-AC-026). It first runs `npm run corpus:fetch` (`scripts/fetch-corpus.mjs`), which downloads the pinned extra sources once – today the Python 3.14.9 HTML docs (PSF-2.0, 579 HTML files), SHA-256-checked – into the git-ignored `temp/corpus/sources/`. With them every machine reaches the 500-HTML-file floor; without them the repository and `node_modules` give about 150, and the collect step stops with that count and the fix. `CORPUS_EXTRA_ROOTS` (a JSON array of `{ label, dir, licence }`) replaces the fetched sources; `CORPUS_LIMIT=<n>` is a short trial that writes to `temp/corpus/trial/`.
- `npm run test:timing` – the large-file timing floor (024-NFR-001, 024-AC-024), alone, with the production package conditions the app ships (`vitest.corpus.config.ts` sets `NODE_ENV=production` for it).
- Both write their report to the git-ignored `temp/corpus/` (`corpus-round-trip.md` and `corpus-manifest.tsv`, `large-file-timing.md`) and check it in the same run. The ordinary suite never reads a report. The reports from the first release are history, in `specs/spec-t3-024-unified-comments/verification/`.

#### Renderer tips
- When testing TerminalPanel in jsdom, mock xterm and addons to avoid canvas errors:
  - `vi.mock('@xterm/xterm', () => ({ Terminal: class { open(){} loadAddon(){} dispose(){} write(){} cols=80; rows=24 } }))`
  - `vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit(){} } }))`
  - `vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss(){} dispose(){} } }))`
- Prefer dynamic import of `@xterm/addon-webgl` in code to keep tests happy

#### Key test areas

Run `npm run test` for current totals. The workspace holds **792 test files** at v0.22.0 (counted 2026-10-25 with `git ls-files` against the three vitest `include` globs): main 417 (`src/main` 358 · `src/shared` 35 · `scripts` 24), renderer 360, preload 15. The case counts below are older and were taken on the 563-file tree of September 2026: a full `npm run test:ci` reported **13,853 cases passing with 5 skipped** across 563 files on a macOS host at v0.20.0 (counted 2026-09-16, Node 24.20.0), and **13,729 passing with 123 skipped** across the same 563 files on a Windows 11 host on 2026-09-15 (Node 24.14.1, after #128–#130). Re-run `npm run test:ci` for the live figure, since the case count moves with every commit while the file count is checkable with a glob. **The two host figures are not comparable and neither is wrong** – the gap is the skip set below, which is what a Windows host declines to run.

At v0.19.0, **108 cases were skipped on a Windows host** (the macOS skip set at v0.20.0 is 5), all of them in the `main` project: 77 in the POSIX-only `pathSecurity.test.ts`, 20 in `scripts/fuses.test.mjs` (the POSIX chmod and symlink cases), 5 in `projectConfinement.test.ts`, 5 across the file handlers, and 1 macOS-only `LiteParseConverter.test.ts` case. #124 then added more, and **#130 took most of them back out** after the first Windows run showed the suites passed there: `previewNavigation.integration.test.ts` runs in full on Windows again, while `previewFrames.integration.test.ts` and `BrowserLaunchService.integration.test.ts` each skip a single case rather than the whole file. What still gates on win32 is the inner `symlinks` describe in `previewRequestKind.integration.test.ts` and `it.skipIf` cases in `BrowserLaunchService.test.ts`, `previewFrameSources.test.ts` and `projectConfinement.test.ts`, all in `main`. That is the 174 → 123 drop measured on 2026-09-15. (`tarArchive.test.ts` gates its symlink case with an early `return` instead, so it reports as passing rather than skipped – which is why the coverage floors, not the test run, are what fail on Windows.)

**A platform skip needs a stated reason.** All three blocks #130 removed sat on a whole `describe` with no comment, and between them hid 54 passing tests from every Windows run – the sender-gating cases among them. Skip the one case that needs it, and write down why at the skip.

For the version-by-version test-addition history, see [`docs/CHANGELOG.md`](../CHANGELOG.md).

| Area | Key files | Docs |
|------|-----------|------|
| Terminal bootstrap & scroll | `TerminalService.test.ts`, `TerminalPanel.scroll.test.tsx` | [Terminal](../terminal/README.md) |
| Prompt system | `src/renderer/src/prompts/*.test.ts{,x}` (core, UI, regression) | [Prompts](../prompts/) |
| Dialog system | `FileSystemDialog.test.tsx`, `fileValidation.test.ts` | [Architecture – Dialog system](../architecture.md#dialog-system) |
| Transcription pipeline | Tests across `main/`, `renderer/`, `shared/` (spec 009) | [Transcription CLAUDE.md](../../src/renderer/src/components/Transcription/CLAUDE.md) |
| Document import | `LiteParseConverter.test.ts`, `DependencyDetector.test.ts`, `DocumentImportDialog.test.tsx`, `useDocumentImportStore.test.ts`, `import-handlers*.test.ts`, `LiteParseConverter.integration.test.ts` | [API services – features](../api-services-features.md) |
| ProjectTree & watchers | `*.logic.test.ts`, `*.pipeline.test.ts`, `*.switching.test.ts` | [Architecture – ProjectTree](../architecture.md#projecttree-modularization) |
| Local whisper (Phase 4) | `LocalWhisperService.test.ts`, `WhisperModelManager.test.ts`, `WhisperModelManager.downgrade.test.ts` + utility tests (`zipArchive`, `tarArchive`, `secureDownloader`, `verifyManifest`) | [Phase 4 test inventory](../windows/implementation-plan.md#phase-4-test-inventory) · [Trust chain](../windows/whisper-trust-chain.md) · [API services – features](../api-services-features.md) |
| Settings overlay | `SettingsOverlay.test.tsx` | [Settings](../settings.md) |
| Design system (`docs/design-system/`, `docs/designs/`) | `scripts/design-claims.test.mjs` (the claims ledger: re-derives every number a design card states, from `src/`, and fails naming the card that drifted — a card has nowhere to type a number by hand), `scripts/design-static.test.mjs` (the static-by-rule guard: no JavaScript in any form, CSP meta first, links, the 13px text floor – with mutation cases proving each branch fires), `scripts/design-authority.test.mjs` (asserts a retired style-guide section stays a stub and cannot grow a rule back) | [`docs/design-system/README.md`](../design-system/README.md) · `scripts/lib/design-claims.mjs` · `scripts/lib/design-static.mjs` |
| Build tooling | `scripts/fuses.test.mjs` (afterPack chmod helper — 9 cases: happy / idempotent / multi-arch / missing / empty+requireMatch / empty+lenient / symlink / dir / EROFS) | [Build – Fuses](../build/fuses.md#afterpack-also-chmods-node-pty-spawn-helper) |
| Error containment (#60) | `RootErrorBoundary.test.tsx`, `RootErrorFallback.test.tsx`, `PanelErrorBoundary.test.tsx`, `useDragDropTree.test.ts` (explicit-stack `flattenTree`), `rendererCrashHandlers.test.ts` (main-side crash/hang trail) | [UI components § Error containment](../ui-components.md#error-containment) · [`design-issue-60.md`](../designs/large-projects/design-issue-60.md) |
| Image viewer + single-file watch (#70) | Main: `FileWatcherService.atomicSave.test.ts`, `FileWatcherService.test.ts` (subscriptions, the cap), `watcher/singleFileWatch.rename.integration.test.ts` (**real** chokidar + real `rename`, pins the platform's event sequence). Renderer: `hooks/useFileChangeSubscription*.test.ts`, `hooks/fileWatch.twoConsumers.test.ts`, `utils/openFileInPanel.test.ts`, and the `ImageViewerPanel/` suite (`.test.tsx`, `.refresh`, `.status`, `.deleted`, `.integration`) | [File watching § Single-file watch internals](../file-watching/README.md#single-file-watch-internals-70) · [UI components § Image Viewer Panel](../ui-components.md#image-viewer-panel) |
| Image export – PNG / PDF / clipboard (#73) | Main: `services/imageExport/` (`imageMetadata`, `declaredDimensions`, `exportPaths`, `pdfGeometry`, `rasterizeSession`, `ImageRasterizeWindow`, `exportSinks`, and `ImageExportService` split across `.test`, `.errors.test`, `.sinks.test`), `utils/ExportLock.test.ts`, `ipc/image-export-handlers.test.ts`. Shared: `ipc/image-formats.test.ts`. Renderer: `ImageViewerPanel/imageExportToast.logic.test.ts`, `hooks/useImageExportHandlers.test.ts`, `components/ImageViewerExportControls.test.tsx`, `ImageViewerPanel.export.test.tsx`, `ImageViewerPanel.toolbarOverflow.test.ts`. The rasterize harness itself is the one piece with no unit coverage — it only runs inside a real Chromium page, so it is proven by the four e2e specs that actually export (`image-export`, `image-export.behaviour`, `image-export.matrix`, `image-export.overlay-matrix`) and the manual checklist | [API services – features § ImageExportService](../api-services-features.md#imageexportservice) · [UI components § Image Viewer Panel](../ui-components.md#image-viewer-panel) · [Error codes § Image export](../error-codes.md#image-export-15-codes) |
| Multi-page HTML preview (#124) | Main: `services/preview/` (`previewFrameGuard`, `previewFrameSources`, `previewTabHistory`, the `previewFrames` / `previewNavigation` / `previewRequestKind` integration suites) and `services/browserLaunch/` (`BrowserLaunchService` unit and integration, `browserLauncher`). Shared: `ipc/preview-navigation-schema.test.ts`, `ipc/browser-schema.test.ts`, `previewNavKeys.test.ts`. Renderer: `services/preview/previewTabMove{,.autosave,.logging}.test.ts`, `previewDragFreeze.test.ts`, `PreviewLinkRouter.test.ts`, `services/editorSaveRegistry.test.ts`. Several of these carry per-file coverage floors (see *Coverage gates* below) | [HTML preview](../html-preview/README.md) |

**Testing patterns used**:
- "Extract Pure Logic" – business logic in `.logic.ts` files, tested without React overhead
- Factory functions for test data (`__test-utils__/`)
- jsdom + portal-root for modal/dialog component tests
- Mock `window.api` and `navigator.clipboard` for IPC/clipboard operations
- **`flakeGuard`** (`tests/setup/flakeGuard.ts`) — installed in all 3 setup files; surfaces unhandled rejections / uncaught exceptions firing post-teardown with full stack trace + scope label. If you see `[flakeGuard:<scope>] UNHANDLED REJECTION:` in stderr, fix the source (track + cancel the timer/promise on unmount, same pattern as #159)
- **Global `electron` mock for main tests** (`tests/setup/setupTests.main.ts`) — the `main` vitest project globally mocks `electron`, so a main test that transitively imports it (e.g. `ConverterRegistry` → `LiteParseConverter` → `import { app } from 'electron'`) never loads the real npm package, which throws `Electron failed to install correctly` when the runner's binary is missing. A per-file `vi.mock('electron', …)` still overrides the global default; extend the global stub if a new test needs an electron member it doesn't yet provide
- **Platform overrides** in tests use `Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })` + restore in `afterEach` (NOT `describe.runIf` — that gates by host platform and skips on macOS CI)
- **Cross-platform paths** in test fixtures use `path.join(os.tmpdir(), 'erfana-test', ...)` (per #157) — hardcoded `/tmp/...` or `/path/to/...` strings break Windows `PATH_TRAVERSAL` validation
- **Test-file split policy** (when to split `<Source>.test.ts` into a second file) — see [`../windows/contributing.md`](../windows/contributing.md) §"Test-file split policy". Reference implementations: `WhisperModelManager.downgrade.test.ts` + `FileService.copyItem.limit.test.ts`. Rule: split when mocks hoist to module scope; keep in-file when fakes are per-describe-scoped
- **Windows-host flake register** — see [`../windows/known-flakes.md`](../windows/known-flakes.md) for symptom catalog, status, and remediation patterns (fake timers, mocked-fs splits, per-platform e2e budgets, offset-deque)
- **Crypto fixture pattern** — `verifyManifest.test.ts` uses a real published manifest + signature as fixture. Don't synthesise test manifests with test keypairs; refresh the fixture when the whisper pin advances. See [ADR 0002](../adrs/0002-minisign-over-cosign-sigstore.md)
- **Cross-cutting CSS-policy audits** (`*.audit.test.ts`) — verify a stylesheet contract that spans many component files without depending on jsdom's `getComputedStyle` (which is unreliable for non-standard properties like `user-select` — vitest #1689, #8017). Pattern: import each component CSS as raw text via Vite's `?raw` suffix (the renderer vitest project sets `css: true`), then `it.each` over an exported `AUDIT_<N>_SURFACES` constant and assert `new RegExp(escapedSelector + '[\\s\\S]{0,800}?user-select:\\s*text\\s*;')` matches the source. Reference: [`src/renderer/src/styles/userSelect.audit.test.ts`](../../src/renderer/src/styles/userSelect.audit.test.ts) (#211) covers 27 surfaces deterministically (`AUDIT_211_SURFACES`). Pair with a small organic E2E rather than per-surface E2E variants (the raw-CSS pass is the cross-cutting gate).
- **Dialog first focus is on a timer** – `BaseDialog` places its first focus `FOCUS_DELAY_MS` (10 ms) after it opens (`src/renderer/src/components/Dialog/BaseDialog.tsx`). A component test that focuses a control and presses a key right after the dialog opens can lose the key on a slow machine: the timer fires between the focus and the key, and the key goes to another control. Wait for focus to land inside the dialog first – the `press` helper in `CommentWindow.firstWrite.test.tsx` does this. The failure showed only in the CI `Coverage` job (#447).
- **CPU probe mocking** — simulate pre-SSE4.2 CPUs in UI tests via `vi.spyOn(os, 'cpus').mockReturnValue([...])` + `__resetCpuProbeForTests()` before import. Pattern lives in `LocalWhisperService.test.ts` `describe('checkCpuSupport() pre-flight probe')`
- **Coverage gates and ratchet policy** (a per-file floor that fails only in some runs: [ci.md § Quality checks](../ci.md#quality-checks-checksyml), "A per-file floor can fail by chance") – all three vitest configs carry floors, and they only fire under `--coverage` (`npm run test:cov`, and the required `Coverage` job, which merges the nine test parts and checks one pass per config), not under `test:ci`. Each config sets an explicit coverage `include`, so a file no test loads counts at 0 % (vitest 4 removed `all: true`, which did this before), and carries a project-wide floor (lines / functions / branches / statements), re-measured on 2026-10-25 for vitest 5: `vitest.main.config.ts` 89 / 88 / 81 / 88, `vitest.preload.config.ts` 97 / 97 / 97 / 98, `vitest.renderer.config.ts` 84 / 85 / 78 / 84. What each project counts and leaves out, and the values they were measured at, are in [docs/ci.md § Quality checks](../ci.md#quality-checks-checksyml). `vitest.renderer.config.ts` also carries per-file floors for the #124 HTML-preview modules `usePreviewBounds.ts`, `previewClip.ts`, `previewDragFreeze.ts` and `previewTabMove.ts`, and `vitest.main.config.ts` has #124 per-file floors for the `services/preview/` and `services/browserLaunch/` modules and `src/shared/ipc/browser-schema.ts`, each pinned about 2 points under its measured value. HTML Preview comments add per-file floors in all three configs (`src/shared/htmlComments/`, `services/preview/comments/` and the comment IPC files in main, `src/preload/previewPageComments/` in preload, `HtmlPreviewPanel/comments/` in renderer). **Trust-chain modules** (`src/main/utils/{verifyManifest,secureDownloader,zipArchive,tarArchive}.ts`) carry per-file 90% floors in `vitest.main.config.ts` (except the `secureDownloader` and `zipArchive` branch floors, 88 and 85 on vitest 5) – these protect the whisper-binary download verification chain (ADRs 0001–0004). The threshold keys are **exact repo-relative paths, not globs**, so a per-file floor covers precisely the one file it names; alongside the four trust-chain modules the same block declares `scripts/fuses.js` (86 lines/statements, 88 functions, 76 branches), `src/main/services/claudeStatus/modelId.ts` (95% each metric) and `src/main/utils/rendererCrashHandlers.ts` (90% each metric). The per-file global gate (`perFile: true`) is still deferred. `npm run test:cov` passes on Windows hosts too (since 2026-09-30): `tarArchive.test.ts` builds its hostile archives header by header instead of staging real symlinks, and `scripts/fuses.test.mjs` gates only its POSIX mode-bit assertions on win32 and skips its symlink cases only where the host cannot create one; two files, `browserProfileFolders.ts` and `processSnapshot.ts`, carry lower Windows-only floors for their POSIX-only paths (owner decision 2026-12-18) – history in [`docs/windows/known-flakes.md`](../windows/known-flakes.md#npm-run-testcov-cannot-pass-on-a-windows-host). **Ratchet pattern**: never set a floor to the measured value. A project-wide floor is the measured value rounded down, minus one point (91.42 → 90), so a dip of under a point from one PR does not break the build; the #124 per-file floors sit about 2 points under theirs. Raise them again the same way after new tests land, and never lower one to make a change pass.

---

### E2E/UI (Playwright Electron)

**[e2e-windows-vm.md](./e2e-windows-vm.md)** – Windows e2e in a Hyper-V VM: setup, how a run works, risks, troubleshooting; the default `npm run test:e2e` runner on Windows

**[e2e-testing.md](./e2e-testing.md)** – Comprehensive E2E testing guide

- Playwright setup and configuration for Electron (the projects in `playwright.config.ts` are listed in its [§ Playwright configuration](./e2e-testing.md#playwright-configuration))
- Testing patterns for third-party components (Monaco, xterm.js, Mermaid)
- Complete selector catalog (399 testids) – see [e2e-selectors.md](./e2e-selectors.md)
- Test helper utilities documentation
- [Troubleshooting guide](./e2e-troubleshooting.md)

The macOS e2e workflow was removed on 31 December 2026 (it was disabled since 25 April 2026). The `electron` and `visual` suites for macOS run locally only ([docs/ci.md § Visual regression on CI](../ci.md#visual-regression-on-ci)). The one E2E run on CI is the `E2E (Linux, xvfb)` job (`e2e-linux.yml`), required on `develop` (owner decision 58), which runs the `electron` project headless on pull requests, in the merge queue and on every push to `develop`; `npm run test:e2e:linux` is the same run locally ([on an Apple Silicon Mac](e2e-testing.md#on-an-apple-silicon-mac) it needs an amd64 machine).

**Commands**:
```bash
npm run test:e2e                   # electron, timing and perf; headless by default (Docker on Linux, Tart VM on Apple Silicon, Hyper-V VM on Windows)
npm run test:e2e:visual            # Visual regression tests (visual project) – local-only
npm run test:e2e:update-screenshots  # Update visual baselines (on a Mac: e2e-testing.md § Replacing macOS baselines from the VM)
```

**E2E test files** (a selection of the 177 specs in `e2e/`, counted 2026-12-29 – a longer list is in [e2e-testing.md § Test files](./e2e-testing.md#test-files)):
- `html-preview-corpus.e2e.ts` - HTML-preview corpus acceptance (#74): the fixture corpus renders, the native view is sized on open, and the process-isolation floor holds
- `html-preview-links.e2e.ts` - in-page links and independent previews (sd-074b): a new tab per target and reuse on a second click, a `javascript:` link opens no tab, a link out of the project refused, `#anchor` scrolls; plus the external-link case, where an `https:` link asks first and the cancelled outcome is read back from the main log
- `html-preview-perf.e2e.ts` - the save-to-visible-change gate (sd-074b AC24), asserting the P95 against its budget
- `html-preview-approval.e2e.ts` - #111: nothing is fetched before approval, Allow then Confirm reaches a terminal state, the script loads inside the page, and the origin is written under `htmlPreview.allowlist.origins`. Uses the `localServer` fixture
- `html-preview-eviction.e2e.ts` - the fourth preview evicts the first to a still frame, and clicking its tab wakes it live again
- `html-preview-bounds.e2e.ts` – #124: the native page stays on its placeholder while the layout moves (editor squeeze, tree splitter, expanded terminal, zoom, window resize and maximize, find bar, permission band list). Helpers in `html-preview-bounds.harness.ts`
- `html-preview-drag-freeze.e2e.ts` – #124: during a splitter drag the page is hidden until main confirms and returns after the release, never drawn over the toolbar, tree or terminal
- `html-preview-frames.e2e.ts` – #124: same-project `src` and `srcdoc` frames on the `frames/` corpus – sealed execution, reload on save, blocked hosts in the permission band, refused frames on the badge, and the depth and count limits
- `html-preview-keyboard-focus.e2e.ts` – #124: Enter on the placeholder puts native focus in the page, and Escape hands it back to the band chip. The first test needs an unlocked screen
- `html-preview-open-in-browser.e2e.ts` – #124: the tree item and the toolbar button hand the file's real path to the browser-launch seam (`ERFANA_E2E_BROWSER_SEAM`), so no browser starts
- `html-preview-same-tab.e2e.ts` – #124: the link table with the "Open links in this tab" mode on and off, mode inheritance, and a moved tab's title, badge, watcher, Find, PDF name and zoom following the new page
- `html-preview-same-tab.history.e2e.ts` – #124: one file per tab, Back and Forward from the button and keys, a deleted page dropped from history, and what a page may do to history on its own
- `app-launch.e2e.ts` – Application launch, activity bar, welcome panel visibility
- `file-operations.e2e.ts` – Project tree file management (New File / New Folder / Rename / Delete / Copy + Paste), asserted against both the tree and the filesystem
- `tab-lifecycle.e2e.ts` – Editor tabs: open, switch, dirty state, and the unsaved-changes gate on every close path (button, Cmd/Ctrl+W, Close Others, Close All)
- `editor-save.e2e.ts` – Autosave and manual save reaching real disk, and the file-changed-on-disk conflict (Reload from Disk / Keep My Version)
- `markdown-toolbar.e2e.ts` – A Markdown file's preview tab and source code tab, the formatting commands against the real editor, and the document statistics footer
- `source-code-tab.e2e.ts` – The source code tab: which files open in it, saving, Wrap lines, the way to a preview and back, and previews that follow a saved change
- `reading-width-font-and-recents.e2e.ts` – Full width of the Markdown preview, terminal font size, and how many recent projects the Home tab shows
- `file-menu-project.e2e.ts` – **File > Open project** / **Change project** in the application menu
- `search-bar.e2e.ts` – Find in document: opening, match counting, next/prev with wrap, case sensitivity, closing, and reset on file change
- `settings-persistence.e2e.ts` – Settings overlay controls plus four settings asserted across a real restart (isolated `HOME`, because `~/.erfana/settings.json` is not covered by `--user-data-dir`)
- `workspace-layout.e2e.ts` – Activity-bar toggles, the Cmd/Ctrl+B and Cmd/Ctrl+J shortcuts, the markdown-only filter, recent projects, and the empty states
- `third-party-components.e2e.ts` – Monaco editor, xterm.js terminal, Mermaid diagrams
- `directory-watcher.e2e.ts` – Directory watcher pipeline (#104): verifies file creation via terminal appears in Project Tree within latency budget
- `context-menu-explain.e2e.ts` – Context menu Explain prompt flow: preview (selection gating, menu items, click-outside dismiss, Explain → terminal) and editor (disabled state, enabled after selection, Explain → terminal)
- `audio-transcription.e2e.ts` – Full audio import transcription lifecycle (real OpenAI API; runs only in the `transcription` project — see the env-var table below)
- `document-import.e2e.ts` – Document import dialog flow with PDF fixture (LiteParse)
- `welcome-open-toolbar-import.e2e.ts` – Welcome-screen Open/Change Project button (label toggle, real `file:openProject` IPC with the native dialog stubbed) and the Project Tree toolbar Import button
- `settings-logs.e2e.ts` – Settings overlay logs folder path display and Open button (#137)
- `fixture-smoke.e2e.ts` – Smoke tests for composed fixtures (testProject, withSettings, withOpenFile, appWithTestProject)
- `git-status.e2e.ts` – Git decorations in the Project Tree: file letter-badges, folder dots, priority bubbling (wiring smoke, not the #237 separator guard — that is the `gitStatus.logic.test.ts` unit suite)
- `git-status-on-edit.e2e.ts` – Badge refresh after an in-editor autosave, with no manual refresh: keystroke → autosave → chokidar `change` → IPC → store → row repaint
- `terminal-expand.e2e.ts` – Terminal maximize over the editor area (Cmd/Ctrl+Shift+M and the header button); covers AppDockLayout splitview manipulation that has no unit test
- `terminal-resize.e2e.ts` – Regression guard for the editor/terminal sash drag (real mouse drag; the editor area must actually shrink)
- `dockview-resize.e2e.ts` – Regression guard that dockview drag-to-resize survives CSS changes (#211 AC #7)
- `user-select.e2e.ts` – Organic selection coverage for #211 on two surfaces (markdown preview, settings overlay); the cross-cutting policy gate is `userSelect.audit.test.ts`
- `camera-mirror.e2e.ts` – Camera preview mirroring default + per-camera toggle, 16:9 `object-fit: contain` framing, native Enter-to-capture (#42); runs against Chromium's fake capture device and asserts the fake device is the one streaming
- `root-error-boundary.e2e.ts` – #60: a launcher-injected renderer crash must produce the recovery screen (details toggle, Copy / Open logs / Restart present) instead of a blank window, plus a negative case asserting the normal app renders when the crash flag is absent. Restart is asserted but never clicked — activating it relaunches the app mid-test
- `preview-refresh.e2e.ts` – #70: an open image tab repaints after an in-place rewrite and after an atomic replace, the status slot reaches `reloading` then returns to `idle`, zoom survives a same-size rewrite, a delete shows the banner and keeps the last image, and a `MutationObserver` proves there is no flicker. Uses `ImageViewerPage`; asserts the decoded `data-marker` rather than the raw `src`
- `preview-refresh-terminal.e2e.ts` – #70: an image path clicked in a terminal opens the image viewer, not Monaco. Separate spec because it needs `ERFANA_E2E_FAST_SHELL` on its own `electron.launch()` and because clicking a WebGL-rendered xterm link needs cell-grid geometry plus retries
- `image-export.e2e.ts` – #73, the *bytes* half: real pixel output for all eight supported extensions, an SVG rasterized at exactly 2x its intrinsic size, an animated GIF's first frame, a multi-size ICO's largest entry, PDF geometry (exactly one page, MediaBox = pixels × 0.75 pt — asserted with the same `verifyPdfGeometry` the runtime gate uses, so gate and assertion cannot drift), and alpha handling. Everything here needs a real Chromium decoder, which neither jsdom nor the electron-mocked main project has. Clipboard cases run serially, because the OS clipboard is a global resource
- `image-export.behaviour.e2e.ts` – #73, the *promises* half: the export follows the file rather than the panel (zooming changes nothing; rewriting the source between two exports changes everything), all three actions work from the full-screen overlay and show their toast above it, and a cancelled save dialog writes nothing and says nothing. Split from the spec above so both stay under the 500-line cap; the native save dialog is stubbed with `stubDialog` rather than via a production test hook
- `image-export.matrix.e2e.ts` – #73: the PDF and clipboard columns of acceptance criterion 1's 3 x 8 format grid, run from the panel toolbar, each row asserting that format's own expected pixel size (the PNG column lives in `image-export.e2e.ts`). Also carries the PDF page-size grid-regression case, which holds the one-CSS-pixel MediaBox tolerance
- `image-export.overlay-matrix.e2e.ts` – #73: the same 3 x 8 grid run from the full-screen overlay, asserted through overlay-scoped locators and the toast drawn above the overlay, including the per-format qualifier (GIF frame, ICO size, SVG 2x)
- `image-viewer-narrow.e2e.ts` – #73: the toolbar's narrow-width contract in a real Chromium layout — all eight controls stay visible and hit-testable at a 300 px panel, and Tab scrolls the rightmost one into view by scrolling the *toolbar*, with the panel container's `scrollLeft` asserted to stay 0
- `visual-regression.e2e.ts` – Visual regression for 6 UI states (see below)

**E2E environment variables**:

| Variable | Set where | Effect |
|----------|-----------|--------|
| `ERFANA_E2E_FORCE_CRASH=1` | Launch environment of the Electron process (the spec sets it per launch) | Makes the main process append `--erfana-force-crash` to `webPreferences.additionalArguments`; the preload re-exposes it as `window.__ERFANA_FORCE_CRASH__` and `App.tsx` throws during render. **Launcher-only** (the renderer cannot set it) and gated on `!app.isPackaged`, so a shipped build ignores it outright. Drives `root-error-boundary.e2e.ts`. See `buildAdditionalArguments()` in `src/main/index.ts` |
| `ERFANA_E2E_FAST_SHELL=1` | Launch environment | POSIX only: the PTY bootstrap execs `/bin/sh -i` instead of `exec -l "$SHELL" -i`, so no user rc files are sourced and terminal specs start deterministically (a heavy zsh framework can otherwise cost seconds). Production and any run without the variable are unchanged. See `TerminalService.createTerminal()` and [known issues](../known-issues.md) |
| `ERFANA_E2E_BROWSER_SEAM=1` | Launch environment (`html-preview-open-in-browser.e2e.ts` sets it in `test.beforeAll`) | #124: in an unpackaged build only (`app.isPackaged` is checked first), a function at `globalThis.__erfanaE2eBrowserLaunch` in the main process replaces the real browser launch, so no test ever starts a browser. See `browserLauncher.ts` and [e2e-testing.md](./e2e-testing.md) |
| `ERFANA_E2E_TRANSCRIPTION=1` | Shell running Playwright | Enables the `transcription` Playwright project (`audio-transcription.e2e.ts`), which makes real, paid OpenAI API calls; also needs `OPENAI_API_KEY`. Without it the project is `grepInvert`-ed to nothing, and the `capability-summary` reporter prints a `SKIPPED CAPABILITIES` line so the gap is auditable rather than a silent green tick |
| `ERFANA_E2E_MENU_LAYER=1` | Shell running Playwright (the runner scripts forward it into the Linux container and the macOS and Windows VMs) | The fixtures launch every app with the menu layer (#530) on wherever neither `ERFANA_MENU_LAYER` nor a spec's `appEnv` chooses; unset or `0` keeps the default, off. See [e2e-testing.md](./e2e-testing.md) |
| `ERFANA_E2E_WINDOWS_VM_WORKERS=N` | Shell running `npm run test:e2e` on Windows | `scripts/e2e-windows-vm.ps1` passes `--workers=N` to the VM run; unset keeps the config's 2. Ignored with `CI` set or `--workers` / `-j` in the arguments. See [e2e-windows-vm.md](./e2e-windows-vm.md#risks) |
| `ERFANA_E2E_WIN_VM=<name>` | Shell running the Windows VM scripts | The Hyper-V VM to use (default `erfana-e2e`). See [e2e-windows-vm.md](./e2e-windows-vm.md) |
| `ERFANA_TEST_BUILD=true` | Build environment (`npm run build:mac:test`) | afterPack (`scripts/fuses.js`) leaves `EnableNodeCliInspectArguments` **on** and renames the bundle with a "(TEST BUILD)" suffix. Required for `--inspect`-based debugging of a packaged app; never distribute such a build |

`OPENAI_API_KEY` (from `.env`, see `.env.example`) is the only credential any suite needs.

**Shared utilities**:
- POM classes in `e2e/pages/` – see [e2e-testing.md](./e2e-testing.md#pom-classes)
- Composed fixtures in `e2e/fixtures/index.ts` – see [e2e-testing.md](./e2e-testing.md#composed-fixtures)
- Locators in `e2e/utils/locators.ts`: `byTestId`, `byDynamicTestId`, `waitForTestId`, `waitForTestIdHidden`
- Wait helpers in `e2e/utils/wait-helpers.ts`: `waitForIpcComplete`
- Backward-compatible adapter in `e2e/utils/helpers.ts` – see [E2E Helpers](./e2e-helpers.md)

See Spec #011 (archived) for the specification.

### Visual regression (Spec #019, archived)

No CI workflow runs this project, so run it yourself after a change to a screen below or to the built-in browser. Screenshot-based comparison for 6 core UI states:
- **(a)** Welcome panel – empty project
- **(b)** Editor loaded – tree + a Markdown preview tab + terminal
- **(c)** Terminal open – split view with terminal
- **(d)** Settings overlay – full-screen settings
- **(e)** Confirm dialog – quit confirmation overlay
- **(f)** Image viewer toolbar – narrow panel (#73); the only case about a single row rather than a whole window, and it seeds its image fixtures through its own extended test object so states (a)–(e) keep byte-identical baselines

**Key details**:
- Baselines in `e2e/screenshots/` with platform suffix (e.g., `welcome-empty-darwin.png`). Both the `darwin` and the `win32` set are committed for all six states; the `win32` set was regenerated on 2026-09-04 after page-level captures were clipped. The seven built-in browser captures (`visual-regression.browser.e2e.ts`, #448) have both sets, but their `win32` set is out of date ([#681](https://github.com/qodeca/erfana/issues/681)) – see [e2e-testing.md § Playwright configuration](./e2e-testing.md#playwright-configuration)
- Deterministic rendering: the fixture pins the window's content size (`VISUAL_CONTENT_SIZE` in `e2e/fixtures/index.ts`: 1384x861 on Windows, 1400x868 on macOS – the content area of the app's default window, which the baselines were captured at) and checks the size was granted; 1x DPR (`--force-device-scale-factor=1`); page-level captures (a)–(c) pass `clip: PAGE_CLIP`, a 1280x800 rectangle. Before #267 the resize ran before the window existed and usually did nothing, so a slow run that let it land failed all five cases. Element-level captures (d)–(f) need no clip
- Monaco cursor blink disabled; minimap and scrollbar masked
- A missing baseline does **not** skip: `assertBaselineExists()` throws, and `playwright.config.ts` sets `updateSnapshots: 'none'`, so nothing is auto-written on a first run. Generate a new platform's set with `npm run test:e2e:update-screenshots` and commit it
- `maxDiffPixelRatio: 0.01`, `retries: 0` (diffs must be investigated, not retried)
- With `CI` set, the visual launch records video of every run into `test-results/videos/` (`buildVisualLaunchOptions` in `e2e/fixtures/launch-helpers.ts`), not only on failure

See `specs/archived/spec-t2-019-visual-regression-ci/` for the full specification (archived spec).

### Coverage
- Generate per-project coverage reports: `npm run test:cov`
- Reports written under `coverage/<project>/` (lcov + HTML)
- Build outputs (`out/`) are excluded from coverage to keep signal clean
- Thresholds and per-file floors: see *Coverage gates and ratchet policy* above
- Run it on a quiet machine. Another heavy job on the same machine (for example, an Electron build linking) makes it fail even though the code is correct: on Linux, during a link, 6 files failed – 5 with "Test timed out in 5000ms" and one timing budget with "expected 114.4 to be less than or equal to 45". The same 6 files run alone passed, and so did the whole suite once the link was done. Before you report a `test:cov` failure, check the machine load, then run the failed files alone, then the whole suite again

---

### Visual/MCP Test Scenarios

**[test-scenarios.md](./test-scenarios.md)** - 10 comprehensive test scenarios

**UI Verification** (1-5):
- Application launch & UI verification
- File tree navigation
- Markdown formatting toolbar
- Source code tab and Markdown preview
- Auto-save functionality

**Interaction Tests** (6-10):
- Keyboard shortcuts
- Context menu operations
- Multi-file tabs
- Document statistics
- Panel protection

**Perfect for:** Verifying UI and testing user interactions with Circuit Electron MCP

---

## 🚀 Recommended Workflows

### After Making Code Changes
1. Unit tests: `npm run test`
2. Run the [manual smoke set](./manual/smoke.md) and the cases of the part that you changed: `npm run manual -- cases --feature <ID>`
3. Optionally: build `npm run build` for full-package checks

### Comprehensive Testing
1. Run unit/integration tests (Vitest)
2. Run functional E2E tests: `npm run test:e2e`
3. Run visual regression tests: `npm run test:e2e:visual`
4. Run the [manual cases](./manual/README.md#which-cases-to-run) of priority 1 and 2

### Learning Circuit Electron MCP
1. Start with simple flows from [test-scenarios.md](./test-scenarios.md)
2. Use screenshots to debug visually

---

## 📋 Prerequisites

For unit/integration: `npm ci` (vitest, Testing Library, and jsdom are already devDependencies), then `npm run test`.

Each vitest run uses at most half the cores (at least two) – `vitest.workers.ts`, #171 – so parallel agent runs do not saturate the machine; `VITEST_MAX_WORKERS=8` or `VITEST_MAX_WORKERS=75%` overrides it for one run or one machine.

For MCP visual testing:
1. Build: `npm run build`
2. Circuit Electron MCP configured in `.mcp.json`

---

## See Also

- [E2E Testing Guide](./e2e-testing.md) - Playwright E2E testing documentation
- [Test Scenarios](./test-scenarios.md) - Visual/MCP test scenarios
- [Engine switch A0 results](./engine-switch/probes/README.md) - Early `<webview>` measurements on the own Electron build, per OS
- [Engine switch A9 results](./engine-switch/a9/linux-x64.md) - Behaviour checks for `<webview>` pages (dialogs, zoom, full screen G-18, downloads, permissions, drag types G-27) on the own build, Linux
- [Engine switch A9 results, Windows](./engine-switch/a9/windows-x64.md) - The same checks on the own build, Windows (the Hyper-V e2e VM)
- [Engine switch A9 results, macOS](./engine-switch/a9/macos-arm64.md) - The same checks on the own build, macOS (the Tart VM); G-18 fixed there by engine fix 7 (erfana.2)
- [Attack suite register](./engine-switch/attack-suite.md) - Where each engine-plan attack row G-01 to G-32 lives, and which are still missing
- [Development Tasks](../development-tasks.md) - Common development patterns
- [Architecture](../architecture.md) - Application structure
- [UI Components](../ui-components.md) - UI system details
- Spec #011 (archived) – UI testing compatibility specification

---

## 💡 Examples

### Unit Tests
- Renderer tests: `src/renderer/src/**/*.test.tsx`
- Prompt system tests: `src/renderer/src/prompts/*.test.ts` and `src/renderer/src/prompts/*.test.tsx`
- Test utilities: `src/renderer/src/prompts/__test-utils__/` (fixtures, mocks)

### Visual/MCP Tests
- Follow flows in [test-scenarios.md](./test-scenarios.md)

## Made-up keys

The secret scan stops a push when a file holds text that looks like a real key, also in a test. When a test needs a key, a token or an id, write it with `madeUpKey` from `src/shared/testing/madeUpKey.ts`:

```ts
const token = madeUpKey(32) // 0123456789abcdef0123456789abcdef
const key = madeUpKey(20, 'sk-') // sk-0123456789abcdef0123
```

The scan never takes a call of that function for a key. Do not add lines to `.gitleaksignore` for new tests. A pull request is scanned for its own commits, so a key that you remove in a later commit is still found: change the commit before the first push.

## Parked tests

A test that fails at random can be parked for at most 14 days. Only the owner decides that. Add an entry to `e2e/parked-tests.json`:

```json
[{ "title": "Project tree opens a file", "file": "tree.e2e.ts:12", "issue": "#1234", "since": "2027-01-01", "until": "2027-01-15" }]
```

`title` holds the titles of all `describe` blocks and of the test, with one space between them. The file must be right too: both are part of the match. A test with hostile pages (the files of `browser-isolation` in `playwright.config.ts`) is never parked. A parked test does not run on pull requests. It runs each night, in the `parked` project, and does not make the night red. On its `until` day it blocks again by itself.
