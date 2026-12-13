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
| `e2e/file-freshness-content.e2e.ts:251` (L4) | Linux CI | Nov 2026 | Failed on PR #484 branch run 44689529335; the break was later reported as #493 | Real bug (#493), earlier hidden as "flaky" by retries | Open – tracked in #493 |
| `src/main/services/preview/comments/commentParse.perf.test.ts` (F-002, 25 MB page ≤ 30 ms) | Windows | Nov 2026 | Red in the advisory `Windows checks` job on `develop` cc140cea (run 44862038619: 66.5 ms > 30 ms); red again in a local `test:cov` on the owner's Windows machine, 12 Dec 2026 | Time budget set on a faster machine; Windows runner and coverage add cost | Open. Cause found: Node's shared 4-thread GC helper pool, filled by the 25 MB parse worker (11 of 18 slow loads at 4 threads, 0 of 27 at 16 – diagnostic only). Inferred, not proven: Electron runs V8 on Chromium's scheduler, so the app may not see it. No harness change until measured inside Electron |
| `src/main/services/preview/comments/commentAnchoring.perf.test.ts` (4 MB, 450 orphaned blocks) | Windows | 12 Dec 2026 | Red in a local `test:cov` on the owner's Windows machine; already listed in [known-flakes.md](../windows/known-flakes.md) | Time budget under coverage on Windows | Fixed in code on this branch (commit 3ffb01ea): lookup tables built on first need; 5/5 pass at 522–537 ms, no budget change |
| `scripts/design-claims.test.mjs` ("has every data-token and data-contrast fresh…") | Windows | 12 Dec 2026 | Fails on the 5 s default test timeout (5131 ms) on a clean `develop` copy on the owner's Windows machine, 4 of 4 runs; passes when given more time | One test does a whole-tree scan that takes just over 5 s on Windows | Fixed in code on this branch (commit fa5f9304): one read cache per `evaluate` call, 4.1 s → 1.8 s, no timeout change |

## Closed rows

None yet.
