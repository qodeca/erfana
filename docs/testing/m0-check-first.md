# M0 check-first results

> **Note, 31 December 2026:** the tools that this page describes were removed on 31 December 2026 (see [the plan](../claude-code/faster-sdlc-plan.md)).

Results of the check-first steps that the operating model plans for milestone M0 ([ai-agent-operating-model.md](ai-agent-operating-model.md) § Check-first steps, decision 35). Each row was either measured from GitHub data or answered by an owner decision. Measured 15 Dec 2026, read-only GitHub API calls; nothing on GitHub was changed.

| # | Concern | Result | Risk real? | What follows |
|---|---|---|---|---|
| F13 | Owner approval time is underestimated | 18 of the 33 PRs merged 12–15 Dec touched a protected path – about 5 safety-system PRs a day during the build phase | **Changed by decisions.** Decisions 47, 52 and 62 moved the merge from the owner to Claude, so owner approval time is no longer on the path. The owner reads cards only by choice | No digest needed now. The open point is the opposite risk: safety-system changes now land with no human reading them (see "Decisions" below) |
| G59 | 10 green Linux e2e runs in a row is out of reach | See [G59 below](#g59--per-test-failure-rates) | **Yes, at the measured rates.** About 4 in 10 `develop` and merge-queue runs were red; 10 green in a row then has well under a 1 % chance | Use the M0 exit test's fallback – zero unexplained failures over 10 runs, every failure fixed or in the flake ledger. Re-measure once #553's fixes have run on `develop` for a day |
| G72 | The PR rule may block or wrongly allow 0-approval merges | Not run | – | Needs a scratch repository and a test ruleset: a GitHub write, outside this check's read-only scope |
| G79 | "Repository admin" bypass covers every org owner | See [G79 below](#g79--who-holds-admin) | **Yes.** Three people are org owners and repository admins | Keep every bypass list empty on `develop`, `graph`, `main` and `v*` tags |
| G100 | The plan narrows decision 11 | Answered by decision 51 | No | Only breaks that reach `develop`, a release or the owner get a `regression` issue |
| G102 | Owner-time figures do not add up | See [G102 below](#g102--owner-time-later) | Yes – two different figures existed | One derived figure: **about 15–50 minutes a week, mostly release UAT** |

## G59 – per-test failure rates

Source: every completed `E2E (Linux, xvfb)` run from 12 Dec 2026 20:39 UTC (retries 0 in CI since #513) to 15 Dec 2026 16:02 UTC – 124 runs. Failing tests were read from each failed job's Playwright summary (`N) [electron] › file:line`).

| Runs | Count | Red | Red share |
|---|---|---|---|
| Push to `develop` | 27 | 9 | 33 % |
| Merge queue | 18 | 10 | 56 % |
| Manual (`workflow_dispatch`, flake hunts) | 22 | 6 | 27 % |
| Pull requests | 57 | 29 | 51 % (includes PRs whose own code was broken) |

- **No single test dominates.** 33 different tests failed in the 67 runs that were not PR runs. The worst, `browser-pick-frames.e2e.ts:109`, failed 3 times in 45 `develop` and queue runs (about 7 %); every other test failed once or twice.
- **The red comes from many rare failures,** so fixing the top few tests does not make a run green. With 4 in 10 runs red, the chance of 10 green in a row is about 0.4 %.
- **Recent trend:** the last 4 `develop` runs and the last 8 flake-hunt runs (15 Dec) were green, after the fixes merged in #542, #548 and #553.
- **Explained or not:** 25 of the 33 failing tests already have a flake-ledger row. The other 8 came from two `develop` runs (13 Dec 02:51 and 23:04) that each failed 4–6 tests at once – the pattern of a broken or stalled build rather than random single-test failures [inferred]; the 23:04 run is the merge that #536 repaired.

## G79 – who holds admin

| Read | Result |
|---|---|
| `GET orgs/qodeca/members?role=admin` | 3 org owners: `marcinobel`, `tchudobieckiqodeca`, `wlodarskamalgorzata` (21 members in total) |
| `GET repos/qodeca/erfana/collaborators` (admin only) | The same 3 accounts, role `admin`; no teams |
| `GET orgs/qodeca` → `plan` | GitHub **Team** |
| Org rulesets | Not readable with the current `gh` login (needs the `admin:org` scope) |

A ruleset bypass for "Repository admin" or "Organization admin" therefore covers three people, not only the owner. The limited-key half of G79 is moot: decision 44 dropped the limited key.

## G102 – owner time "later"

Derived from the § 13 "Your time" table, with stated rates:

| Item | Rate used | Minutes a week |
|---|---|---|
| Release UAT, 20–40 min | 0.5–0.9 releases a week (11 feature and 20 total `v*` releases between 5 Jun and 7 Nov 2026, 22 weeks) | 10–36 |
| Monthly report, 15–20 min | 1 a month | 3.5–4.5 |
| Mask or fallback renewal, 5 min | 1 a month | about 1 |
| Runner down, 10–30 min | 1 a month [inferred – no self-hosted runner has run yet] | 2.5–7 |
| Safety-system cards | Optional (decision 52) | 0 |
| **Total** | | **about 15–50** |

It replaces v3's "later about 30–60 minutes" (kept as history in the plan's appendix B1). Release UAT is most of it, so the number moves with the release rate.

## Decisions

- **Safety-system changes without a human reader** (from F13): with Claude merging tier-3 PRs (decisions 52 and 62), about 5 a day land with only CI and the plain-words card behind them. That is the owner's chosen trade-off; it is listed here because F13's original fallback (a digest of waiting PRs) no longer applies.
