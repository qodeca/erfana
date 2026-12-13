# Flake ledger

The list of end-to-end tests that fail at random – sometimes pass, sometimes fail on the same code. It belongs to the operating model's M0 step ([ai-agent-operating-model.md](ai-agent-operating-model.md)).

## Rules

- **No retries.** Playwright runs with `retries: 0` everywhere, CI included (decision 10 in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md)). A test that passes only on a second try counts as a failure.
- **Every random failure gets a row here** with the run that showed it, before anyone works around it.
- **A row is closed only by a fix,** with the commit and the clean runs that prove it. A test is never deleted, skipped or given a longer timeout to close a row.
- **A core test that fails at random stops merges on its platform** until it is fixed (decision 10). Only a PR that fixes that test or its cause may merge while the stop lasts (decision 34).
- **Timing tests run nightly** (`e2e-nightly.yml`, decision 26), not on every PR. A red night is triaged here or filed as a `regression` issue.

## Open rows

| Test | Platform | First seen | Evidence | Suspected cause | Status |
|---|---|---|---|---|---|
| `e2e/markdown-comments.timing.e2e.ts:126` (024-AC-024) | Linux CI | Oct 2026 | Failed in most of the last 100 `E2E (Linux, xvfb)` runs; see [ai-regression-root-cause.md](ai-regression-root-cause.md) § A | Measures reaction time; fails on runner load | Moved to the nightly run (decision 26); needs a fix |
| `e2e/file-freshness-burst.timing.e2e.ts` | Linux CI | Oct 2026 | Named in decision 26 as a timing test that fails on noise | Burst of file changes vs. a time budget | Moved to the nightly run (decision 26); needs a fix |
| `src/main/services/preview/comments/commentParse.perf.test.ts` (F-002, 25 MB page ≤ 30 ms) | Windows, Linux CI | Nov 2026 | Red in the advisory `Windows checks` job (run 44862038619: 66.5 ms); local `test:cov` 12 Dec 2026; required `Coverage` job 2 of 56 runs, 12–13 Dec 2026 (49056086691: 75.7 ms; 49100132458: 322.4 ms); locally 2 of 6 without coverage | **Real product cost.** The parse worker's GC fills V8's shared GC helper pool; the main thread's full GC then cannot get a helper for concurrent sweeping and stays busy 100–600 ms (`--no-concurrent-sweeping` → 39.9 ms; 16 helper threads → 33.5 ms; reproduced with the real worker bundle outside vitest). Electron gives its main process 3 helper threads (`shell/browser/javascript_environment.cc`), so the app is likely affected too – the earlier note that it may not be is withdrawn | Fixed on `feature/m0-comment-parse-gc` (owner decision 13 Dec 2026, "try the light fix first"; the `utilityProcess` move was tried and dropped – Electron copies the 25 MB page between processes, about 80 ms of main-thread time per load): the worker's young generation is set to 64 MB (`WORKER_YOUNG_GENERATION_MB`) instead of the 192 MB V8 derives from its 2,048 MB ceiling, so its scavenges no longer hold the shared GC helpers. F-002 suite, quiet machine: before, 2 of 6 runs red (fastest 257.5 and 276.6 ms) and every green run had a load past 300 ms; after, 5 of 5 green, fastest 10.1–10.4 ms, slowest 32.6–38.6 ms, worker latency unchanged (11.8 s). Same budget, runs and helper pool |
| `src/main/services/comments/commentFileJobs.perf.test.ts` (R3-12, 1 MB and 4 MB write ≤ 30 ms) | Linux CI | 13 Dec 2026 | Required `Coverage` job 1 of 57 runs (49100132458: 45.2 ms, the slowest runner of the set) | The test built its draft on the test thread (`draftFor`, about 126 MB of tree) just before the timer; a full GC of that tree fell inside the measured write – a cost the app, whose draft comes from the worker, never pays | Fixed on `feature/m0-fix-perf-flakes` (owner decision 54): the write uses the worker-made draft, as the 25 MB case already did; fastest run 25.5 → 8.5 ms, same budget |
| `e2e/browser-send.e2e.ts:383` (025-AC-070, send with the terminal collapsed) | Linux CI | 13 Dec 2026 | Develop run 49098525723: routing stuck on `toolbar`, nothing focused | Unknown. The post-send page-focus request is lost at one of three silent points (focus guard, `focusPage` on a detached view, a Linux focus quirk) | Open – next step: log the three drop points |
| `e2e/browser-origin-spoofing.e2e.ts:231` (F4, app shell wait) | Linux CI | 13 Dec 2026 | Run 49085376869: activity bar not visible in 10 s; app healthy, two separate apps slowed together | The CI runner paused (inferred from timing, 1 of 24 runs) | Open – PR #525 makes the error name a runner stall vs a slow app; no budget change |
| `src/main/services/preview/comments/commentAnchoring.perf.test.ts` (4 MB, 450 orphaned blocks) | Windows | 12 Dec 2026 | Red in a local `test:cov` on the owner's Windows machine; already listed in [known-flakes.md](../windows/known-flakes.md) | Time budget under coverage on Windows | Fixed in code on this branch (commit 3ffb01ea): lookup tables built on first need; 5/5 pass at 522–537 ms, no budget change |
| `scripts/design-claims.test.mjs` ("has every data-token and data-contrast fresh…") | Windows | 12 Dec 2026 | Fails on the 5 s default test timeout (5131 ms) on a clean `develop` copy on the owner's Windows machine, 4 of 4 runs; passes when given more time | One test does a whole-tree scan that takes just over 5 s on Windows | Fixed in code on this branch (commit fa5f9304): one read cache per `evaluate` call, 4.1 s → 1.8 s, no timeout change |
| `scripts/design-static.test.mjs:59` ("has no broken relative link") | Linux CI | 14 Dec 2026 | Required `Coverage` job on PR #534 (run 49177737158): 5153 ms against the 5 s default timeout; about 1.5 s alone | A whole-tree link scan parsed 6.2 MB of HTML with line numbers, and parsed anchor targets a second time | Fixed on `feature/m0-design-static-speed`: each page parsed once, without line numbers unless it has a problem; 1.52 → 1.02 s, same result, no timeout change |

