# Raw-results bundles (`erfana-proof-raw/1`)

The fixed format in which a job that runs PR code hands its test results to the trusted verdict job. Operating model v4, M1 item 5 – the untrusted half of the trust zones ([plan § 7, principle 2](ai-agent-operating-model.md#7-the-verification-system); [appendix A1](ai-agent-operating-model.md#a1-jobs-trust-zones-and-triggers-f1-f2-f44-f69-f81-g3-g4); findings F2, G3). The trusted half (item 9) waits on the `erfana-gate` App ([M1 build map](m1-build-map.md)).

**In one line:** the PR side only writes down what ran and uploads it; it never decides pass or fail. A later job that runs `develop`'s code checks every byte and makes the decision.

## Where bundles come from

| Workflow | Job | Artifact | Bundles inside |
|---|---|---|---|
| `checks.yml` | each `Unit tests` part – `Unit tests (shard N/4)` and `Unit tests (timing-budget suites)` – two steps after the tests | `proof-raw-unit-shard-N` (N = 1–5; the manifest records part N of 5, the timing-budget part being 5) | `unit-shard-N/` |
| `e2e-linux.yml` | `E2E (Linux, xvfb, raw results)` – a new job after the shards | `proof-raw-e2e-linux` | `e2e-linux-shard-1/` … `e2e-linux-shard-6/` |

- Both keep 7 days, like the other reports.
- Neither changes a required check: in `checks.yml` both steps are `continue-on-error`; the e2e job is outside `E2E (Linux, xvfb)`, like `merge reports`.
- Neither changes which tests run or how. The unit-test command gains only `--reporter=json --outputFile.json=…`, which writes a file next to the dot output. The e2e JSON is made afterwards from each shard's existing blob report (`playwright merge-reports --reporter=json`), so the e2e run itself is untouched.
- Downloading every `proof-raw-*` artifact of one run with `merge-multiple: true` gives one folder with each bundle in its own subfolder.

## The bundle

One directory named `<suite>-shard-<i>`, holding exactly:

| File | What |
|---|---|
| `manifest.json` | What ran, where, the job's claim, and the hash and size of every file it describes. Schema: [`scripts/proof/raw-results.schema.json`](../../scripts/proof/raw-results.schema.json) |
| `results.json` | The runner's own JSON report, byte for byte – Playwright's JSON reporter for `e2e-linux`, Vitest's for `unit`. Absent when the run wrote none; the manifest then says `"results": null` |

Nothing else may be in the directory; a stray file (say, a `verdict.json`) fails validation.

### `manifest.json`

| Key | Type | Meaning |
|---|---|---|
| `format` | `"erfana-proof-raw/1"` | Format and version. A breaking change bumps the number |
| `suite` | `"e2e-linux"` or `"unit"` | Which suite |
| `runner` | `"playwright"` or `"vitest"` | Fixed by the suite |
| `shard` | `{ index, total }` | 1 ≤ index ≤ total ≤ 64 |
| `source` | object | The GitHub run as the job saw it: `repository`, `event`, `ref`, `sha` (the commit tested – for a PR, the test merge), `headSha`, `baseSha`, `prNumber`, `runId`, `runAttempt`, `workflowRef`, `job`; any may be `null` |
| `outcome` | `success`, `failure`, `cancelled`, `skipped` or `unknown` | The job's own claim about its test step. `unknown` for e2e: the bundling job cannot see each shard's step |
| `createdAt` | ISO 8601 UTC | When the bundle was written |
| `results` | object or `null` | `{ file: "results.json", sha256, bytes, counts }`; `counts` is `null` when the report cannot be read |
| `inputs` | list, at most 32 | Files hashed but not carried: `{ name, sha256, bytes }`. For e2e, the shard's blob report `report-electron-N.zip`, which travels in `e2e-linux-blob-shard-N` |

`counts` = `{ total, passed, failed, flaky, skipped, errors }`. `skipped` includes Vitest's pending and todo; `errors` are run-level errors that belong to no test (Playwright's top-level `errors`, a Vitest file that failed with no failed test – one that did not load).

## Checking a bundle

```bash
node scripts/proof/raw-results.mjs validate <folder> --suite e2e-linux --shards 6 [--sha <commit>]
```

Exit 0 = valid and complete; 1 = findings, listed; 2 = could not run. The logic is in [`scripts/proof/raw-results.mjs`](../../scripts/proof/raw-results.mjs) (`validateBundle`, `checkSet`), with the report readers in [`raw-results-counts.mjs`](../../scripts/proof/raw-results-counts.mjs). It uses only Node built-ins, as the trusted zone requires (G74). It treats every bundle as hostile:

- the manifest is at most 64 KiB, has exactly the keys above and well-formed values;
- the directory holds only the files the manifest names – regular files, never links; `results.json` is at most 64 MiB, and its size and SHA-256 match;
- the counts are recomputed from `results.json` and must equal the manifest's, and the report's own summary (Playwright `stats`, Vitest `numPassedTests` …) must agree with the tests it lists – so editing a summary to hide a failure is caught;
- the set check takes the expected shard count from the caller, never from a manifest (a PR could claim `total: 1`): every shard must appear exactly once, with readable results, all from one commit. A missing shard, a shard with `results: null` and mixed commits are findings.

## What the verdict job (item 9) still has to do

The format leaves these to the trusted side on purpose:

- **Bind the bundle to the run.** `source` is written by PR code. The verdict job takes the run ID, head commit and `job_workflow_ref` from the GitHub API (the `workflow_run` payload), and compares them with `source`; it downloads artifacts by run ID and checks the artifact digest GitHub reports.
- **Decide.** Any `failed` or `errors` above zero, a missing or invalid bundle, or more skipped tests than on `develop` ([G67](ai-agent-operating-model.md)) is FAIL.
- **Re-check the e2e JSON when needed.** `inputs` holds the blob's SHA-256, so the verdict job can download `e2e-linux-blob-shard-N`, check the hash and rebuild the JSON with its own pinned Playwright.

**Limit, stated plainly:** PR code that runs can still lie in its own report – for example a test that reports "passed" without testing. The bundle makes the report tamper-evident after it is written, not true. That gap is the plan's "PR code that lies in its own output" (§ 7), reduced by cross-checks, not closed.
