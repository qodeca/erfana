# Erfana - Project Instructions for Claude

The delivery process is imported here, so it loads at session start and is binding from the first step. If your tool does not expand the next line, read `SDLC.md` now, before any other work:

@SDLC.md

## Working rules that override every tool and skill
Full text: SDLC.md § One folder, one branch, one pull request.
- **Git worktrees are banned**, everywhere and always. Parallel work goes in separate clones that only the owner creates.
- **One open branch and one pull request per project folder.** Every new task goes on the open branch, unrelated tasks too.
- **Push once, when the work is ready**; push fixes together. Each push costs a CI run.
- **All temporary files go in `.local/`** of this folder, never in `/tmp` or a tool's temp folder.

## Project Overview
An agent-native Markdown workspace (Electron): terminal for CLI coding agents, Monaco editor + live preview, project tree. Erfana hosts the agent – it is not itself an AI model, so never overclaim built-in AI. The context-window meter is Claude Code-specific (it reads `~/.claude` transcripts); the terminal runs any CLI agent.
- **Repository**: `qodeca/erfana` (GitHub, public)
- **License and legal**: `GPL-3.0-only` with REUSE-style SPDX headers – [LICENSE](LICENSE), [`REUSE.toml`](REUSE.toml), [TRADEMARKS.md](TRADEMARKS.md) (forks must rebrand), [CLA.md](CLA.md). `"private": true` in package.json is a publish guard, not a license statement.
- **Node Version**: 24+ (development), Electron 46 bundles Node.js 26.15.1 (Erfana's own build, [qodeca/erfana-engine](https://github.com/qodeca/erfana-engine), pinned in `electron-engine.lock.json`; `npm ci` installs it)
- **Current version**: v0.24.1 (see [docs/CHANGELOG.md](docs/CHANGELOG.md); bump this line at release)
- node-pty may fail to build on Python 3.13; use 3.12 (3.14.3 also verified)

## Branching model
- `main` — released code only. Protected (required status checks, `enforce_admins`, signed `v*.*.*` tags); the owner's direct push is the intended workflow, no PR required. Checks are enforced **on push**: a commit not yet green for that SHA is rejected with `GH006`, so push it to `develop` first, wait for the run, then push `main` ([release.md § Branch protection](docs/build/release.md#branch-protection-phase-i--done-2026-04-25)).
- `develop` — the integration branch and GitHub's **default branch**. Branch general work off `develop`, **not** `main` (main lags). Protected with the same seven required checks plus `E2E (Linux, xvfb)` in strict mode, but **without** `enforce_admins`, so an admin's direct push (the step above) still lands. PRs land through a merge queue ([docs/ci.md § Merge queue](docs/ci.md#merge-queue-develop)); delete a PR's branch only after it shows `MERGED` – earlier closes the PR.
- `graph` — the integration branch for spec 004, the [#21](https://github.com/qodeca/erfana/issues/21) contract chain (#22–#32) and related work. Never start graph-engine work from `develop`: branch off `graph` (`git checkout -b feature/<name> graph`), or the frozen R1 contracts get re-implemented ([ROADMAP.md](ROADMAP.md) § Graph engine chain lists them). It merges back into `graph`; `graph` merges into `develop` only when the engine is shippable. Merge `develop` **into** `graph` periodically, never the reverse until the chain lands.
- The owner's agents commit as `Qodeca <noreply@qodeca.com>` (`git -c user.name=Qodeca -c user.email=noreply@qodeca.com commit …`), never with a private email address: the repository is public. Outside contributors keep their own Git identity, which signs the [CLA](CLA.md).
- Feature branches: `feature/<name>`, off the integration branch that owns the work, one open branch per folder. Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`).

## Documentation
Index: [docs/README.md](docs/README.md). Documents go under `docs/` by subject: designs in `docs/designs/<functionality>/` (or, in the owner's trial, one dated file – `docs/designs/README.md` § Trial: one dated file for spec and design), decision records in `docs/adrs/`, the design system in `docs/design-system/`.

- **Before filing, editing or closing a GitHub issue**: read the [GitHub issues protocol](docs/claude-code/github-issues-protocol.md). `gh issue create` applies neither the issue forms' title prefix nor their required fields; supply both by hand. Security vulnerabilities go to private advisory reporting, never a public issue.
- **Windows enablement**: roadmap and status in [`docs/windows/implementation-plan.md`](docs/windows/implementation-plan.md); index in [docs/windows/README.md](docs/windows/README.md).

## Feature specifications
`specs/registry.json` is the authoritative list – check it before implementing a new feature. Each `path` is relative to `specs/`; a spec is active unless its status is `archived` (`specs/archived/`).

**Before implementing a feature**, read its overview (`requirements/01-overview.md`), requirements (`requirements/02-requirements.md`) and acceptance criteria (`requirements/03-acceptance.md` for T3; `requirements/04-acceptance.md` for T4, where `03` is use-cases).

## Code Style & Conventions
- Component styling: plain co-located global CSS files imported by the component (`import './Dialog.css'`); `*.module.css` is the rare exception
- PII in logs: redact user-supplied values (e.g. filenames) before `logger.error` via `redactUserInput(message, code)` (`src/main/utils/redactUserInput.ts`); the toast keeps the full value, logs get `[redacted-filename]`
- Renderer-only rules (panel ids, platform detection, paths, autosave, panel-scoped globals, error containment): [src/renderer/CLAUDE.md](src/renderer/CLAUDE.md), which loads when you work under `src/renderer/`

## Design system (MANDATORY)

**Before implementing ANY UI changes**: open [`docs/design-system/index.html`](docs/design-system/index.html) in a browser and read the card for what you are changing. Each card decides one rule and renders it live with the app's real tokens and font. `status="decided"` is binding; `status="proposed"` is a direction of travel, not settled law. Who may change a card, and when to use them: docs/claude-code/sdlc-details.md § Design system in this project. Full contract: [docs/design-system/README.md](docs/design-system/README.md).

**Key rules**: use `var(--color-*)`, `var(--space-*)`, `var(--text-*)` tokens. No hardcoded values. `border-radius: 0` always.

- **Enforced everywhere** by `npm run lint:css`: no hex colours, no bare `z-index`, `border-radius` from the token only, the `erf-` class namespace on design-system component CSS.
- **Convention only in `src/`**: spacing and typography tokens. `padding: 11px` and `font-size: 13px` pass lint there, so review for them by hand.
- **Also enforced in `docs/design-system/**` and `docs/designs/**`**: no px/rem spacing, px font sizes, literal durations, colour functions, or non-token font weight, line height and family; no retired tokens (`--shadow-focus`, `--color-warning-bright`, `--color-warning-icon`, `--color-error-bright`, `--color-error-text-light`).
- **Documentation text** on those pages is never smaller than `--text-base` (13px); only mockups that draw the app at real scale use smaller sizes (`npm run design -- --check` enforces it).
- **Static by rule – no JavaScript** in those two folders: HTML, CSS and images only; no `<script>`, `on*` attribute, `javascript:` URL or `.js` file, and every page starts its `<head>` with the `Content-Security-Policy` meta (`script-src 'none'`). Interaction is CSS (`:hover`, `:focus-visible`, `:checked` + label, `<details>`, `popover`) or static frames, one per state. Guard: `scripts/lib/design-static.mjs`.
- **Numbers in a card are baked, never typed**: write a bake target – `data-claim` (a `docs/design-system/claims.json` value), `data-token`, `data-contrast="--fg on --bg"` with `data-min`, `data-icon` (a lucide icon) – and `npm run design` splices the value in; `--check` fails on a stale one. For a new number, add a ledger entry.
- **Folders**: cards in `system/foundations/`, `system/components/`, `system/patterns/` (the group comes from the folder); feature screens outside, in `docs/designs/<functionality>/`.
- **Deviating** is allowed if the code says so at the site: `/* deviates: docs/design-system/<card>.html – why */`, plus a row in that card's `#exceptions` section naming the file. `--check` fails on a marker whose card is missing or does not list it; `docs/design-system/deviations.html` (generated) lists them all.
- **Text selection and the dark-only stance** are decided by the [Theme card](docs/design-system/system/foundations/theme.html). Do not put a new visual rule in [docs/ui-style-guide.md](docs/ui-style-guide.md): it keeps only the `erf-` namespace and token-discipline notes, plus stubs that link to cards.

## Testing
- E2E: Playwright with Electron, Page Object Model; POM classes, fixtures and wait helpers are in [docs/testing/e2e-testing.md](docs/testing/e2e-testing.md). New tests use condition-based waits only (`waitForPrompt()`, `waitForOutput()`, `waitForIpcComplete`, Playwright auto-waiting) – never `waitForTimeout`; do not add to the few legacy uses.
- Manual tests on a real screen: [docs/testing/manual/README.md](docs/testing/manual/README.md), its rules first. `npm run manual` makes the test data, starts the test servers and prints the cases of a part. A new feature gets its case there in the same pull request.
- Windows-host flakes: [`docs/windows/known-flakes.md`](docs/windows/known-flakes.md).
- Test-file split policy ([`docs/windows/contributing.md`](docs/windows/contributing.md) § Test-file split policy): split when mocks hoist to module scope (reference: `FileService.copyItem.limit.test.ts`, `WhisperModelManager.downgrade.test.ts`); keep in-file for per-describe `vi.useFakeTimers` (reference: `SettingsOverlay.test.tsx`).

## Continuous Integration
Pipeline map: [docs/ci.md](docs/ci.md). The commands to run before pushing: SDLC.md § The checks. What the workflow files do not tell you:
- **Required checks** (set GitHub-side, matched by **check name**, not job id): `Lint`, `Typecheck`, `Unit tests`, `Build`, `Coverage`, `License compliance` (all from `checks.yml`) plus `Secret scan`, on both `main` and `develop`; `develop` also requires `E2E (Linux, xvfb)` (owner decision 58). `Windows checks` is advisory.
- `lint:css`, the design-sync check and `check:claims` are **steps inside the required `Lint` job**. Add a new check as a step there: a new job would enforce nothing. The design-sync check also runs in `Windows checks`, to catch a CRLF regression (#104).
- **E2E on CI is Linux only** (the macOS workflow is disabled), so run the suite locally before merging Electron-specific changes. `npm run test:e2e` is headless by default (Docker on Linux, the Tart VM on Apple Silicon macOS, the Hyper-V VM on Windows after its one-time setup; on the screen on Intel Macs); `-- --show` runs it on the screen; on macOS the timing gate runs on the Mac itself ([headless](docs/testing/e2e-testing.md#headless-by-default---show-to-watch), [macOS VM](docs/testing/e2e-testing.md#macos-in-a-virtual-machine-tart), [Windows VM](docs/testing/e2e-windows-vm.md), [macOS workflow status](docs/ci.md#e2e-tests-e2eyml-disabled)).
- `E2E (Linux, xvfb)` runs the `electron` project on PRs, in the merge queue and on pushes to `develop`, with no retries; it passes without running on docs-only changes ([docs/ci.md § Linux e2e](docs/ci.md#linux-e2e-e2e-linuxyml)). Locally: `npm run test:e2e:linux`. The `timing` and `perf` projects run nightly (`e2e-nightly.yml`, `--no-deps`).
- The **`visual` project** (screenshot tests) never runs on CI: after a change to a screen it captures, run `npm run test:e2e:macos-vm -- --project=visual` on an Apple Silicon Mac, `npm run test:e2e:visual` on Windows ([which screens](docs/testing/README.md#visual-regression-spec-019-archived), [new baselines](docs/testing/e2e-testing.md#replacing-macos-baselines-from-the-vm)).
- **`Secret scan`** runs gitleaks over **every ref in the repo, not just the current branch**: a finding on another branch fails this one, so `.gitleaksignore` must carry the fingerprint on every branch, even where the file is absent ([docs/ci.md](docs/ci.md#secret-scan-secret-scanyml)).
- **Workflow `name:` fields** use Title Case – the one exception to the sentence-case rule; filenames stay lowercase kebab-case.

## IPC Contracts
Channel index: [docs/ipc-patterns.md](docs/ipc-patterns.md) § Current IPC Channels. Payload shapes: `src/shared/ipc/*-schema.ts`; names: `*-channels.ts` (older domains: inline in `src/main/ipc/*-handlers.ts`). Invariants the schemas do not show:

- **Terminal creation** – `TerminalService.createTerminal` returns `{ terminalId, shellKind }` or `{ error }`, never `null`; the handler passes `error` to the renderer verbatim. The request is strict `{ cwd?, cols, rows }`: the renderer cannot name the shell or its environment, and `cwd` goes through the confinement wrapper. A terminal belongs to the window that created it, and its events go only there.
- **Prompt send** (`terminal:sendPrompt`) – the one write path for a prompt into a terminal, from every tab: sender-gated and owner-checked. Main reads the foreground before the paste and again before Enter, and refuses only a bare shell or no terminal (`src/main/services/terminal/promptGuard.ts`). The renderer never writes a prompt's Enter. A wrapper or unknown program is sent to – an owner-accepted risk ([docs/security.md](docs/security.md)).
- **Menu layer** (`menu-layer:*`) – main draws menus, dropdowns, toasts and the find bar over a live page in three transparent layer views per window (`src/main/services/menuLayer/`); the find-bar view is interim. Since the switch to Erfana's own engine the tab a user opens is a `<webview>` inside the window, so its menus are plain DOM; the layer serves the pages that are still native views (a tab a page opened, a popup window, the HTML preview). It is off on Windows and with `ERFANA_MENU_LAYER=0`, where the still picture is the fallback ([ADR 0011](docs/adrs/0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md)). Requests are accepted only from a `main`-kind window; a model is data only (labels, flags, registry icon names), and actions stay in the window. Layer channels are frame-scoped on the layer's own `webContents.ipc`, never global `ipcMain`. Page-kind views join a window's `contentView` only through `WindowViewStack` (ESLint-enforced), so the layers stay on top.
- **Clipboard** – Electron's main-process `clipboard`, never `navigator.clipboard`, so the sandbox stays on. `src/main/ipc/clipboard-handlers.ts` validates the sender frame (`event.senderFrame`: top-level, from the dev-server origin or the exact bundled `file://` entry URL only – `senderValidation.ts`). The renderer's `textClipboard` singleton (`src/renderer/src/services/textClipboard.ts`) is the **single** transport-error chokepoint (retry-once + debounced toast) – never call the bridge directly.
- **Files outside the project** (`file:useFromTerminal`) – main asks once per window process, then lets in exactly the opened file (path as opened + real path) for that project session. A channel must opt in with `outside: 'opened'`; every rule is in `src/main/services/outsideFiles.ts` ([ADR 0015](docs/adrs/0015-files-outside-the-project-opened-from-the-terminal.md)).
- **Claude Code status** – register carries `terminalId` only; the PTY pid is resolved main-side and **never** trusted from the renderer.
- **Image export** (`image-export:run`) – the renderer sends `{ filePath, target }` and never gets image bytes back: main re-reads the file, rasterizes it in a hidden hardened window, and writes the file or clipboard itself. **Sender-gated** (`isTrustedSender`) before the payload is parsed, unlike the older `pdf:` / `docx:` handlers, which rely only on the process-wide gate in `registry.ts` ([docs/technical-debt.md](docs/technical-debt.md)). The three `image-export:harness-*` channels are frame-scoped to that window, never on global `ipcMain`, so the channel index omits them (#73).
- **Message boxes of a page** (`alert`, `confirm`) – Erfana replaces Electron's internal `-run-dialog` listener (`src/main/services/browser/dialogs/pageDialogQueue.ts`): a row above the page in a browser tab (`browser-tab:answerStrip`), a box on its own window for a popup. Never open an app-modal box for a page. The HTML preview shows none: its CSP `sandbox` has no `allow-modals`, and must not get it. `engineDialogContract.test.ts` watches the event at an engine update ([ADR 0011](docs/adrs/0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md), decision 7).
- **System actions** (`system:*`) – payload-free and sender-gated. `system:relaunchApp` must quit gracefully; the paired `screenshot:getScreenPermission` read is advisory and never gates a capture ([docs/api-services.md § System actions](docs/api-services.md#system-actions-apisystem)).

## Process
How work moves: SDLC.md (imported above). What every agent runs: [AGENTS.md](AGENTS.md). Review rules: [CODE_REVIEW.md](CODE_REVIEW.md).
