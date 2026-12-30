# Erfana Documentation

## Overview
Erfana is an agent-native Markdown workspace – an Electron app that runs a terminal coding agent such as Claude Code beside the editor, with live preview, a project tree, and a Claude Code context-window meter.

## User guide

- [Erfana user guide](./user-guide/README.md) – Illustrated walkthroughs and reference for people using Erfana
- [About Erfana and Qodeca](./about.md) – Why Erfana is open source, how it is licensed, and who builds it

## Onboarding (For New Developers)
- [Getting Started](./getting-started.md) – Day 1 setup and orientation
- [Quick Reference](./quick-reference.md) – Command cheat sheet and common workflows
- [Glossary](./glossary.md) – Project terminology and definitions

## Documentation Structure

### Core Documentation
- [Architecture](./architecture.md) - System architecture and design patterns
- [API Services](./api-services.md) - Main process services and IPC handlers
- [API Services – Features](./api-services-features.md) - Feature service implementations (Git, Transcription, Camera, etc.)
- [IPC Patterns](./ipc-patterns.md) - Inter-process communication patterns
- [Security](./security.md) - Security considerations and implementations
  - [Trusted Types assessment](./security/trusted-types-assessment.md) - Engine plan S17: why the main window does not adopt Trusted Types yet, and the main-side sub-frame watch (detection) for #614
- [Error Codes](./error-codes.md) - Project-wide `ErrorCode` enum index (grouped by category; operator actions for the most-visible ones)
- [Architecture Decision Records](./adrs/README.md) - Durable rationale for load-bearing design choices; the index lists every record
- [Technical Debt](./technical-debt.md) - Technical debt tracking and priorities

### Feature Documentation
- [Core features](./features/README.md) - Catalogue of the shipped features (editor, project tree, terminal, prompt templates, export, import, transcription, Claude Code status bar). Referenced from the root `CLAUDE.md` rather than inlined there
- [Editor](./editor/README.md) - Monaco editor, source code tabs, Markdown preview, Mermaid diagrams (full-screen viewer), PDF/DOCX export
  - [Export](./editor/export.md) - PDF and DOCX export pipeline
  - [Mermaid Viewer](./editor/mermaid-viewer.md) - Full-screen diagram viewer with zoom and pan
