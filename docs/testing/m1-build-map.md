# M1 build map – "Lock the gate, Linux"

> **Note, 31 December 2026:** the tools that this page describes were removed on 31 December 2026 (see [the plan](../claude-code/faster-sdlc-plan.md)).

Every item of milestone M1 in the [operating model](ai-agent-operating-model.md) (section 14, Milestones table), what it waits for, its size and the order to build it in. Owner decisions are in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md). State checked on 15 Dec 2026.

**M1 exit test:** a PR that edits a workflow, a test setting or an npm script cannot change its own verdict; a PR enters and leaves the merge queue; a "broken gate" drill shows the revert path; Linux proof takes 15 minutes or less.

## What M1 waits for outside the code

| Owner step | Runbook | State (15 Dec 2026) |
|---|---|---|
| `erfana-gate` App, its key in the `gate` environment | M0 steps 7–8 | `gate` environment exists with `CANARY` only; no App installed, no key – **not done** |
| Does the GitHub plan offer org "Require workflows"? | M0 step 1, M1 step 1 | Plan is **Team** (read through the API); whether Team offers it for this repo is not checked |
| `erfana-ci` App, `ci-writer` and `analysis-model` environments | M1 steps 2–3 | Not done |
| Ruleset on the CI data refs (`proof-ledger`, `proof-media`) | M1 step 4 | Waits for `erfana-ci` |
| Core-flow list edited by the owner | M1 step 5 | Not done (needed by sticky failures and flows in `contract/`) |

## The map

Size: S = under a day of agent work, M = a few days, L = a week or more. "Nothing" means an agent can build it now.

| Order | Item | In one plain line | Depends on | Size | State |
|---|---|---|---|---|---|
| 1 | Workflow hygiene [F81] | Every workflow pins actions by commit, limits its rights and never runs PR code with keys | Nothing | S | **Built** – `Gate Hygiene` check, advisory |
| 2 | Trusted zone's own dependency list [G74] | Trusted checks load only Node's built-ins and their own short package list, never the app's code | Nothing | S | **Built** – `scripts/proof/package.json` plus the import check in `Gate Hygiene` |
| 3 | Test integrity (K2) | A PR that deletes, skips or loosens tests, raises retries or edits test settings is flagged | Nothing | M | **Built**, first version – `Test Integrity` check, advisory |
| 4 | Protected-path list [F9] | One list of the files that make up the safety system | Nothing | S | Already on `develop` (M0); new M1 files fall under its existing patterns |
| 5 | Trust zones and trigger table, untrusted half [F2, G3] | Split the proof into a PR job with no keys that only uploads raw results, and a separate judging job | Nothing for the untrusted half | M | **Untrusted half built** – every unit and Linux e2e shard uploads a raw-results bundle (format: `proof-raw-results.md`); the judging job is item 9 |
| 6 | Worker audit, then shards [F47] | Find which e2e tests cannot share a machine, then split the Linux run for speed | Decision 61: 6 shards | M | **Audit done** ([report](e2e-worker-audit.md)): keep 2 workers per shard; a measured 3-worker trial is the next step |
| 7 | Check-first steps F5, F8, F30, G61, G66 | Settle five open questions on paper before building on them | Nothing (G61 ends in an owner choice) | S each | **Done** – [results](m1-check-first.md); G61 waits for the owner's choice |
| 8 | `contract/` expected settings (K0) | Write down the GitHub settings as they should be, for the drift check | M0 rulesets settled (decision 68) | S | **Built** – [`contract/expected-settings.yml`](../../contract/expected-settings.yml), recorded from the live settings |
| 9 | Trusted verdict job [F2, G2] | A job that runs only `develop` code, re-checks the raw results and posts the verdict as `erfana-gate` | `erfana-gate` App and key; item 5 | L | Blocked on owner |
| 10 | Required workflow or fallback [F36] | Make GitHub insist the proof workflow comes from `develop`, or check that ourselves | Owner: plan check; fallback needs `erfana-gate` | M | Blocked on owner |
| 11 | Settings drift check (K25) | Each night, compare GitHub's settings with the written list and report any difference | `erfana-gate` with "Administration: read" (verify); item 8 | M | **Script built**, run by hand: `node scripts/settings-drift.mjs` (no drift on 15 Dec 2026). The nightly job is blocked on the owner (`erfana-gate`) |
| 12 | Split environments [G4] | Keep each key in its own locked box, opened only by `develop` and `graph` | Owner creates `ci-writer` and `analysis-model` | S | Blocked on owner |
| 13 | `erfana-ci` App, ledger and media refs [F72, G77] | A second robot that alone may write the change record and screenshots | Owner steps M1 2–4; check G61 | M | Blocked on owner |
| 14 | Scheduler and `admitted` [F15] | One proof at a time, first come first served; a check fails any PR that skipped the line | `erfana-gate` (posts `admitted`) and `erfana-ci` (queue order) | L | Blocked on owner |
| 15 | Sticky failures per PR [F3, G12] | A failure follows the PR across pushes until the cause changes or repeated re-runs pass | Item 9 and the ledger (item 13) | L | Blocked |
| 16 | Preflight | Quick checks before proof, failing a branch that missed a related change on `develop` | Ledger (item 13) | M | Blocked |
| 17 | Queue behaviour of every gate check [G16] | Each gate check also posts the right result on the merge queue's combined commit | Items 9 and 14 | M | Blocked |
| 18 | Red-team suite nightly [G86] | Re-run every accepted attack each night | PR #555 merged | S | **Built, partly running** – `Red-Team Nightly` re-runs item 8 each night with a read-only token. Items 1, 2, 4 and 5 wait for the `erfana-gate` App and an owner decision on a CI identity that may push a workflow file; items 3 and 6 stay on the agents' computer (what each waits for in `redteam-suite.md`) |
| 19 | Exit drills | Workflow / test-setting / npm-script edit cannot change the verdict; "broken gate" revert drill [G35]; queue in and out | Items 9, 13, 14 | M | Blocked |
| 20 | Linux proof in 15 minutes | Measure the proof time and cut it to 15 minutes or less | Items 5 and 6 | S | Blocked |

## Check-first steps that belong to M1

| # | Question | Owner input? |
|---|---|---|
| F5 | Does a new push start a fresh checker, so an agent can shop for a friendlier one? | No |
| F8 | Does the checker reach the merge decision only through `proof-verdict`? | No |
| F30 | Can "stale proof" be removed like a label? If so, add a `proof-fresh` check | No |
| F37 | Do runner-group workflow limits match PR and queue runs? (spike on the `qodeca` org) | Yes – an org setting |
| G61 | Where do proof screenshots live, and for how long? | Yes – a choice |
| G66 | Who produces the stored Linux results for `develop`? | No |