## Closed rows

| Test | Platform | First seen | Cause | Fix |
|---|---|---|---|---|
| `e2e/file-freshness-content.e2e.ts:251` (L4) and `:167` (C2) | Linux CI | Nov 2026 | `MonacoPage.waitForReady` returned before `onMount` registered the editor; a thrown read is not retried by `expect.poll` (#493) | PR #522 (the first attempt, #518, broke 2 tests and was reverted in #520) |
| `e2e/html-preview-comments.e2e.ts:1078` (E-021) | Linux CI | 12 Dec 2026 | The "Project Opened" toast slid over the Settings button; a hovered toast never leaves | PR #521 |
| `e2e/markdown-preview-comments.e2e.ts:596` (C-13) | Linux CI | 12 Dec 2026 | Clicked the paragraph in the old render after a save | PR #521 |
| `e2e/html-preview-bounds.e2e.ts:57` | Linux CI | 13 Dec 2026 | Toast dismiss click on a toast that closed itself at its 3 s dwell | PR #523 |
| `e2e/browser-pick-pointer.e2e.ts:70` | Linux CI | 12 Dec 2026 | Kernel tty echo and `cat`'s copy interleaved (WSL repro 1–77 in 1000) | PR #524 (owner decision 53: `stty -echo`, one copy) |
| `e2e/browser-tab-chrome.e2e.ts:270` (025-AC-008) | Linux CI | 12 Dec 2026 | Zoom chip read waited on a chip the fold had hidden | PRs #519 and #524 |
| `e2e/browser-keys.e2e.ts:204` (025-AC-062) | Linux CI | 13 Dec 2026 | Pick mode outlined the element under the last pointer before Enter | PR #524 |
| `e2e/browser-send-keys.e2e.ts:408` (025-AC-063) | Linux CI | 13 Dec 2026 | App bug: a pick capture cancelled mid-flight was still held and opened an untracked menu | PR #527 |
| `e2e/html-preview-eviction.e2e.ts:54` | Linux CI | 13 Dec 2026 | Next file opened before the first preview's `ready`, so no still frame was taken | PR #526 |
