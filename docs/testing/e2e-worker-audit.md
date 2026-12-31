# E2E worker audit – Linux, 6 shards

> **Note, 31 December 2026:** the raw-results tools that this page names were removed on 31 December 2026 (see [the plan](../claude-code/faster-sdlc-plan.md)).

Operating model v4, M1 item 6 ([M1 build map](m1-build-map.md), finding F47): which e2e tests cannot share a machine with another test, and how many Playwright workers each of the 6 Linux shards should run. Owner decision 61 fixes the shard count at 6, so this audit answers "workers per shard", not "how many shards". Data checked on 15 Dec 2026.

**Update, 25 Dec 2026:** the run now has 20 shards (decision 61, revised), still at 2 workers each, so the figures below describe the 6-shard run. One CI run with 6 shards at 3 workers (run 51749811743) passed all 1,086 tests that ran; the tests took 95 test-minutes instead of 81, and the shard step 373–511 s instead of a median of 498–608 s. The gain is smaller than the model says, because the tests slow each other down.

## Result

- **Recommendation: stay at 2 workers per shard for now, and run a short measured trial of 3.** The model below says 3 workers would cut the slowest shard's test time from about 9.4–10.3 to about 7.1–7.9 minutes, and a whole run from about 13.5 to about 11.5 minutes. But the model cannot see CPU and memory contention on GitHub's 4-core runner, which is what would decide it, so the evidence is not clear enough to change the setting today.
- **A floor no worker count removes:** about 3.2 of each shard's ~8.5 test-minutes are tests that take the OS-focus lock exclusively – nothing else runs on the machine while they do. With 6 shards that is ~19 minutes of the run's ~62 test-minutes (31 %).
- **The run is already inside the M1 target** ("Linux proof in 15 minutes") when runners start promptly: 12.9–14.9 minutes for runs whose shards started within 0.6 minutes. Runs over 15 minutes waited 1.4–5.9 minutes for runners, not for tests.

## What cannot share a machine (from the code)

Each shard is its own VM and Docker container, so these limits apply inside one shard only. The two locks live in `os.tmpdir()` inside the container ([`osFocusLock.ts`](../../e2e/fixtures/osFocusLock.ts), [`clipboardLock.ts`](../../e2e/fixtures/clipboardLock.ts)).

| Kind | How a test asks for it | Files | Tests per run | Effect on other workers |
|---|---|---|---|---|
| OS keyboard focus, exclusive | `test.use({ needsOsFocus: true })` (file or describe) or the `@os-focus` tag | 29 files with `needsOsFocus` (21 for the whole file, 8 for one or two describes) + 3 with the tag | 276 of 1,001 | **Stops every other worker**: no other test runs on the machine while it does (writers first) |
| System clipboard lease | `test.use({ needsClipboard: true })` or the `@clipboard` tag | 8 files with `needsClipboard` + 4 with the tag (one has both) | 40 | Stops only other clipboard tests |
| Serial blocks | `describe.serial` / `mode: 'serial'` | 5 (`clipboard-lock`, `fixture-smoke`, `image-export`, `image-export.matrix`, `image-export.overlay-matrix`) | – | None: they keep their order on one worker, other workers carry on |
| Every other test | takes the focus lock **shared** | – | 685 | Runs alongside other shared tests |

Other shared state I checked, none of which needs a new limit:

- **Project lock files** (`ProjectLockService`, `~/.erfana/locks`): each worker has its own home folder (`createWorkerHome` in [`isolation.ts`](../../e2e/fixtures/isolation.ts) sets `HOME`), so windows of two workers do not meet there. *Inferred from the code*; the comment in `playwright.config.ts` that cites lock collisions as a reason for 2 workers predates the per-worker home.
- **Ports**: the local test server listens on port 0 (`localServer.ts`), so no fixed port is shared.
- **`os.tmpdir()`**: tests that write there use unique `mkdtemp` folders; `camera-mirror.e2e.ts` compares the photos in the temp folder before and after its one capture test – safe while it is the only camera-capture test.
- **The display**: one xvfb screen per container for every worker; that is exactly what the focus lock is for.

## What CI shows

Source: 15 completed `E2E (Linux, xvfb)` runs of 15 Dec 2026 (`gh run list -w "E2E (Linux, xvfb)" -L 20`, job times from `gh run view --json jobs`), and the blob reports of 3 of them (49596010425 – a `develop` push, 49637631647 and 49638551038 – merge queue), turned into Playwright JSON per shard. Every one of the 18 shard reports: 1,001 tests run, 22 skipped, 0 failed.

| Measure | Value |
|---|---|
| Run wall time (created → finished) | 12.9–22.4 min, median 14.1 |
| … of which waiting for shard runners | 0.4–5.9 min (≤ 0.6 in 9 of 15 runs) |
| Shard job | 8.4–12.0 min; the slowest shard of a run 10.2–12.0 min |
| Shard setup before Playwright (image load, `npm ci`, e2e build) | about 1.5–2 min |
| Playwright time per shard | 6.97–9.92 min, mean 8.51 |
| Pure test time per run (lock waits removed) | 59.4–67.5 test-minutes: exclusive focus 18.4–19.9, clipboard 1.8–2.1, the rest 39.1–45.5 |
| Lock waiting inside test durations, per shard | mean 1.25 min |
| Time per worker lane not inside a test (worker start, `beforeAll`, teardown) | about 2–3 min per lane per shard; 6–7 worker processes per shard |

