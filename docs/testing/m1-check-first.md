# M1 check-first results

> **Note, 31 December 2026:** the tools that this page describes were removed on 31 December 2026 (see [the plan](../claude-code/faster-sdlc-plan.md)).

Results of five of the six check-first steps that the operating model plans for milestone M1 ([ai-agent-operating-model.md](ai-agent-operating-model.md) § Check-first steps, decision 35; [M1 build map](m1-build-map.md), item 7). Each was checked against the plan's design, the workflows on `develop` and read-only GitHub API calls. Nothing on GitHub was changed. Checked 15 Dec 2026.

F37 is not here: it needs a spike on the `qodeca` organisation's runner groups, which is an owner setting.

| # | Concern | Result | Risk real? | What follows |
|---|---|---|---|---|
| F5 | A new push starts a new checker, so an agent can "shop" for a friendlier one | `checker.yml` does not exist yet (it is K12, built in M4). The plan's trigger table starts the checker zone on `workflow_run` after each untrusted run, and that run starts on every push. A job re-run would also start a fresh session | **Yes, as designed** | Build K12 with the fallback from the start: checker tests and objections carry across pushes, stored per PR in `proof-ledger`; at most 3 sessions per PR, counted across re-runs; code comments stripped from the checker's summary. No owner input |
| F8 | The checker has no GitHub identity of its own | The checker reaches the merge only through `proof-verdict`, provided three conditions hold (see [F8 below](#f8--how-the-checker-reaches-the-merge)) | **No, if the three conditions hold** | No checker App. Write the three conditions into K1 and K12, and check the first one mechanically in `Gate Hygiene` when K12 lands |
| F30 | "Stale proof" is only a label an agent could remove | A label never blocks a merge today; what does is the merge queue, which re-runs every required check on the combined commit (see [F30 below](#f30--what-actually-blocks-stale-proof)) | **No, once G16 is built** | No `proof-fresh` check. `stale` stays a display label. M1 item 17 (G16) must post `proof-verdict` on the queue's commit |
| G61 | Proof screenshots on a git branch grow the repo without limit and burden the secret scan | The secret scan reads every ref, so a `proof-media` branch would be fetched and scanned on every push, PR and queue run (see [G61 below](#g61--where-proof-screenshots-live)) | **Yes** | **Owner choice** – recommended: no `proof-media` branch; screenshots as workflow artifacts with a time limit, fingerprints and links in `proof-ledger` |
| G66 | Stored Linux text results for `develop` may have no producer | For `develop`, two runs already produce raw results for the exact commit that lands. For `graph`, nothing does. The text observer does not exist yet (see [G66 below](#g66--who-produces-the-stored-linux-results)) | **Yes for `graph` and for keeping results; no for `develop`'s producer** | No new trusted job for `develop`. Run `E2E (Linux, xvfb)` on `graph` pushes; keep `develop` results beyond 7 days; add the text observer to the same bundle in M3 |

## F8 – how the checker reaches the merge

The plan's design (appendix A1, K12) gives the checker zone a model key and nothing else: no write tools, inputs read by digest, output as an artifact. Only the trusted verdict job turns that output into `proof-verdict`, posted as `erfana-gate`. A checker App would add an identity that posts nothing.

That holds only while:

1. **Checker jobs ask for no write rights.** A workflow can raise its own token above the read-only default by declaring `permissions:`. Measured: `default_workflow_permissions` is `read` and `can_approve_pull_request_reviews` is `false` on this repository. Both are now in [`contract/expected-settings.yml`](../../contract/expected-settings.yml), so the drift check sees a change.
2. **`proof-verdict` is required with the `erfana-gate` App as its only source.** Every required check today is pinned to GitHub Actions (app 15368), or accepts any source (five of `main`'s classic checks). Any workflow run with `checks: write` posts as app 15368, so a check from a checker job would count. This is the general fake-check hole (G2), closed by the gate App, not by a checker identity.
3. **The checker's tests land only through the `erfana-ci` follow-up PR (F29),** which needs its own passing `proof-verdict`.

## F30 – what actually blocks stale proof

- A required check belongs to one commit. When `develop` moves, a PR's head commit keeps its green checks, and a label can be removed. So a label alone would be weak, as F30 says.
- But a PR cannot reach `develop` on its PR-commit checks alone: the merge queue builds the PR on top of the latest `develop` and waits for every required check on that new commit (`ALLGREEN`, 60-minute timeout). Measured: `checks.yml`, `e2e-linux.yml` and `secret-scan.yml` all run on `merge_group`. All 13 `develop` pushes in the last 100 `E2E (Linux, xvfb)` runs had a queue run on the same commit. Commit `17cfa35c` (PR #556) carried `Lint`, `Secret scan` and `E2E (Linux, xvfb)` from app 15368, made on the queue branch `gh-readonly-queue/develop/pr-556-…`.
- So freshness is decided in the queue. It holds for proof only when `proof-verdict` is posted on the queue's commit (G16, M1 item 17), which the plan already requires.
- **Gap outside F30:** classic protection on `develop` has no `enforce_admins`, so the owner's login, which the agents use, can push to `develop` without the queue. That gap is wider than stale proof and is known (CLAUDE.md § Branching model). Today only the agent guard's local deny rules stand in its way (a deterrent), and the drift check reports `enforce_admins` changes, not pushes.

## G61 – where proof screenshots live

**What is measured:**

- `secret-scan.yml` checks out with `fetch-depth: 0` and runs `gitleaks --log-opts="--all"` and `trufflehog git` over the whole history of every ref. It runs on every push, PR and queue run. A `proof-media` branch would be downloaded and walked by all of them, forever, because git keeps every old version.
- The repository is 136 MB today. Artifact retention is set to 90 days, the most GitHub allows.
- Since 26 Feb 2026, `actions/upload-artifact` v7 can upload one file unzipped (`archive: false`). A browser then shows a PNG directly ([GitHub changelog](https://github.blog/changelog/2026-02-26-github-actions-now-supports-uploading-and-downloading-non-zipped-artifacts/)).

**What is inferred:** a proof stores old, new and difference images for up to 10 declared screens on 3 systems – about 90 PNGs at 100–300 KB, so 9–27 MB per proof. With 5–15 proofs a day, a branch would pass the repository's current size within one to three weeks.

**Not yet checked:** whether an unzipped artifact image shows inline in a PR comment. Artifact downloads need a GitHub login, which the owner always has. A one-run spike settles it before M3.

| Option | How | For | Against |
|---|---|---|---|
| **A. Artifacts with a time limit (recommended)** | Screenshots stay workflow artifacts (unzipped, one per image shown in the comment, plus one zip of the rest); `proof-ledger` keeps each image's SHA-256 and its run and artifact ID. No `proof-media` ref | Nothing grows in git; the secret scan is untouched; nothing to prune; M1 runbook step 4 shrinks to `proof-ledger` only | Images disappear after the time limit (fingerprints stay); inline display is not yet checked |
| B. `proof-media` branch | `erfana-ci` commits images to a branch | Permanent links | Grows without limit; scanned on every run, unless the scan excludes it (a loosening edit to a safety check); pruning needs a force-push on a protected ref |
| C. Separate repository (`qodeca/erfana-proof-media`) | `erfana-ci` commits there; pruned by recreating it | Permanent, login-free image links; `erfana` stays clean | A second repository with its own App install, ruleset and secret scan; still grows until pruned |
| D. Release assets | Images attached to a release | Simple links | Immutable releases are on, so assets can never be removed – unbounded |

**Recommendation: A**, keeping PR proofs 30 days and `develop` / queue proofs 90 days. **Your call:** whether 30 and 90 days are enough, or whether you want permanent proof images (then C).

## G66 – who produces the stored Linux results

The question is whether a run already records results for each `develop` commit that a later PR proof can compare against ("stored results from `develop` are used only for unchanged tests", plan § 6).

| Read | Result |
|---|---|
| `e2e-linux.yml` triggers | `pull_request` to `develop` and `main`, `push` to `develop`, `merge_group` |
| Last 100 `E2E (Linux, xvfb)` runs | 13 `push` runs on `develop`; each one's commit was also tested by a `merge_group` run. With merge method `MERGE`, the queue's tested commit is the commit that lands |
| Artifacts on `develop` commit `17cfa35c` | Both the push run and the queue run uploaded `proof-raw-e2e-linux` (about 155 KB), kept 7 days |
| `graph` | No trigger covers it: no push run, no PR run into `graph`, no merge queue |
| Text observer | Not built (K5, M3). The raw-results bundle holds the test report only |

- **`develop`: a producer exists twice over.** The queue run sees the code before it lands, and the push run sees it after. The trusted verdict job (item 9) can take the queue run's bundle as the baseline for that commit, checking the run's workflow file and commit as for any untrusted bundle. No new trusted job is needed.
- **Kept 7 days only.** A PR proved against a `develop` commit older than 7 days, for example after a quiet week, finds no stored results. The trusted job should copy the baseline's fingerprint into `proof-ledger` and fall back to running the old side when the artifact has expired.
- **`graph`: no producer.** Decision 33 gives `graph` the same proof as `develop`. Add `push` (and `pull_request`) for `graph` to `e2e-linux.yml` when graph work starts needing proof. That is one more full Linux run per `graph` push for the hosted-time table – free on this public repository, about 11 minutes on 6 runners.
- **Text observer:** when K5 lands, its output goes into the same raw-results bundle, so the same producer covers it.

## Decisions

- **G61 storage and time limit** – options A to D above; recommended A, 30 days for PR proofs and 90 days for `develop`.
- **`develop` without `enforce_admins`** (from F30) – known and intended for the develop-first release step. Listed because the queue is the freshness guarantee and the owner login can skip it.
