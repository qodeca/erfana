# Overview

## Purpose

erfana-engine is our own build of Electron. It lets a web page sit inside Erfana's own window, so Erfana's menus, find bar and Select outline can appear over the page. This spec says what the engine still needs before Erfana ships on it, where to start on each part, and how an agent proves at the end that each part is done.

Source: [`docs/plans/2026-12-22-erfana-engine-remaining-work.md`](https://github.com/qodeca/erfana-engine/blob/main/docs/plans/2026-12-22-erfana-engine-remaining-work.md) in `qodeca/erfana-engine` (the plan). Where the two differ, this spec counts.

**This spec does not start the work.** Engine work starts only when the owner says so.

## How to use this spec

| You want to | Read |
|---|---|
| Do the work | [02-requirements.md](02-requirements.md): each group has "Start here" (facts and first step) and "Stop and ask" |
| Check the finished work | [03-acceptance.md](03-acceptance.md): one check per row, with the machine, the command, the pass rule, and what does not count as proof |

Files, branches and issues named here are in `qodeca/erfana-engine`, unless the text says otherwise. Words marked *inferred* come from reading code. Nobody has proven them by a run.

## Scope

### In scope

- The Select outline follows its element when the page scrolls (plan item 1).
- A page goes full screen only after a click or a key press (plan item 2, engine issue #1).
- The cause of the "race20" failure, and its fix (plan item 3).
- Tests of our own fixes, on the main branch and passing (plan item 4).
- Crash files of the final build, kept and proven once per system (plan item 5).
- One signed 46.0.0-beta.8 build for macOS (Apple chips), Windows x64 and Linux x64 (plan item 6).

### Out of scope

- Changes in Erfana itself. They are in qodeca/erfana#670.
- Engine issue #2. The frame size is fixed, but an embedded page still reports the real display's pixel ratio, not the emulated one. The owner accepted this on 2026-12-25, and the issue is closed.
- Collecting or sending crash reports, a crash server, a public download of crash files, and files for older builds.
- New engine tests for the 2 older full screen fixes.
- Electron versions after 46.0.0-beta.8, reports to Electron or Chromium, and screen-reader support.

## Success criteria

| Criterion | Metric | Target |
|---|---|---|
| Engine part done | Checks with status `passed`, without the 3 that run in Erfana | 23 of 23 |
| Released | Checks with status `passed` | 26 of 26 |

A check is `passed` when all its rows in the results table are `passed`. The dropped check AC-011 does not count (owner decision, 2026-12-25).

### Two end states

1. **Engine part done.** All engine checks pass, and the build is out as a test build for all 3 systems.
2. **Released.** The 3 checks that run in Erfana pass too, and the build is the normal release.

**Dependency:** AC-002, AC-020 and AC-021 need Erfana on 46.0.0-beta.8. Erfana's `develop` is on 46.0.0-beta.7 (qodeca/erfana#675, commit `7ff9aac1`); qodeca/erfana-engine#67 moves it. They run in Erfana, on a commit that pins `<TAG>`, so the end state "engine part done" does not need them.

## Context

- **Version (owner decision, 2026-12-25):** Erfana ships on 46.0.0-beta.8. This replaces the decision of 2026-12-22, which named 46.0.0-beta.7. We do not wait for a later stable version.
- **On 2026-12-22** the newest builds were test builds of beta.6: `v46.0.0-beta.6-erfana.2` (macOS) and `v46.0.0-beta.6-erfana.1` (Windows, Linux). The commit behind the macOS build was not on the main branch. Since 2026-12-24 Erfana pins `v46.0.0-beta.7-erfana.1` for all 3 systems (`electron-engine.lock.json` in qodeca/erfana).
- **The test results for the outline, race20 and the engine tests come from one Linux machine.** Nobody has repeated them. Repeat a result before you build on it.
- **Code places in this spec** were read in Chromium 160.0.8195.45 (the beta.6 tree). 46.0.0-beta.8 has the same Chromium version. Line numbers can still move with our patches, so search for the function name.

### Order of work

1. Linux uploads its tests and helper repairs (FR-009). At the same time the full screen patch (FR-004 to FR-006, FR-021) and the crash file step (FR-012, FR-013, FR-015) can start.
2. Outline fix (FR-001 to FR-003), then the race20 cause (FR-007, FR-008).
3. All tests on the finished code (FR-011, NFR-001, NFR-002).
4. Freeze the code. Build on all 3 systems (FR-016). Check each finished build before publishing (FR-014, FR-020).
5. Publish the test build (FR-017 to FR-019). **Engine part done.**
6. When Erfana is ready, run Erfana's checks, ask the owner, and promote (FR-022). **Released.**
