<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Agents working in Erfana

This file is for every coding agent (Claude Code, Codex, pi) that works in this repository.
Read [CLAUDE.md](CLAUDE.md) and [SDLC.md](SDLC.md) in full at session start, before any other work
(Claude Code loads both by itself). CLAUDE.md holds the project, design-system and IPC rules; SDLC.md
holds the delivery process; the renderer rules (panel ids, path handling, autosave) are in
[src/renderer/CLAUDE.md](src/renderer/CLAUDE.md). All three win over anything below.

## Branches, clones and temporary files

Git worktrees are banned. Each project folder has one open branch and one pull request, and every task
goes there. Push once, when the work is ready. Temporary files go in `.local/`. The full rules are in
SDLC.md § One folder, one branch, one pull request, and they override any skill or tool default.

## The checks

Run these from the repository root before you hand work back:

```bash
npm run check
```

It runs lint, CSS lint, the design sync check, doc claims, SPDX headers, links, all typechecks and the build side by
side with every unit test (main, preload and renderer projects), then the timing-budget suites (main-perf) with
nothing beside them, and checks every coverage floor (`scripts/check-all.mjs`). On Windows the main suite, then the
other two suites, start only when the rest has ended, because they ran out of time beside it (#700). There is no separate `npm run test:ci` step (#170). CI still runs
`test:ci` as the required `Unit tests` check.

The GitHub checks that gate a pull request are `Lint`, `Typecheck`, `Unit tests`, `Build`,
`Coverage`, `License compliance` (`.github/workflows/checks.yml`) and `Secret scan`
(`.github/workflows/secret-scan.yml`). CI also runs `reuse lint` and gitleaks over every ref, which the
local checks do not. CI runs e2e as the `E2E (Linux, xvfb)` job, required on `develop` (owner decision 58), Linux only: for Electron-specific
changes run `npm run test:e2e` locally – headless by default (Docker on Linux, the Tart VM on Apple Silicon macOS, the Hyper-V VM on Windows;
on the screen on Intel Macs); add `-- --show` to run on the screen; on macOS also run the timing gate on the
Mac itself ([e2e-testing.md](docs/testing/e2e-testing.md#headless-by-default---show-to-watch); Windows VM setup and troubleshooting:
[e2e-windows-vm.md](docs/testing/e2e-windows-vm.md)).

`npm run lint:check` reports lint errors without edits. `npm run lint` runs ESLint with `--fix`:
commit what it changes. Install with `npm ci`, never
`npm install` (it rewrites `package-lock.json` in a way CI rejects).

## Checking while you work

The full list above is for the end. While you work, check only what your change can break. A
scan of eight sessions (November 2026) found the same checks run hundreds of times between edits.

- **Type-check the part you changed** – `npm run typecheck:node` (main, preload, shared),
  `typecheck:web` (renderer) or `typecheck:test:node` / `:web` / `:e2e` (tests). Run the full
  `npm run typecheck` once at the end. It ran 244 times in those sessions, 410 minutes.
- **Run `npm run design -- --check` only when `docs/design-system/`, `docs/designs/` or
  `design-tokens.css` changed**, and `npm run check:claims` once after a group of edits (run
  `-- --update` straight after moving anchored lines). They ran 310 and 153 times, 329 minutes.
- **Build once, then run the e2e specs together.** `npm run build:e2e` once per change set, then
  one `npx playwright test` call with every spec you need – this runs on the screen, like `--show` (on Windows run it from Git Bash, or the
  browser and terminal specs fail: [Prerequisites](docs/testing/e2e-testing.md#prerequisites));
  the headless way is `npm run test:e2e -- <specs>`, which builds inside Docker or the VM each time. Do not rebuild when only test files
  changed. Builds ran 102 times and e2e runs 164 times, 386 minutes.
- **Ask independent questions together** – up to four in one question box, not one round each.
  There were 140 rounds of questions, 103 of them in one session.

## Where things live

- Code: `src/main/` (main process), `src/preload/`, `src/renderer/` (React UI), `src/shared/` (IPC schemas).
- Tests: `*.test.ts(x)` beside the code (Vitest); e2e in `e2e/` (Playwright with Electron).
- Documents: `docs/`, by subject; the index is `docs/README.md`. Specs: `specs/` (`specs/registry.json`).
- The design system: `docs/design-system/` (open `index.html`; the contract is its `README.md`). Feature designs: `docs/designs/<functionality>/` (or, in the owner's trial, one dated file – `docs/designs/README.md` § Trial: one dated file for spec and design). Both are HTML, CSS and images only; how agents use them is in docs/claude-code/sdlc-details.md § Design system in this project.
- The process: `SDLC.md` says how work moves; `CODE_REVIEW.md` says what a review checks.

## Changing a mechanism that already works

Before you replace or remove a mechanism, name what the old one was load-bearing **for**, not what it
was for, and grep for everything that reaches a terminal state *because* of it. A replacement that
ships switched off is not a replacement - diff the **default path**, not the feature. Enumerate the
transitions out of every state you add or keep; asking "who fires this?" finds the missing ones in
one pass. The failure this prevents is the one nobody catches: the new mechanism is correct, the
tests are green, the spec is thorough, and the default path quietly lost a guarantee nobody had
written down.

## Stopping processes

Never stop a process by command-line pattern (`pkill -f`): it matches every peer agent on this
machine. Stop only a PID you started.