The balanced-shards reporter ([`balanced-shards.ts`](../../e2e/reporters/balanced-shards.ts)) does its job: every shard gets 44–48 exclusive tests and 162–176 runnable tests, and the slowest shard of a run is at most 2.5 minutes behind the fastest.

## Workers per shard – the model

A replay of each measured shard: the tests in their recorded order, each with its measured time less its lock wait, the worker-start and `beforeAll` gaps kept, and both locks applied as the fixtures apply them (exclusive focus alone, writers first, one clipboard test at a time, serial files on one worker). Lock wait is attributed by start order: when two tests that cannot run together overlap, the one that started later was waiting.

**Check of the model:** replayed at 2 workers it gives a mean shard time of 8.82 min against 8.51 measured (+3.6 %), and per shard within about 5 %.

| Workers per shard | Mean shard (min) | Slowest shard of the 3 runs (min) | Expected run wall time* |
|---|---|---|---|
| 1 | 15.7 | 16.7–18.2 | – |
| **2 (today)** | 8.8 (8.5 measured) | 9.4–10.3 (9.1–9.9 measured) | **~13.5 min** (measured median 14.1) |
| 3 | 6.7 | 7.1–7.9 | ~11.5 min |
| 4 | 5.8 | 6.1–7.1 | ~10.5 min |
| 6 | 5.2 | 5.4–6.3 | ~10 min |

\* When runners start promptly: about 0.5 min before the shards, about 2 min of shard setup, the slowest shard's tests, about 1 min for the closing jobs. *Inferred* from the measured parts.

**What the model cannot see**, and why it is not enough to change the setting:

- **CPU and memory.** A GitHub-hosted Linux runner for a public repo has 4 CPU cores and 16 GB of memory (GitHub docs). Each worker runs a full Electron app (main, renderer, GPU processes), a PTY and file watchers, plus Docker and xvfb. At 3 or 4 workers every test may run slower, and timing-sensitive tests – the ones that pass a deadline, wait for a frame or race a focus change – may start to fail. The flake ledger shows how much effort went into making 2 workers reliable. No run has measured 3.
- **Gains shrink fast.** 2 → 3 saves about 2.1 minutes per shard; 3 → 4 about 0.9 more; beyond that the exclusive floor (~3.2 min) and worker starts dominate.

## Recommendation

1. **Today: keep `workers: 2`.** No config change in this PR.
2. **Next: a 3-worker trial, measured.** A branch passes `--workers=3` to the shard step (`bash scripts/e2e-linux.sh --project=electron --workers=3` in `e2e-linux.yml`) and runs `E2E (Linux, xvfb)` 5 times by `workflow_dispatch`. Adopt 3 when all 5 runs pass with no new failure and the slowest shard's Playwright time drops by at least 1.5 minutes; otherwise stay at 2 and record the numbers here. Both places the setting can live – the workflow and `playwright.config.ts` – are on the protected-path list, so the change is a safety-system PR: the owner's merge is the approval (decisions 47, 62), and Test Integrity flags it.
3. **Cheaper wins that need no worker change**, for a later item: the ~2–3 minutes per lane outside tests (6–7 worker starts per shard, each 6–11 s, and single gaps of up to 71 s before `browser-device-reliability` tests and 34–58 s before `browser-device-pick-commands` tests – *inferred* to be `beforeAll` or worker-fixture set-up, which the JSON report does not time) are about a quarter of each lane's time.

## Local Docker trial (19 Dec 2026)

One full `electron` run at each count on the same commit (develop ad47890d plus docs), one after the other, on a Fedora host with 20 cores and 31 GB. The Docker machine was Colima with 12 CPUs and 14 GB. Command: `bash scripts/e2e-linux.sh --project=electron --workers=N`. CPU and memory come from `docker stats` every 15 s (1,200 % = all 12 CPUs).

| Workers | Result | Playwright time | CPU mean / 90th pct / max | Memory max |
|---|---|---|---|---|
| 2 | 1,028 passed, 22 skipped, 0 failed | 26.3 min | 314 % / 585 % / 931 % | 3.6 GiB |
| 3 | 1,028 passed, 22 skipped, 0 failed | 19.5 min (−26 %) | 455 % / 727 % / 1,065 % | 3.6 GiB |

So `scripts/e2e-linux.sh` runs 3 workers by default on a local Docker machine with 8 or more CPUs. The 8-CPU line is a judgment, not a measurement: the 3-worker run went over 8 CPUs at its peaks. One run at each count shows no new failure, but it cannot prove the absence of a rare one. CI keeps 2: its runners have 4 CPUs, and the CI trial in the recommendation above still applies.

Since then, a full default run (`electron`, then `timing` and `perf`) at 3 workers, from the main clone on develop d3d8f36f, on the same machine: "Running 1067 tests using 3 workers", 1,045 passed, 22 skipped, 0 failed, 28.2 min.

## How to repeat this

```bash
gh run download <run-id> -R qodeca/erfana -p 'e2e-linux-blob-shard-*' -D blobs/<run-id>
PLAYWRIGHT_JSON_OUTPUT_FILE=json/<run-id>/shard-N.json \
  npx playwright merge-reports --reporter=json blobs/<run-id>/e2e-linux-blob-shard-N
```

Every test result in the JSON carries `startTime`, `duration` and `parallelIndex` (the worker lane), which is all the replay needs. From M1 item 5 on, the `proof-raw-e2e-linux` artifact holds exactly these JSON files (raw-results bundles), so the download-and-merge step is no longer needed.