- [HTML Preview](./html-preview/README.md) - Live `.html` preview running real CSS + JS in a sealed process, with a per-project host allowlist, auto-refresh, find-in-page and PDF export (issue #74), plus same-project frames, same-tab links with Back and Forward, Open in default browser, and keyboard entry into the page (issue #124), plus comments on page elements stored in the `.html` file (v0.23.0). Threat model in [Security § HTML preview](./security.md#html-preview)
- [Erfana comments – format v1](./html-comments/format-v1.md) - Public spec, final for v1, of the `erfana:comment v1` block that HTML and Markdown Preview comments store in the `.html` or `.md` file: grammar, `@data` schema, escaping, placement, damaged blocks and rules for coding agents
- [Image Viewer](./ui-components.md#image-viewer-panel) - Image preview panel with zoom, pan, and fullscreen
- [Terminal](./terminal/README.md) - xterm.js terminal integration
  - [Bootstrap Pattern](./terminal/bootstrap-pattern.md) - Clean initialization without artifacts
  - [Scroll Fixes](./terminal/scroll-fixes.md) - v0.3.1 scroll preservation and scroll to bottom button
  - [Flickering Prevention](./terminal/flickering-prevention.md) - v0.3.2 rendering stability fixes
  - [Troubleshooting](./terminal/troubleshooting.md) - Known issues and solutions
- [Project Panel](./project-panel.md) - File explorer and project management
- [Drag-Drop](./drag-drop/README.md) - VS Code-style file reorganization, external file drop, keyboard shortcuts
- [File Watching](./file-watching/README.md) - Auto-refresh and file monitoring: the native project watcher on macOS and Windows, chokidar on Linux and for single files, content-only saves that skip the tree re-read
  - [Patterns & Testing](./file-watching/patterns-and-testing.md) - Implementation patterns and test scenarios
  - [Technical Details](./file-watching/technical-details.md) - Performance, security, edge cases
- [Prompt Templates](./prompts/README.md) - context-menu templates that send a selection to the CLI agent in the terminal (v0.3.4)
  - [AutoExecute Overview](./prompts/autoexecute-overview.md) - Feature overview and architecture
  - [AutoExecute Technical](./prompts/autoexecute-technical.md) - Write pipeline, wait-for-quiet Enter and per-terminal send queue (#449)
  - [AutoExecute Testing](./prompts/autoexecute-testing.md) - Test coverage and mocking strategy
  - [AutoExecute Reference](./prompts/autoexecute-reference.md) - Implementation files and error handling
- [Logging](./logging.md) - Logging layer, log levels, file rotation, settings
- [Settings](./settings.md) - Settings overlay implementation notes: storage and parse rules, API-key and model storage, the `files.exclude` list, removed settings. The user-facing list of settings is the [settings reference](./user-guide/reference/settings.md)

### UI/UX
- **[Design system](design-system/index.html)** - the cards that decide the foundations, each component and each pattern (MANDATORY for UI changes; open it in a browser). How to use and change it: [`design-system/README.md`](design-system/README.md); every `deviates:` marker in the code: the [deviation register](design-system/deviations.html)
- [UI Style Guide](./ui-style-guide.md) - the `erf-` class namespace and token-discipline notes; every other section is a stub pointing at a card (text selection and dark-only are on the [Theme card](design-system/system/foundations/theme.html))
- [UI Style Guide Reference](./ui-style-guide-reference.md) - common token gotchas left over from the v0.5.3 token migration
- [UI Components](./ui-components.md) - React component architecture
- [Keyboard Shortcuts](./keyboard-shortcuts.md) - Application keyboard shortcuts

### Development
- [Development Tasks](./development-tasks.md) - Build, test, and deployment
- [Continuous Integration](./ci.md) - GitHub Actions workflows (`checks.yml` on every push, carrying six of the seven required checks – the seventh, `Secret scan`, is `secret-scan.yml`; the macOS `e2e.yml` **disabled** since 2026-04-25, with the `E2E (Linux, xvfb)` job in `e2e-linux.yml` – required on `develop` (owner decision 58) – as the only required full e2e run on pull requests and `Browser isolation` (`browser-isolation.yml`, the built-in browser's hostile-page suite, advisory until the owner makes it required); `release.yml` and `whisper-binaries*.yml` for release flow), retry patterns, visual-on-CI gap
- [Build](./build/README.md) - electron-builder, ASAR, fuses, troubleshooting, and a test app beside your installed one
  - [Linux packages](./build/linux.md) - The `.deb` and `.rpm`: build, install, what differs from macOS, how to test them, and traps (no window at start, keyring, library lists)
- [Engine notes](./engine/README.md) - Erfana's own Electron build, which it runs on since 2026-12-24, and the records of the work on it; what is left to do is in [spec 027](../specs/spec-t3-027-erfana-engine-ship-ready/requirements/01-overview.md)
  - [Attack suite register](./testing/engine-switch/attack-suite.md) - Where each engine-plan attack row G-01 to G-32 lives in the repo, and which are still missing
  - [A0 results](./testing/engine-switch/probes/README.md) and [A0 design notes](./engine/a0-design-notes.md) - Early measurements of the `<webview>` on the own build (Linux, Windows, macOS) and the page-host and key decisions they force
- [Release signing keys](./release-pubkey.txt) - Published minisign public keys (primary + standby rotation) for verifying release artifacts
- [Windows Enablement](./windows/README.md) - Phase roadmap, Windows-only behaviour and the test-flake register. **[`implementation-plan.md`](./windows/implementation-plan.md) § Status snapshot is the canonical status.** Issue, PR and release numbers from before the public-repo migration do not resolve on `qodeca/erfana`; the provenance banner at the top of each `docs/windows/` file explains how they are kept
  - [Implementation Plan](./windows/implementation-plan.md) - Canonical phased roadmap + status snapshot + Phase 4 test inventory
  - [Gap Analysis](./windows/gap-analysis.md) - Feature-parity baseline (P0/P1/P2 with file:line refs)
  - [Contributing](./windows/contributing.md) - Branch strategy, commit scope, test expectations, reviewer checklist, **amendment-not-drop discipline**, **test-file split policy**, **`src/main/utils/` tier rules**
  - [Deferred Work](./windows/deferred-work.md) - D1–D8 ledger (Phase 2 review aftermath); [Deferred Work — Phase 4](./windows/deferred-work-phase4.md) - D9–D12 (Phase 4 audit aftermath). Both tracked in #168 (pre-migration reference, does not resolve on the public repo)
  - [Known test flakes](./windows/known-flakes.md) - Windows-host flake register with status, issue link, and remediation-patterns cheat-sheet (fake timers, mocked-fs splits, per-platform e2e budgets, offset-deque)
  - [Whisper Trust Chain](./windows/whisper-trust-chain.md) - **4-layer client-side trust model with composition diagram and attacker model**
  - [Whisper Support Runbook](./windows/whisper-support-runbook.md) - **Operator playbook for Phase 4 error codes** (`WHISPER_MANIFEST_INVALID`, `WHISPER_DOWNGRADE_BLOCKED`, `WHISPER_CPU_UNSUPPORTED`, etc.) with diagnostic trails + stuck-user procedures
  - [Phase 4 binary spec](./windows/phase4-binary-spec.md) - Pinned SHAs for `whisper-build-v1.8.4-erfana2` (and the retired `erfana1`)
  - [Build Setup (Windows)](./build/windows.md) - Node 24, Python 3.12, VS 2022, Developer Mode, long paths
  - [Whisper-binaries CI runbook](./build/whisper-binaries.md) - Ops procedure for self-hosted whisper.cpp rebuilds + cert-revocation + monthly canary + **app-side pin-bump checklist** + **minisign gotchas** + **rejected approaches**
- [Large Project Performance Plan](./large-project-performance-plan.md) - EMFILE mitigation, worker threads, diagnostics, single-flight tree reads (#208), the Windows watcher and exclude list (#211), and the v0.22.0 work: a virtualized project tree, a lazy and parallel tree walk, and content-only saves that skip the tree re-read
- Performance measurements (`performance/`) - how each number was measured, with the raw data and scripts beside each page
  - [Content-only saves no longer re-read the tree](./performance/watcher-structural-refresh.md) - finding [29], v0.22.0
  - [Terminal output batching and flow control](./performance/terminal-output-batching.md) - finding [30], v0.22.0
  - [Typing in a large Markdown file: the deferred preview](./performance/2026-10-21-deferred-preview.md) - finding [31], v0.22.0
  - [Deferred Markdown preview: remembered link checks](./performance/deferred-markdown-preview.md) - finding [31], v0.22.0
  - [Opening a large project: the lazy tree walk](./performance/2026-10-22-lazy-tree-walk.md) - finding [32], v0.22.0
  - [Manual Windows run on a 222k-entry project](./performance/211-large-project-windows-run.md) - #211, W17 (no-exclusion arm)
  - [Built-in browser: pick highlight latency](./performance/browser-025-highlight.md) - spec 025, 025-AC-049 (Linux; macOS history)
  - [Built-in browser: send latency](./performance/browser-025-send.md) - spec 025, 025-AC-050 (macOS)
- Spikes (`spikes/`) - time-boxed findings that a decision rests on
  - [ASAR packaging with integrity enforcement](./spikes/2026-10-22-asar-integrity.md) - the v0.22.0 `app.asar` integrity check
  - [How `fs.watch` behaves on Windows](./spikes/211-windows-fs-watch.md) - #211, W0
  - [What the #138 capture design assumes](./spikes/138-capture-spike.md) - user-guide screenshots
  - [HTML Preview comments, phase P0](./spikes/html-preview-comments.md) - the probes that revision 3 of the comments design rests on
- [Testing](./testing/README.md) - Testing strategies and coverage
  - [E2E Testing](./testing/e2e-testing.md) - Playwright/Electron E2E guide
  - [E2E Selectors](./testing/e2e-selectors.md) - `data-testid` catalog (`testids.ts` is the source of truth)
  - [Test Scenarios](./testing/test-scenarios.md) - Manual/MCP visual test scenarios
  - [Manual test scenarios](./testing/manual/README.md) - All test cases for the whole app, for a computer-use agent, with the setup of the machine and the test data
  - [E2E Helpers](./testing/e2e-helpers.md) - Test utility functions
  - [E2E Third-Party](./testing/e2e-third-party.md) - Monaco, xterm.js, Mermaid patterns
  - [E2E Debugging](./testing/e2e-debugging.md) - Debugging and CI/CD
  - [E2E Troubleshooting](./testing/e2e-troubleshooting.md) - Common issues and fixes
  - [E2E Lessons Learned](./testing/e2e-lessons-learned.md) - Hard-won testing insights
  - [Quick Checks](./testing/quick-checks.md) - Minimal Terminal/Watcher smoke checks
  - [AI regression root cause](./testing/ai-regression-root-cause.md) - Why agent changes break working features despite the test suite
  - [AI agent operating model](./testing/ai-agent-operating-model.md) - Plan v4: autonomous agent team that must prove its work
  - [Operating model decisions](./testing/ai-agent-operating-model-decisions.md) - Owner decisions that the plan must follow
  - [M1 build map](./testing/m1-build-map.md) - Every M1 ("Lock the gate, Linux") item: what it waits for, size and build order
  - [Raw-results bundles](./testing/proof-raw-results.md) - The fixed format in which PR-side test jobs hand their results to the trusted verdict job
  - [E2E worker audit](./testing/e2e-worker-audit.md) - Which e2e tests cannot share a machine, and how many workers each Linux shard should run
  - [Flake ledger](./testing/flake-ledger.md) - E2E tests that fail at random, with evidence and status (no retries)
  - [M0 check-first results](./testing/m0-check-first.md) - Measured answers to the operating model's M0 check-first steps (F13, G59, G79, G100, G102)
  - [M1 check-first results](./testing/m1-check-first.md) - Answers to the operating model's M1 check-first steps (F5, F8, F30, G61, G66)
  - [Red-team suite](./testing/redteam-suite.md) - The M0 exit test and nightly red-team run: each attack, how to run it, what it needs first
  - [Agent supervisor](./testing/agent-supervisor.md) - Starts, watches and restarts agent sessions; the lead lease (operating model M0, G9/G10)
- [EPIPE Error Handling](./epipe-error-handling.md) - Console output error prevention

### Troubleshooting
- [Known Issues](./known-issues.md) - Current limitations and workarounds
- [Troubleshooting](./troubleshooting.md) - Common problems and solutions
- [Advanced Troubleshooting](./troubleshooting-advanced.md) - Deep debugging techniques

### Claude Code Integration
- [GitHub Issues Protocol](./claude-code/github-issues-protocol.md) - When/how Claude Code uses `gh` CLI for issues
- [Agent guard](./claude-code/agent-guard.md) - Claude Code hook that refuses safety-system commands (pushes to protected branches, secrets, settings, release and approval tags) inside Erfana clones; owner installs it machine-wide

### Technical Details
- [HTML Rendering](./rendering/README.md) - Markdown to HTML conversion architecture

### Design records and plans

Not to be confused with **[`docs/design-system/`](design-system/index.html)**, which is the design system – rules for the whole app. Every feature design lives in `docs/designs/<functionality>/`, one folder per functionality with its own `README.md`; a design there cites cards and never decides a system rule. The full list, screens included, is the generated [`designs/index.html`](designs/index.html) (folder rules: [`designs/README.md`](designs/README.md)); the entries below are the most-linked notes.

- [Packaging guards for `extraFiles` / `extraResources`](./designs/packaging/design-issue-55.md) - Build-time leak guards beyond the `files:` allowlist (issue #55)
- [Renderer crash on very large projects](./designs/large-projects/design-issue-60.md) - `flattenTree` stack overflow, error containment (root + panel boundaries), crash trail (issue #60)
- [Multi-page HTML preview](./designs/html-preview/multi-page/design-issue-124.md) - Frames, same-tab links with history, and Open in default browser (issue #124)
  - [Part 1: the preview stays inside its panel](./designs/html-preview/multi-page/design-issue-124-part1.md)
  - [Part 2: frames show pages from the same project](./designs/html-preview/multi-page/design-issue-124-part2.md)
  - [Part 3: links can open in the same tab](./designs/html-preview/multi-page/design-issue-124-part3.md)
  - [Part 4: open in default browser](./designs/html-preview/multi-page/design-issue-124-part4.md)
  - [Phase 5 as built – deviations log](./designs/html-preview/multi-page/design-issue-124-impl.md)
  - [Planned files](./designs/html-preview/multi-page/design-issue-124-files.md) and [planned files, G6 and G7](./designs/html-preview/multi-page/design-issue-124-files-g6g7.md)
- [Claude Code status bar](./designs/context-meter/216-claude-status-bar.md) - Per-terminal context status bar design (issue #216; Windows follow-up #217)
- [Model capability registry](./designs/context-meter/41-model-capability-registry.md) - Shared model-id parser + context-window capability table (issue #41)
- [Context-meter freeze after compaction](./designs/context-meter/47-context-meter-freeze.md) - Bounded fallback read + per-file-version result cache (issue #47)
- [Clipboard service](./designs/clipboard/issue-203-clipboard-service.md) - Central text-clipboard service design (issue #203)
- [Large projects on Windows](./designs/large-projects/211-large-project-windows-watcher.md) - Native Windows directory watcher, the `files.exclude` list, and the watcher starting after the first tree read (issue #211); measured in the [W0 spike on `fs.watch`](./spikes/211-windows-fs-watch.md) and the [W17 manual Windows run](./performance/211-large-project-windows-run.md) (no-exclusion arm; the with-exclusion arm is pending)
- [`http://` and IPv6 in the preview](./designs/html-preview/108-http-and-ipv6-in-the-preview.md) - What Chromium does with `http://` and IPv6 hosts in the HTML preview (issue #108)
- [Illustrated user guide](./designs/user-guide/README.md) - Guide outline, screenshot list, demo project and capture script (issue #138, proposed); [feature inventory](./user-guide/feature-inventory.md), [research](./designs/user-guide/research.md), [spec and plan](./features/138-user-guide.md)
- [README and GitHub presentation](./designs/readme/README.md) - Banner, the first demo loop (since replaced by the spec 023 video), page structure and fact audit for the README redesign (issue #139)
- [HTML preview with CSS and JavaScript](./designs/html-preview/sd-074-html-preview.md) - Sealed-box live preview that runs a project's real CSS and JavaScript (spec 074, issue #74)
- [Preview link navigation and multiple views](./designs/html-preview/sd-074b-preview-navigation-and-multiview.md) - In-page link navigation and independent preview tabs (spec 074; superseded in part by #124)
- [HTML Preview comments](./designs/comments/html-preview-comments.md) - Comments on page elements, stored as `erfana:comment v1` blocks in the `.html` file (shipped in v0.23.1); sub-frame decision in [ADR 0005](./adrs/0005-sub-frame-preload-one-receive-channel.md)
- [Comments in the HTML and Markdown previews](./designs/comments/README.md) - Index of the comment designs: the shared comment base, [Markdown Preview comments](./designs/comments/markdown-preview-comments.md), [selection comments](./designs/comments/selection-comments.md) and [comments v2](./designs/comments/comments-v2.md) (spec 024); overlay decision in [ADR 0006](./adrs/0006-overlay-core-in-the-sealed-preload.md)

### Future Features (Planned)
- [Graph Engine](./future/graph-engine.md) – SQLite + vec + FTS5 knowledge graph (not yet implemented). The full specification lives in [`future/graph-engine/`](./future/graph-engine/), covering the data model, embeddings, hybrid search, MCP server, packaging and performance, plus a milestone-by-milestone [implementation guide](./future/graph-engine/implementation-guide/) and [wireframes](./future/graph-engine/wireframes/)
- [Source Grounding](./future/source-grounding/README.md) – NotebookLM-style source grounding research for audit document generation

## Quick Start

**New to the project?** Start with [Getting Started](./getting-started.md), then browse [Quick Reference](./quick-reference.md) and [Glossary](./glossary.md).

**Building features?** Read [Architecture](./architecture.md) → pick your area (Editor, Terminal, etc.) → review [IPC Patterns](./ipc-patterns.md) and, for anything with a UI, the [design system](design-system/index.html).

**Testing?** Run `npm run test` for unit tests, `npm run test:e2e` for E2E tests. See [Testing](./testing/README.md) for strategies.

**Stuck?** Check [Known Issues](./known-issues.md) → [Troubleshooting](./troubleshooting.md) → [E2E Troubleshooting](./testing/e2e-troubleshooting.md).

## Changelog

- [CHANGELOG](./CHANGELOG.md) – Per-version release notes (v0.9.0 onward; v0.8.x and v0.3–v0.5 in the [Archive](#archive); v0.6.x–v0.7.x have no entries). Latest release: v0.30.0-beta.1 (beta, 2026-12-30)
- [Changelog fragments](../changelog.d/README.md) – where a pull request records its change instead of editing the changelog; folded into the changelog at release
- [Release notes](./release-notes/README.md) – Per-version release-notes files used as GitHub release bodies (v0.9.5 onward)
- [Release incidents](./release-incidents/index.md) – Running log of `release.yml` failures with matched signatures and fixes

## Archive

Archived documentation was removed from the tree on 2026-10-25. It stays in git history, at these links:
- [Resolved Issues](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/resolved-issues.md) – Issues fixed in past versions
- [Changelog v0.3–v0.5](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v03-v05.md) – Historical changelog entries
- [Changelog v0.8.x](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/changelog-v08.md) – Historical changelog entries for the v0.8 series
- [Video import fixes (2026-03-07)](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/2026-03-07-video-import-fixes.md) – Completed implementation plan for video import (#110)
- [Phase 2 closure (2026-04)](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/archive/phase2-closure-2026-04.md) – Seven-stream closure plan for Windows enablement Phase 2, archived 2026-08-07

## Process documents and folders

The process documents sit at the repository root: [SDLC.md](../SDLC.md) (how work moves; special cases in [sdlc-details.md](./claude-code/sdlc-details.md)), [AGENTS.md](../AGENTS.md) (what every agent runs), [CODE_REVIEW.md](../CODE_REVIEW.md) and [BACKWARD_COMPATIBILITY.md](../BACKWARD_COMPATIBILITY.md). Every design goes in `designs/<functionality>/` – no single-file notes are left loose in `designs/`. The exception is the owner's trial of one dated folder with one file and no README ([rules](designs/README.md)).

A folder appears when its first document does, so some of these do not exist yet.

| Path | What lands there | Who it is for |
|---|---|---|
| `designs/` | one folder per functionality, each with a `README.md` (a dated trial folder holds one file instead); the [folder rules](designs/README.md) and the generated [index](designs/index.html) | whoever builds or reviews a screen |
| `plans/` | one dated file per plan, `YYYY-MM-DD-<name>.md` | whoever does the planned work |
| `adrs/` | decision records and architecture pages (shared with the records above) | anyone about to reverse a choice |
| `spikes/` | the findings page of a spike, never its prototype code | whoever decides after the spike |
| `runbooks/` | what to do when an alert fires, how a release is rolled back | whoever is on call |
| `deprecations/` | what goes, its replacement, the dates | callers of what goes |
| `performance/` | how a number was measured, and the baselines | whoever changes a hot path |
| `migrations/` | one page per schema, data or format move, with a `reversibility:` line | whoever runs or reviews the move |
