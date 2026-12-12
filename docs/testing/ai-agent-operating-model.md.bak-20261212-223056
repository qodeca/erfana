# Operating model v3: a team of AI agents that proves its work

**Status:** official plan, version 3 (13 Dec 2026). It replaced v2 after the expert-panel review of PR #505, using 106 verified panel findings and the owner decisions in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md). Where this file and the decisions file disagree, the decisions file wins. Text marked with a finding number in brackets, for example [F1], is new or changed because of that finding; text without a mark is carried over from v2. Every number is marked *measured* or *inferred* [F97]; nothing on Windows or macOS has been measured yet.

## 1. Bottom line

- **Nothing merges on an agent's word.** A change merges only when GitHub itself says the required checks passed. Those checks come from jobs the author agent cannot edit, run or forge [F2, F25, F68, F69].
- **The panel found four critical holes in v2.** Each one alone would have let an agent get round every check. All four are fixed in this plan, and each fix is proven by a "try to break it" test before it counts [F1, F2, F25, F68]:

  | Hole | Fix |
  |---|---|
  | A pull request could poison the "old" build used for comparison [F1] | Old builds are made by a separate trusted job, sealed, and checked before every use |
  | The gate still ran the pull request's own scripts and settings [F2] | Code under test runs with no secrets and no write access; a separate trusted job decides the verdict |
  | The agent account could push straight to `develop` or `main` [F25] | GitHub rules force every agent change through a pull request and the merge queue, on `develop`, `main` and `graph` |
  | A required check could be faked by posting a "success" status by hand [F68] | Every required check must come from GitHub Actions, not from any account |

- **You do no code reviews, but you approve every change to the safety system** (decision 30). The checker no longer approves "tightening-only" changes [F7]. In return, each such change comes with a "try to break it" test, so you approve evidence, not code [F85].
- **Your clicks come first.** The agent account has Write access and your admin login is gone from the agents' machine. So every GitHub setting in this plan is something only you can do in the browser. They are all in one place: [section 16, Owner action runbook](#16-owner-action-runbook) [F73].
- **Features restart after M4, about week 10–11** (decision 31), not after M3. That is when new-feature proof (the checker and "fails before, passes after") exists [F87].
- **Speed is honest now.** v2's capacity sum was wrong [F14]. With 2 Windows and 2 Mac machines, only **one** proof runs at a time. Three open PRs is still the start (decision 9), but growth past that needs more proof machines or macOS virtual machines (decision 29) [F34].
- **If something breaks after merge, it is undone first** (decision 32): CI finds the culprit, reverts it, then the fix is re-submitted with a test [F18].
- **Nine panel concerns are not proven yet.** Each is a "check first" step in M0–M2, with what we do if the risk is real (decision 35). None of them changes the design until checked.
- **Six decisions are still yours** – see [section 19](#19-open-decisions). The most urgent: whether the vision judge may stay advisory until it is measured [F95], and whether the 3-month success target moves [F100].

## 2. What the panel changed

| Area | v2 | v3 | Finding |
|---|---|---|---|
| Who produces the verdict | The same job that ran the pull request's code | A separate trusted job that runs only `develop` code and recomputes everything from raw results | F2, F44, F69 |
| The "old" build | A cache on the runner, writable by the same user that runs PR code | Built by a trusted job, sealed (attested), checked against its seal before every run | F1 |
| Server-side rules | Agent settings "block" a push; nothing on GitHub | Rulesets on `develop`, `main`, `graph` and release tags; checks bound to GitHub Actions | F25, F68, D33 |
| Safety-system approvals | Checker approves "tightening", you approve "loosening" | You approve every change (decision 30) | F7, F82 |
| Open-PR arithmetic | "About 3 slots" from a wrong formula | One proof at a time today; cap 3 counts open PRs, not slots | F14, F34 |
| Admission | GitHub "concurrency groups" (which cancel waiting runs) | Draft PRs plus a CI scheduler; a required check refuses PRs it did not admit | F15 |
| Feature restart | After M3 (about week 7) | After M4 (about week 10–11) | F87, D31 |
| Breaks after merge | Fixer takes the issue first | Revert first, then fix; your daily build only updates when its core flows pass | F18, D32 |
| Flaky core test | All merges on that platform stop | Same, but a PR that fixes the cause may still merge | F84, D34 |
| Re-running until green | Not covered | A failure sticks to the code; re-runs carry it forward | F3, F4 |
| Fail-before rule | Must fail with an assertion error | A timeout on the old build also counts as "feature absent"; a crash does not | F45 |
| Machines | "4 runners" | 2 Windows OptiPlex, 2 Apple Silicon Macs (one arriving next week), arm64-only macOS build; provisioning, failover and host rules written down | F34, F50, F75, F83 |
| Owner workload | "About 10–20 minutes a week" | Build phase about 1.5–3 hours a week; later about 30–60 minutes [inferred] | F13, F73, F85 |
| Not-proven concerns | – | Nine "check first" steps in M0–M2 | D35 |

## 3. Words used in this plan [F96]

| Term | Meaning |
|---|---|
| PR (pull request) | A proposed change, waiting to be merged |
| Draft PR | A PR marked "not ready yet"; it cannot merge |
| CI | GitHub's automated checks that run on every change |
| Required check | A check GitHub insists is green before a merge |
| Ruleset | A set of GitHub rules on branches or tags, for example "only through a PR" |
| Bypass actor | Someone a ruleset lets skip its rules – here only you |
| Merge queue | GitHub's waiting line: each PR is re-tested on top of the latest `develop` before it lands |
| Runner | A machine that runs CI jobs; "self-hosted" means one of your own |
| Proof pair | One Windows and one Mac machine running a PR's proof together |
| e2e test | End-to-end test – drives the real app like a user |
| Shard | One slice of a test suite, run in parallel with the others |
| Flaky test | A test that sometimes passes and sometimes fails on the same code |
| Regression | Something that worked and now does not |
| Escape | A bug that got past every check and reached you or a release |
| UAT | User acceptance testing – you try the new features yourself |
| Attestation | A tamper-proof seal GitHub puts on a file, saying which job made it |
| Trust zone | A group of jobs with the same level of trust; untrusted code never runs in a trusted zone |
| A/A run | The same build run twice, to measure noise |
| Mutation testing | Deliberately breaking code to check the tests notice |
| Fuzzing | Random sequences of user actions, checked against rules |
| Checker | A fresh Claude session that tests a change from the spec alone |
| Vision judge | An AI model that compares screenshots with the design cards |
| Expect file | The author's list of differences the change is meant to cause |
| Claim / lease | A marker saying "this agent is working on this area", which expires if unused |
| Tier | How risky one change is (0–3) |
| Level | How much freedom the whole system has earned (0–3) |
| p90 | The time 9 out of 10 cases beat |

## 4. How one change gets proven

### The flow

```mermaid
flowchart TD
  L[Lead agent: picks a ready-for-agent issue,<br/>claims its code areas] --> S{Spec has<br/>acceptance criteria?}
  S -->|no| SP[Spec PR, tier 1, with checker]
  SP --> B
  S -->|yes| B[Builder: own clone,<br/>expect file first, then code and tests]
  B --> PF[Preflight on every push]
  PF --> DR[Draft PR, asks for proof]
  DR --> SC{Scheduler: proof pair free,<br/>inside attended hours?}
  SC -->|wait| SC
  SC -->|admit| U[Untrusted jobs: build and test PR code<br/>on Linux, Windows, macOS – no secrets]
  SC -->|admit| K[Checker: reads spec and diff,<br/>writes its own tests]
  K --> U
  U --> T[Trusted verdict job: runs develop code only,<br/>recomputes every comparison]
  T -->|green| MQ[Merge queue: change plus latest develop,<br/>tested together on 3 OSes]
  T -->|red| B
  MQ -->|green| D[develop]
  MQ -->|red| B
  D --> N[Nightly: full suites, sabotage, long fuzz]
  N -->|break| RV[Find culprit, revert it first,<br/>then fix with a test]
  N -->|core flows green on 3 OSes| APP[Your daily app updates]
  D --> R[Release: your UAT]
```

Changes from v2 in this flow: draft PRs and a scheduler [F15]; untrusted and trusted jobs split [F2, F44]; revert first [F18, decision 32]; your daily app only updates on a green night [F18]; only issues marked `ready-for-agent` by you or the agent account are picked up [F77].

### What you see

- **The merge decision is a required check called `proof-verdict`** [F69]. Only the trusted verdict job sets it. Nobody can edit it afterwards.
- **The proof comment is only a readable copy** of that check [F69]. An agent could edit a comment or post a lookalike, so the comment never decides anything.
- At the top of the comment: PASS or FAIL, the risk tier, one line per operating system, and how many attempts this code has had [F3]. Example:
  - "Linux: 840 of 840 tests, 0 unexplained differences." (the suite has about 840–860 e2e tests [F67])
  - "Windows: selected 118 of 840 tests plus 20 core flows. Screens: 41 checked, 38 identical, 3 declared, 0 unexplained, 0 masked."
  - "macOS: same."
- Below: old screen, new screen, the difference, the design card it should match, the checker's verdict, the mutation result and links to recordings.

### Which code is compared [F35]

- **Old** = `develop` as it is when the proof job starts.
- **New** = the PR merged onto that same `develop` (a "test merge").
- Both commit IDs are recorded in the proof.
- Why this choice: it tests exactly the code that would land, and one sealed old build per `develop` commit serves every PR. (The other proposal, comparing against the PR's original starting point, tests code that would never land.)
- If the PR changed a test, the PR's version of that test runs on both builds. Stored results from `develop` are used only for unchanged tests [F35].
- The test hooks must be the same version in both builds. If they differ, the run switches to a slower "hook change" mode that runs everything [F62].

### Timing, minute by minute

The clock runs from "PR admitted" to "verdict ready" (decision 19, with "ready" defined below). All Windows and macOS figures are **inferred, not measured** – M2 measures them.

| Minute | Linux (GitHub-hosted) | Windows (Win-A) and macOS (Mac-A) | Checker lane |
|---|---|---|---|
| 0–1 | Reuse preflight results for the same code | Fetch and check the sealed old build [F1] | Checker reads issue, spec and diff |
| 1–4 | Build the new version | Build the new version (about 1 min) | Checker writes 3–8 tests |
| 4–15 | Whole e2e suite in 8 shards of 2 workers [F47]; unit shards; text comparison | 20 core flows plus affected tests, runtime rules on | – |
| 4–14 | Mutation testing on changed lines (unit-testable code only [F49]) | – | – |
| 13–20 | Fail-before on the old build; Linux screen tour | Fail-before and pass-after; screen tour old then new; checker's tests for criteria that name this OS [F66] | Checker's tests run in an untrusted job [F44] |
| 20–23 | Style audit | Style audit; upload raw results; **pair freed at about 23 min** | – |
| 21–27 | – | – | Vision judge (advisory) |
| 27–30 | Trusted verdict job recomputes, seals and posts | – | – |

Honest status:

- Linux figures come from measured test time (61 test-minutes) but assume 8 shards of 2 workers, because the app's settings cap e2e at 2 workers today [F47]. *Inferred.*
- Windows and macOS figures are **not measured**. A "check first" cost model comes before the M2 measurements [F46].
- If a run takes longer, it still finishes. Proof wins over speed (decision 9).
- **"Ready"** means: preflight is green on the final commit and the agent has asked for proof. CI records the moment; an agent's word does not count [F98].
- Two clocks are reported: **admitted → verdict** and **ready → verdict**, which includes waiting for the proof pair (decision 24).

## 5. The verification system

| Part | In plain words | Catches | Runs on |
|---|---|---|---|
| Locked rulebook (`contract/`) | Core flows, shared areas, screens to check, rules | Agents redefining "correct" | Read by the trusted job |
| Trust zones [F2, F44] | PR code runs with no secrets and no write rights; the verdict is computed separately from raw results | A PR rewriting the checks or their results | All |
| Sealed old build [F1] | Old build made by a trusted job and checked against its seal before every run | A PR poisoning the comparison | Windows, macOS, Linux |
| Test-integrity check | Compares tests before and after | Deleted tests, `.skip`, fewer checks, more retries, edits to test settings [F2] | Linux |
| Sticky failures [F3] | A failure is tied to the code's content, not to the attempt | Re-running or pushing an empty change until green | Trusted job |
| Determinism kit | Fixed clock, fixed random numbers, one font, no animations | Noise | All |
| Text observer | Records screen structure, app messages and files written after every test, cleaned of known noise [F53] | Silent changes anywhere | Linux, every test |
| Old-vs-new screen tour | About 40 chosen screens, old then new, same machine | Visual and structural regressions | All 3 OSes |
| Expect file | Intended differences, written in the branch's first commit [F31] | Everything not declared blocks | Trusted job |
| Runtime rules | One key press handled twice, focus lost, clipboard misuse, wrong message shapes, crashes | Whole classes of keyboard, clipboard and message bugs | All |
| Impact selector | Picks affected tests from per-OS coverage maps by changed lines [F48] | Keeps Windows and macOS runs short | Windows, macOS |
| Fail-before / pass-after | Acceptance tests must fail on the old build and pass on the new one [F45, F61] | Tests that do not test the change | All, per criterion |
| Mutation testing | Breaks changed lines; tests must notice – blocking only for unit-testable code [F49] | Tests that check nothing | Linux |
| Checker | Fresh session; writes its own tests from the spec | The author misreading the spec | Checker lane |
| Native input lane [F57] | Real OS key presses for copy, cut and paste on core flows | Shortcuts that only fail with real keyboard input | Windows, macOS |
| Style auditor | Colours and corners from tokens (blocking); spacing and type sizes reported [F59] | Hardcoded values | All |
| Vision judge | AI compares changed screens with the cards | Layouts that are "valid" but wrong | Checker lane, advisory (open decision 1) |
| Fuzz model | Random keys, clicks, paste, reload, split, resize [F56] | Event-order bugs | Linux per PR when a shared area is touched |
| Flake ledger | Records every test that fails then passes, on old and new build [F4] | Unreliable tests | All |
| Sabotage run | Nightly planted bugs; measures what each check catches | Checks that stopped working | Nightly |
| Packaged smoke test | Installs the real installer | Signing and native-module breaks | Each release candidate, weekly |

Seven principles:

1. **CI produces every piece of evidence.** The author supplies code, tests and an expect file – never proof.
2. **PR code never decides its own verdict** [F2]. It runs with no secrets. A trusted job that runs only `develop` code reads its raw output as possibly hostile and recomputes every comparison.
3. **GitHub enforces the rules, not agent settings** [F25, F79]. Agent settings are a second layer only.
4. **Old versus new on the same machine is the regression test.** The old side is sealed [F1].
5. **Text before pixels.** Text comparisons cover all tests, but only on channels proven stable by A/A runs [F53].
6. **A retry never turns a run green** – not inside a run, and not by re-running the job [F3].
7. **Every check is measured.** The nightly sabotage run publishes catch rates; autonomy follows them.

**What stays open, honestly [F2]:** PR code that runs can lie in its own output, for example by acting differently when tested. The defences are cross-checks: a sealed old build, liveness tests on the monitors, the checker's independent tests, and three operating systems. This is reduced, not closed.

## 6. Visual proof

Decision 19: untouched screens stay pixel-identical; changed screens match the design cards and the spec.

### Untouched screens

- The old and new builds draw the same screen on the same machine, one after the other. Any undeclared pixel difference blocks.
- **How screens are captured is fixed** [F51]: after fonts load and two animation frames pass, using one named capture method, with the graphics mode recorded.
- **Noise is measured, not hidden.** Nightly A/A runs (same build twice) mark each screen stable or unstable per OS. A second nightly run compares `develop` with a no-op rebuild of itself, to catch build-to-build noise [F51].
- A/A runs are sampled: new or unstable screens up to 50 runs, stable ones 5 a week [F17].
- An unstable screen is fixed, masked (you approve, with an expiry), or falls back to text-only comparison, shown as a weaker grade.
- **When a mask or fallback expires** [F88]: you get a renewal request 7 days before. On expiry the screen drops to text-only grade, not to a hard failure, until you decide.
- Coverage, stated honestly: pixels cover about 40 screens the harness picks; text covers every test.

### Changed screens

1. **Style auditor.** It checks only styles set by Erfana's own CSS in the changed area, skips the editor and terminal libraries, and accepts listed exceptions. Colour and corner rules block; spacing and type sizes are reported to the judge [F59].
2. **Vision judge.** It sees old and new screens, card pictures, the criterion and a yes/no checklist – never the PR text. Three answers, pictures shuffled, all must agree. A planted defect in each batch must be caught.
3. **When the judge may block** [F60]: only when the 95% upper bound of its miss rate is below 5% over 200 varied planted defects per OS (about 4 misses or fewer [inferred]), and its false-alarm rate on good changes is low. Until then it is advisory – which needs your OK (open decision 1) [F95].
4. **In plain words, until about week 14:** nothing checks that changed screens *look* right except the style auditor and your release UAT [F95].
5. Only `decided` cards are binding. Changing a decided card is a safety-system change you approve [F11].

## 7. Why agents cannot fake it

### The four original holes – status now

| Hole | Status | Closed by | When |
|---|---|---|---|
| Agents act as you | **Partly closed** [F41]: `marcinobel-agent` exists with Write role; your admin login is off the agents' machine | Rulesets that force PR + merge queue for everyone except you [F25] | M0 |
| The workflow file is in the PR | Open | Required workflow pinned to `develop`, if the GitHub plan allows it; otherwise the fallback [F36] | M1 |
| Your machines run any pushed workflow | Open | Runner groups limited to the proof workflows, fork guard, separate OS users [F70] | M2 |
| The author writes the rules it is judged by | Open | Criteria read from `develop`; spec PRs need the checker [F10] | M4 |

v2 said these close in week 1. They close across M0–M4, weeks 1–10 [F92].

### The four critical holes found by the panel

- **Poisoned old build [F1].** The old build is made by a trusted job under a separate "builder" OS user that PR jobs cannot write to. It is sealed (attested) and checked against its seal before every comparison; a mismatch fails the run. The runner is wiped after every PR job. Sabotage test: "a PR tampers with the old build" must be caught. Option to test in M2: build old builds on GitHub-hosted machines instead, if the outputs match.
- **Gate runs PR code [F2].** Two choices were proposed: call tools directly with settings from `develop`, or split jobs by trust. **Both are applied, and the split is the main fix**, because PR code running in the same job as the gate could rewrite the gate's files. Untrusted jobs run PR code with read-only access, no secrets and no seal-making rights, and upload only raw data. The trusted verdict job runs only `develop` code on a GitHub-hosted machine. Test tools are called directly with settings from `develop`, never through the PR's `npm run` scripts.
- **Direct push [F25].** Rulesets on `develop`, `graph` and `main` require a pull request (and the merge queue on `develop` and `graph`); only you may bypass. Release tags `v*` can be created only by you. One reviewer looked at `main`, others at `develop`; all three branches and tags are covered because each gap is real. Proven by a red-team script run as the agent account.
- **Forged checks [F68].** Every required check on `develop`, `graph` and `main` must come from GitHub Actions, so a hand-posted "success" does not count. Today five of `main`'s seven checks accept any source (*measured*, docs/build/release.md). Test: post a fake success from the agent account; the PR must stay blocked.

### Other ways to fake, and what closes them

| Fake | What closes it |
|---|---|
| Edit checks, fixtures, test settings | Trust zones [F2]; one protected-path list, code-owner review by you [F9, F86] |
| Weaken or delete tests | Test-integrity check, including test-setting edits [F2] |
| Re-run or push an empty change until green | Failures stick to the code's content; attempts shown [F3] |
| Call a new race "flaky" | Flakes are classified on old and new build; a race only on the new build blocks [F4] |
| Write the expect file after seeing the differences | Expect file in the first commit; late entries flagged to the checker [F31] |
| Weaken criteria before building | Spec PRs are tier 1 with a different checker; narrowing platforms goes to you [F10] |
| Talk the checker into loosening | The checker can only tighten. Quarantine is a CI rule for old flakes only; "equivalent mutant" needs a second blind checker; narrowing goes to you [F6] |
| Persuade the checker with a plausible link | Intent audit: each changed function maps to a criterion with one line of reason; unmapped changes block; sabotage measures persuasion [F42]. Reduced, not closed |
| Steer an agent through public text | Only `ready-for-agent` issues are worked; outside text is fenced as data; checker and judge have no write tools [F77] |
| Poison the change feed or screenshots store | Those branches accept writes only from a CI app [F72] |
| Edit or imitate the proof comment | The comment never decides; `proof-verdict` does [F69] |
| Run code on your machines from a fork | Fork guard in every self-hosted job; your approval for outside contributors [F70] |
| Install scripts in a dependency | Untrusted jobs install without running package scripts; dependency review; gate-tool updates are tier 3 [F71] |
| Switch off the monitors | Liveness checks; a release-build scan proves test hooks are absent |
| A check quietly stops catching | Sabotage catch rates with a defined drop rule [F43] |

### The agent host [F24]

- Agents run as a dedicated OS user (or container) on the agents' machine.
- Their only GitHub credential is a fine-grained `marcinobel-agent` token for `qodeca/erfana`: contents, pull requests and issues write; no admin.
- **One deliberate exception to the panel's fix:** the token keeps permission to edit workflow files, because agents must build the CI. The protection is server-side: your code-owner review and the runner-group limits.
- Settings come from a project-pinned managed file, not the user's global config. Deny rules in it are a second layer only [F79].
- The `erfana` plugin version is pinned; updating it is a safety-system change [F40].
- Every agent commit carries a `Claude-Session:` trailer, and a check requires it, so agent and owner commits stay distinguishable [F80].

## 8. Risk tiers and your approvals

Worked out by a script from changed files, never from the agent's label.

| Tier | Touches | Proof | Merges without you? |
|---|---|---|---|
| 0 Docs | `docs/**`, `*.md` – except agent-instruction docs, spec criteria and decided cards [F10, F11, F39] | Required checks, test integrity | Yes |
| 1 Ordinary | App UI, isolated logic, proposed cards and `docs/designs/**`, **spec acceptance criteria** [F10] | Full proof on 3 OSes, checker | Yes |
| 2 Shared areas | Keyboard, clipboard, focus, terminal input, IPC, file operations, preload, runtime dependencies (with dependency review [F71]), every `fix:` | Tier 1 + fuzz + fail-before on the reported OS + full Windows and macOS suites in the queue when a trigger area is touched | Yes |
| 3 Safety system | The protected-path list (A2) [F9] | Tier 2 proof + a "try to break it" test where it adds a check + **your approval, every change** (decision 30) [F7] | **No** |

How your approval is enforced:

- **CODEOWNERS** (GitHub's file of who must approve which paths) is generated from the same protected-path list, so the two never drift apart [F9]. Today it names you for every file; that would make every PR wait for you.
- The ruleset requires code-owner review and a fresh approval after the last push [F86].
- Some tier-3 changes cannot be seen by path – a decided card, a gate-tool dependency. A trusted check, `owner-approval`, blocks those until you approve [F11, F71].
- Each tier-3 PR's summary labels every change as **tightens** (adds a rule, screen or test) or **loosens** (removes something, adds a mask or quarantine, changes a limit), using a per-file list [F82].
- A revert of a safety-system change still needs you (decision 30).

**Bootstrap, before the checker exists (M0–M4)** [F85]: nearly every PR is tier 3. Each comes with a negative test ("a PR that edits the workflow cannot pass"), and you approve on that evidence. A fresh session reviews each against its milestone's exit test.

## 9. The agent team

### Roles

| Role | Who | Does | Must not |
|---|---|---|---|
| Lead | One session holding the lead lease [F21] | Picks `ready-for-agent` issues, assigns them and shared areas, acts on blocked PRs within 24 h [F28] | Write feature code |
| Builder | One per clone or worktree | Expect file first, then code and tests; preflight; fixes its own failures | Touch an unclaimed exclusive area; run e2e outside Docker |
| Checker | Fresh session in the checker lane | Writes tests from the spec, audits the expect file and intent mapping | See the author's notes; loosen anything [F6] |
| Fixer | A builder in rotation | Reverted changes and `regression` issues first | Skip filing the issue (decision 11) |
| Integrator | CI, not an agent | Scheduler, merge queue, re-proof, reverts, change feed | Pass a red run |
| Owner | You | Release UAT, every safety-system change, the runbook clicks | Review code |

### Claims

1. `erfana:next-batch` picks issues and predicts files; files map to shared areas through `contract/surfaces.yml`.
2. **A claim is a git ref, created only if it does not exist** [F19]. The agent pushes a unique claim commit (issue, session, area, time) with a "must not exist yet" condition, then reads the ref back to confirm it is its own. v2's plain push did not guarantee this.
3. Claims expire after 4 hours without activity. How liveness is detected is a check-first item [F20].
4. **The lead role is a lease too**, so two sessions can never both act as lead [F21].
5. A trusted check (`claim-check`) fails any PR that touches an exclusive area it does not hold. It reads the issue from the claim commit.
6. Claims are coordination, not security: GitHub rulesets may not protect custom refs (verify). The real control is the trusted `claim-check`.
7. **Claims cover `develop` and `graph` together**, because `graph` later merges into `develop` (decision 33).
8. **No stacked PRs at levels 0–1** [F27]: if an area is held, the agent waits. Stacking returns at level 2 with defined rules.

| Kind of area | Members | Rule |
|---|---|---|
| Exclusive | IPC contract and preload, settings overlay, design tokens, keyboard owner module and keymap [F26] | One open PR at a time |
| Full-suite trigger | Keyboard, focus, clipboard, design tokens | Queue runs the full Windows and macOS suites |
| Ordinary shared | Terminal, file watching, browser | Normal proof |

**Keyboard needs one owner first** [F26]: about 19 global key listeners have no single home, so a path-based claim cannot see them. M5 moves them into one module, and a lint rule bans new window-level key listeners elsewhere.

### Admission and the PR lifecycle [F15, F28, F33]

- Builders open PRs as **drafts** and add a `ready-for-proof` request.
- A **scheduler** (a trusted workflow) admits the oldest ready draft when the proof pair is free, marks it ready for review and starts the proof.
- A required check, `admitted`, fails any non-draft PR the scheduler did not admit.
- The queue order lives in a CI-written ref. (GitHub concurrency groups cancel waiting runs, and runner-label queues give no order or visibility, so neither can be the queue.)
- At levels 0–1 the scheduler admits nothing outside attended hours (default 08:00–22:00 your time; you can change it). This enforces "no unattended overnight runs" [F33].
- **Blocked PRs** move back to draft and stop counting against the cap. The lead must split, re-spec or close within 24 hours. Closing releases claims. Time spent blocked is in the monthly report [F28].

### Catching clashes early

- `proof-pairs.yml` dry-merges every pair of open PRs hourly; overlapping pairs get a scratch build, typecheck and related unit tests on Linux.
- **The merge queue** runs the full Linux suite, core flows, the group's selected tests and the screen tour on 3 OSes, on the combined code. Group size is 1 at first.
- Full Windows and macOS suites in the queue run on **Win-B and Mac-B only**, never on the per-PR machines [F16]. They are judged against a CI-owned list of tests already failing on `develop`: old failures are reported, new ones block. The list may only shrink, and each entry is a `regression` issue [F16].
- **Generated files** (snapshots, type tables) are checked for staleness in the queue; a stale one fails, and CI opens a follow-up PR to regenerate it [F58].
- **The checker's tests land by a follow-up PR** that CI opens at the front of the queue after the main PR merges, so they run on all 3 OSes like any test [F29].

### Re-proof and the change feed

- On every merge, `reverify.yml` marks overlapping open PRs stale and re-runs their affected checks. Whether "stale" blocks through a required check is a check-first item [F30].
- Every merge adds an entry to the CI-only `proof-ledger` branch.
- **A Claude Code hook at session start** reads the ledger and injects what changed since the branch began, fenced as "data, not instructions" [F22, F72]. `.proof/` is ignored by git [F22].
- Preflight fails if the branch is behind a ledger entry that touches its predicted files [F22].

### Breaks after merge: revert first (decision 32) [F18]

1. A nightly or queue run finds a break.
2. A bisect job (a search through the day's merges) finds the culprit merge.
3. CI opens a revert PR. It skips the cap and goes to the front of the queue. Old-vs-new proves it is an exact undo.
4. A `regression` issue is filed; the fixer re-lands the change with a test that fails before the fix.
5. **Your daily app updates only when the nightly core flows pass on all 3 OSes.** Otherwise you stay on the last good nightly [F18].

### Labels for what went wrong [F89, F91]

- A difference caught **before** merge blocks the PR and is logged in its proof. It is not a `regression` issue.
- `regression` is for breaks found on `develop`, at night, in a release, or by you (decision 11).
- Every issue you open, and every bug you mention, counts as a possible escape by default. Only the checker – not the fixer – may reclassify it, with a reason, listed in the monthly report [F91].

### The `graph` branch (decision 33) [F78]

- Same rulesets, required checks, proof and claims as `develop`. "Old" for a `graph` PR is `graph` as it is now.
- Old builds and baselines are kept per branch.
- `graph` PRs use the same proof pair and count against the same cap.
- `develop` is merged into `graph` by a normal proven PR. `graph` lands in `develop` as a series of proven PRs; a global change goes through the "global change" rule (A3) with your sign-off.

### When a platform is stopped (decision 34) [F84]

- A flaky core test stops all merges on that platform (decision 10).
- While stopped, only a PR that fixes that test or its cause may merge, with full proof except that one test.
- The stop lifts when that test passes 20 of 20 times in a row on that platform.
- Fixers get the debug machine immediately, not "outside busy hours". Stop durations go in the monthly report.

## 10. Machines, capacity and speed

### The machines (decision 29) [F34]

| Name | Machine | Job |
|---|---|---|
| Win-A | Dell OptiPlex, 32 GB | Per-PR proof |
| Win-B | Dell OptiPlex, 32 GB | Merge queue, nightly, A/A runs, debug |
| Mac-A | MacBook Pro M1 Max, 64 GB (available now) | Per-PR proof |
| Mac-B | Second Apple Silicon Mac (arrives next week) | Merge queue, nightly, A/A runs, debug |
| Linux | GitHub-hosted | Full suites, mutation, fuzz, verdict |

- Names changed from W1/M1 so they do not clash with milestones M1–M7 or the "M1 Max" chip [F96].
- The Intel MacBooks are not used: Erfana ships arm64-only on macOS.
- **Until Mac-B arrives, Mac-A does both jobs**, and per-PR proof waits behind the queue on macOS [F34].
- Which machines back the 2 existing `homelab-macos` runners is checked in M2.
- macOS virtual machines (up to 2 per Mac) come only after bare-metal runs are measured stable, with their own A/A baselines, because virtual machines draw screens differently [F34].
- **Failover** [F83]: if Win-A is down, Win-B takes per-PR proofs and the queue waits; the same for the Macs.

### Capacity, corrected [F14]

v2 said "about 3 slots". That was wrong: only one Windows and one Mac do per-PR proof, so **one proof runs at a time**.

| Limit | Today | What sets it |
|---|---|---|
| Proofs running at once | 1 | Number of proof pairs (Win-A + Mac-A) |
| Open PRs (not merged, closed or draft) | 3 | Level cap (decision 9), enforced by CI now [F12] |
| Proofs per hour | About 2.5 | About 23 minutes per proof [inferred] |
| Merges per day, ceiling | About 20–30 ordinary PRs | Merge queue on Win-B / Mac-B [inferred] |

- **The 30-minute target only holds without waiting.** If two PRs become ready together, the second waits about 23 minutes, so its ready → verdict is about 53 minutes [inferred]. The p90 rule (decision 24) will show this.
- **Growth past 3 open PRs needs more proof pairs.** With 4 physical machines, the only path is macOS VMs, plus Windows VMs if they prove stable (verify). Level 2's cap of 5 is out of reach until then [F34].

### Time to merge [F99]

| PR kind | PR admitted → merged | Note |
|---|---|---|
| Ordinary | About 45–75 minutes | Proof plus one queue run [inferred] |
| Touches a full-suite trigger | About 1.5–3 hours | Full Windows and macOS suites on Win-B / Mac-B [inferred] |

### Night-time budget for Win-B and Mac-B [F17]

Priority order: revert bisect > merge queue > old builds for new `develop` and `graph` commits > nightly full suites > sabotage > A/A runs > debug.

| Job, per machine | Minutes per night [inferred] |
|---|---|
| Full suite, `develop` | 60–120 |
| Full suite, `graph` (decision 33) | 60–120 |
| Sabotage run (machine part) | About 60 |
| A/A runs, sampled | 30–60 |
| Old builds and sealing | About 5 per new commit |
| **Total** | **About 4–6 hours of an 8–10 hour night** |

This is tight. If `graph` is busy, A/A and sabotage move to alternate nights.

### Keeping the machines up [F50, F75, F83]

- **Provisioning spec per OS**, versioned as safety-system files: runner mode, auto-logon, fixed screen resolution and 100% scaling, power and sleep off, Mac privacy permissions, antivirus exclusions for the workspace, and a probe that proves the desktop is unlocked.
- **Host rules:** runner machines are used for nothing else – no agents, no day-to-day use. The runner user is not an admin and has a strong unique password. Screen lock is replaced by physical security. Disk encryption vs. auto-logon is your call (open decision 3).
- OS updates wait for a weekly maintenance window. Machines power on by themselves after a power cut.
- A health job every 15 minutes checks each runner. How it learns "online" without admin rights is a check-first item [F74].
- A runner down for more than 4 hours files an issue with a one-page procedure for you.

## 11. Autonomy ladder

| Level | Open PR cap | Proofs at once | Merge group | Judge | Unattended overnight | Unlocked by |
|---|---|---|---|---|---|---|
| 0 Now | **3, CI-enforced** [F12] | – | 1 | – | **No** [F12] | Today |
| 1 Guarded | 3 | 1 | 1 | Advisory | No | M0–M4 exit tests passed; features restart (decision 31) |
| 2 Earned | 5 | 2 – needs a second proof pair [F34] | 2–3 | Blocking once qualified (§6) | Up to "proof green" | 4 weeks: 0 escapes on listed flows, flake rate under 2%, p90 ready → verdict under 30 min, catch rates published |
| 3 Trusted | 8 | 3+ | 3 | Blocking | Yes | 3 months at level 2; nightly full suites green on 90% of nights |

- **Flake rate** = share of gating test runs classified flaky on the old or new build, per OS, over 7 days [F65].
- The cap is checked by `scripts/autonomy-report.mjs` from CI data only.

What moves the **whole system** down one level [F32]:

| Trigger | Effect |
|---|---|
| A break on a listed flow reaches you or a release | Down one level for 2 weeks; the fix adds a test and one mechanism |
| Two escapes of any kind in a month | Down one level until the monthly report |
| A check's 7-night catch rate falls more than 10 points below its 30-night baseline | Down one level until 7 nights back at baseline [F43] |
| A flaky core test | That platform stops (decision 10, with the decision 34 exception) |
| p90 ready → verdict over 30 minutes | Cap drops one step for 48 hours |

**Escapes are classified mechanically where possible** [F32]: if a bisect finds a culprit merge within 14 days, it is an escape; if the flow also fails on the last release, it was already there. Unclear cases count as escapes and are listed for you.

### Your time [F73, F85, F90]

| When | What | Time [inferred] |
|---|---|---|
| M0–M2, once | Runbook clicks (section 16) | About 3–5 hours in total |
| M2, once | Setting up 4 machines by hand | About 1–2 hours per machine |
| Build phase (M0–M4) | Approving safety-system PRs on their evidence | About 1.5–3 hours a week |
| Per release | UAT; pushing the signed tag yourself (agents no longer have admin) | 20–40 minutes |
| Later, each week | Safety-system PRs | About 15–40 minutes |
| Monthly | Plain-words report, now with spend: tokens by role and machine hours [F90] | 15–20 minutes |
| When a runner fails | One-page procedure | 10–30 minutes |

v2's "10–20 minutes a week" did not count the build phase or decision 30.

## 12. Build order

There is no calendar (decision 41). Agents work milestone by milestone, without stopping, and a milestone ends only when its exit test passes. The "Weeks" column below is kept only as a rough sense of order and size from the panel draft; it is not a schedule. The real waits are your approvals and GitHub clicks, machine set-up, and CI run time.

### Milestones

| Milestone | Weeks | Contents | Exit test | Check first (decision 35) |
|---|---|---|---|---|
| **M0 Close the outer holes** | 1–2 | Your runbook clicks for M0 [F25, F68, F70]; CI check for the 3-PR cap [F12]; agent host set-up [F24]; Playwright retries 0; unit tests in shards; flake ledger; timing tests to nightly (decision 26); `Claude-Session:` trailer check [F80] | Red-team script as `marcinobel-agent`: direct pushes to `develop`, `graph`, `main` and a `v*` tag are refused; a fake "success" status does not unblock a PR; 10 green Linux e2e runs in a row | F13 |
| **M1 Lock the gate, Linux** | 2–4 | Trust zones and trusted verdict job [F2]; `contract/`; protected-path list and generated CODEOWNERS [F9]; required workflow or fallback [F36]; test integrity; sticky failures [F3]; worker audit, then 8×2 shards [F47]; scheduler and `admitted` check [F15]; preflight; ledger and media branch protection [F72]; workflow hygiene [F81] | A PR that edits the workflow, a test setting or an npm script cannot change its own verdict; Linux proof in 15 minutes or less | F5, F8, F30, F37 |
| **M2 Cross-platform** | 3–6 | Provisioning spec; register and harden the runners; runner groups and fork guard [F70]; sealed old builds [F1]; per-OS coverage maps [F48]; Windows and macOS core e2e; health job; **timings measured**; works with one Mac until Mac-B arrives [F34] | Timings published; fork PR refused on self-hosted runners; a tampered old build is caught | F20, F46, F74, F76 |
| **M3 First full proof loop** | 6–8 | Determinism kit; text observer with noise cleaning and text A/A [F53]; screen tour and capture rule [F51]; expect files; `proof-verdict` check; revert first (decision 32) [F18] | 50 clean A/A runs per screen per OS (or a fallback grade); first PR proven end to end | – |
| **M4 New-feature proof** | 8–10 | Fail-before per OS [F45]; runtime rules with liveness; scoped mutation, calibrated on 10 past PRs [F49]; checker with its own lane [F44]; native input lane [F57] | Fail-before enforced on every acceptance test. **Features restart** (decision 31) | – |
| M5 Team layer | 10–12 | Lease-guarded claims [F19, F21]; keyboard owner [F26]; hotspot refactors; pair checks; re-proof; feed hook [F22] | Cap may rise when a second proof pair exists | – |
| M6 Visual conformance | 11–14 | Card renders, style auditor, vision judge (advisory) | Judge miss rate measured with a confidence bound [F60] | – |
| M7 Depth | 13–16 | Long fuzz, sabotage run, Windows / macOS backfill (decision 28), weekly packaged smoke | Catch rates published | – |

- Features restart when M4's exit test passes (decisions 31 and 41). No time-box: work continues until the exit tests pass [F87, F104].
- Starting values, to be reset from data in M4 [F103]: speed check "new no slower than old by more than 15%, median of 5"; declared screens at most 3 / 6 / 10 for small / medium / large issues.

### Check-first steps (decision 35)

Each concern below was not proven by the panel. It changes nothing until checked.

| # | Concern | Check | When | If the risk is real |
|---|---|---|---|---|
| F13 | Your approval time is underestimated, and approvals become rubber stamps | Count planned tier-3 PRs in M0–M4; time your first 10 approvals | M0 | CI writes a plain-words "what this loosens" card for each PR; approvals batched into two sittings a week |
| F5 | A new push starts a new checker, so an agent can "shop" for a friendlier one | Decide and write down whether `checker.yml` starts a fresh session per push | M1 | Checker tests and objections carry across pushes; at most 3 sessions per PR; code comments stripped from the checker's summary |
| F8 | The checker has no GitHub identity of its own | Confirm the checker reaches the merge decision only as a required check from a trusted job (decision 30 removed its approvals) | M1 | Give the checker its own GitHub App identity |
| F30 | "Stale proof" is only a label an agent could remove | Confirm stale state blocks through a required check on the latest commit, and that a re-run started by `reverify.yml` really re-runs the pinned workflow | M1 | Add a required `proof-fresh` check; the label becomes a copy only |
| F37 | The runner-group limit may not match PR and queue runs, so it refuses good runs or lets bad ones through | Spike on the `qodeca` org: a PR run and a queue run are accepted, a branch-edited copy is refused, wildcards work | M1 | Move the gate workflows to a separate repo (`qodeca/erfana-gate`), called pinned to a fixed commit, and list exact paths in the runner group |
| F46 | Windows and macOS proof cannot fit in 30 minutes with 2 workers and the focus lock | Write a cost model (launch time × tests ÷ workers + screens × 2 builds) and compare with the M2 timings | M2 | One app launch per build for tour and fail-before; selection size set from measured cost; you decide a revised target (proof wins, decision 9) |
| F74 | The health job needs admin rights to see runners | Check whether a job without admin can tell a runner is online | M2 | A small GitHub App with "self-hosted runners: read" only, from a hosted job; a probe that never starts counts as "down" |
| F76 | Debug slots let agents run code on the machines that make trusted builds | Define what a debug slot is: a workflow, a runner registration or a login, and which OS user | M2 | Separate runner registration and OS user for debug, or a throwaway VM; never share a user with the builder |
| F20 | Claim heartbeats cannot work, because sessions have no background timer | Prototype: does a Claude Code hook refresh the claim while a session waits on CI? | M2 | Liveness from the latest push or preflight run; exclusive claims expire after 24 hours at most |

### Will we hit decision 17? [F100]

- Decision 17: within 3 months (by about 12 Mar 2027), a whole month with zero breaks of listed flows.
- Features restart about week 10–11, around 22 Feb 2027 [inferred].
- A clean month **with features flowing** can end late March 2027 at the earliest; April is more likely [inferred].
- A clean month during the pause would be easy but would prove little. Open decision 2 asks which you mean.

## 13. Replay of past breaks

*Predicted, not tested* [F97]. Certain = this plan would have stopped it. Likely = probably.

| Break | Verdict | Why |
|---|---|---|
| #463 Windows terminal paste (`^V`) | Likely once M4 lands [F55, F57] | The paste criterion covers Windows; the native input lane sends a real OS paste. v2's "Windows fuzz" reason is removed – it was cut |
| #465 terminal collapses to zero width | Likely [F56] | Split, resize and divider-drag fuzz commands with a "width above 0" rule; a split layout in the tour |
| #449 terminal Enter timing on Windows | Likely [F55] | Real terminal tests on Windows per PR via impact selection; full queue suite only if a trigger area is touched |
| #117 stuck "Saving…" | Likely | Checker's own tests on the real build; fail-before on each OS |
| #78 blank HTML preview | Certain | Screen-structure text changes; preview is in the tour |
| `448f9de2` Reload from Disk crash | Certain | Crash rule; mutation if the code is unit-testable [F49] |
| `71229156` Ctrl+W / Ctrl+S act on every tab | Certain | "One key press handled once" rule |
| `5ad18b61` tree takes Ctrl+C from dialog text | Likely | Focus fuzz; clipboard rule |
| `5eb694f4` Ctrl+Shift+V pastes twice | Certain | Handler-count and clipboard rules |
| #485 tab reopens after reload | Likely | Reload is a fuzz command |
| #486 `.vale/`, `.codex/` deleted | Likely | The file channel sees deletions |
| #493 / #484 real break merged as "the usual red" | Certain | Retries 0; sticky failures [F3] |
| `317817e3` lockfile pushed straight to `develop` | Certain | Rulesets: no direct push [F25] |
| Two green features broken together | Certain if the clash shows in a checked channel; likely otherwise | Merge queue on combined code; pair checks |
| Silent IPC message change | Certain | Message tap plus shape fingerprint |
| Packaged or native-module break | Likely | Release-candidate and weekly packaged smoke |
| A bug already in `develop` | No, per PR | Backfill in M7, nightly fuzz, your UAT |

## 14. Costs and limits

No budget is set; costs are decided case by case (decision 25). The monthly report shows spend so you have data [F90].

| Item | Per PR [inferred] | Per day at 15 PRs plus nightly [inferred] |
|---|---|---|
| Hosted Linux time | About 2.5 hours (8 shards) | About 40 hours – free for a public repo; the concurrent-job limit must be checked [F47] |
| Windows machine time | About 23 min proof, plus about 15 min in the queue | Near the limit of 2 machines |
| Mac machine time | Same | Same |
| Checker tokens | About 0.3–0.6 million | About 5–9 million |
| Judge tokens | About 0.1 million | About 1.5 million, plus about 2 million for nightly sabotage |
| Power | 4 machines always on | – |

What it will not solve:

- **Bugs already in `develop`.** Old-vs-new cannot see them.
- **A wrong requirement.** The proof proves the wrong thing.
- **PR code that lies in its own output** [F2]. Reduced by cross-checks, not closed.
- **Pixel identity** may not hold for some screens; those fall back to a weaker text grade.
- **Impact selection can miss** on Windows and macOS; the queue and nightly catch it, up to 24 hours late.
- **The checker can be persuaded.** Reduced by the intent audit, not closed [F42].
- **Judge and checker accuracy are unknown.** Published checker precision elsewhere is about 20% (Meta; a different setting – mutation-guided test generation – so a weak comparison [F97]).

Cut from the first version (unchanged from v2): deep pair checks, queue splitting, Windows fuzz per PR, a warm app pool, running both builds at once, self-adjusting masks. **The nightly revert bisect is not queue splitting** and is in M3 [F18].

## 15. From root causes to plan parts [F101]

The study [ai-regression-root-cause.md](ai-regression-root-cause.md) ranked causes A–H.

| Cause | What addresses it | Dropped from the study, and why |
|---|---|---|
| A No required check runs the real app | Linux full suite and Windows / macOS core flows per PR; retries 0; sticky failures | – |
| B Rules are prose | Rulesets, trusted verdict job, CI-enforced cap, hooks | "Must not break" list in `CLAUDE.md`: replaced by `contract/flows.yml` |
| C Tests check assumptions | Fail-before per OS, scoped mutation, checker's own tests, runtime rules | "Test-change approval label": replaced by the test-integrity check and tier 3 |
| D Windows and macOS untested | Self-hosted proof per PR, queue and nightly; native input lane | Hosted Windows runners: decision 5 chose your own machines |
| E Combined features, no keyboard owner | Keyboard owner module, handler-count rule, merge queue, fuzz | – |
| F Agents pick tests | Harness picks; Linux runs all; selection rules can only grow | – |
| G Very large PRs | Expect-file size limits; unfinished mutation blocks | Separate PR-size check: dropped, covered indirectly |
| H Parallel sessions | Lease-guarded claims, pair checks, re-proof, no stacking at levels 0–1 | – |
| Also dropped | – | Different-provider reviewer (decision 13 chose a fresh Claude session); "real library" tests for xterm and friends and feature flags for rewrites – not carried over, can return with a big rewrite |

## 16. Owner action runbook

[F73] Every step here needs your admin rights, so only you can do it, in the browser, from your own device. Steps marked **(verify)** are ones where we are not sure of GitHub's exact menu names or whether your plan has the feature; an agent will confirm them with you before you start. "Repo settings" means <https://github.com/qodeca/erfana/settings>. "Org settings" means <https://github.com/organizations/qodeca/settings>.

### M0 – week 1

1. **Check the GitHub plan** [F36]. Org settings → *Billing and plans*. Note the plan name (Free, Team or Enterprise). Several later steps depend on it. **(verify the menu name)**
2. **Confirm the agent's role.** Repo settings → *Collaborators and teams*. `marcinobel-agent` should show **Write**, not Admin or Maintain.
3. **`develop` ruleset** [F25, F68, F86]. Repo settings → *Rules* → *Rulesets* → *New ruleset* → *New branch ruleset*.
   - Name: `develop – PR and queue only`. Enforcement status: **Active**.
   - Bypass list → *Add bypass* → **Repository admin** (that is you). Do not add the agent account or any app.
   - Target branches → *Add target* → *Include by pattern* → `develop`.
   - Tick **Restrict deletions** and **Block force pushes**.
   - Tick **Require a pull request before merging**: required approvals **0**; tick **Require review from Code Owners**; tick **Require approval of the most recent reviewable push**. **(verify that code-owner review is still enforced with 0 required approvals)**
   - Tick **Require status checks to pass** → *Add checks* → add `Lint`, `Typecheck`, `Unit tests`, `Build`, `Coverage`, `License compliance`, `Secret scan`. For each one, set the source to **GitHub Actions**, not "any source". **(verify the source picker label)**
   - **Require merge queue** is already on in the old branch-protection settings (Settings → Branches). Leave it there; do not set it twice. **(verify they do not conflict)**
   - *Create*.
4. **`graph` ruleset** (decision 33). Same as step 3, with target `graph`. If `graph` has no merge queue yet, tick **Require merge queue** here. **(verify)**
5. **`main` ruleset** [F25, F68]. Same as step 3, with target `main`, but **no merge queue** (your releases land by direct push, which still works because you are the bypass actor). Set the source of all seven checks to **GitHub Actions** – today five of them accept any source.
6. **Release tag ruleset** [F25]. *New ruleset* → *New tag ruleset*. Target pattern `v*`. Tick **Restrict creations**, **Restrict updates**, **Restrict deletions**. Bypass: **Repository admin**. Keep your existing signed-tag rule.
7. **Fork PRs** [F70]. Repo settings → *Actions* → *General* → "Approval for running fork pull request workflows from contributors" → **Require approval for all external contributors**. **(verify the label)**
8. **Default CI permissions** [F81]. Same page → *Workflow permissions* → **Read repository contents and packages permissions**; untick **Allow GitHub Actions to create and approve pull requests**.
9. **Watch the red-team test.** An agent runs a script as `marcinobel-agent` that tries each forbidden push and a fake status. You read the result in its PR (about 5 minutes).

### M1 – weeks 2–4

1. **Required workflow, if your plan has it** [F36]. Org settings → *Repository* → *Rulesets* → *New branch ruleset*. Target repository `erfana`, branches `develop` and `graph`. Add **Require workflows to pass before merging** → `.github/workflows/proof.yml`, ref `refs/heads/develop`. **(verify: the menu path and whether your plan offers it)** If it is missing, tell the agent; the fallback needs no payment (decision 7).
2. **Approve the CODEOWNERS PR** [F9]. One review of a generated file. From now on every safety-system PR waits for your approval (decision 30).
3. **Create the CI app** [F18, F72]. Org settings → *Developer settings* → *GitHub Apps* → *New GitHub App*. Name it `erfana-ci`. Permissions: contents write, pull requests write, issues write; nothing else. Install it on `erfana` only. Its private key goes only into the environment in M1 step 5. **(verify the menu path)** It writes the ledger, opens revert and follow-up PRs, and files issues.
4. **Protect the CI data branches** [F72]. *New branch ruleset* → targets `proof-ledger` and `proof-media` → tick **Restrict updates**, **Restrict deletions**, **Block force pushes** → bypass: the `erfana-ci` app only.
5. **Protected environment for keys** [F44]. Repo settings → *Environments* → *New environment* `analysis` → *Deployment branches and tags* → **Selected branches** → `develop`, `graph`. Add secrets: the model API key and the `erfana-ci` key.
6. **Add new required checks when they go live**: `admitted` and `claim-check` (M1), `proof-verdict` (M3), `owner-approval` (M1). Same place as M0 step 3; source **GitHub Actions**.

### M2 – weeks 3–6

1. **Runner groups** [F36, F70]. Org settings → *Actions* → *Runner groups* → *New runner group*.
    - `erfana-proof` (Win-A, Mac-A) and `erfana-queue` (Win-B, Mac-B).
    - Repository access: **Selected repositories** → `erfana`; tick **Allow public repositories**.
    - Workflow access: **Selected workflows** → the exact proof workflow paths at `refs/heads/develop`, as the agent lists them after the F37 spike.
    - **(verify: whether "Selected workflows" exists on your plan)**
2. **Register the runners.** On each machine, logged in as the runner user: Org settings → *Actions* → *Runners* → *New runner* → pick the OS → run the commands shown. Put each in its group. The agent writes a set-up script from the provisioning spec; you run it as admin on each machine. Set up Mac-B when it arrives.
3. **Disk encryption and auto-logon** as decided in open decision 3.
4. **Confirm each runner machine is used for nothing else** [F75], and tell the agent which machines back the existing `homelab-macos` runners.
5. **Health-check app, only if check F74 says so.** A second app with "self-hosted runners: read" only.

### Ongoing

- Approve every safety-system PR (decision 30), using the "try to break it" evidence in it.
- Push release tags yourself: agents can no longer create `v*` tags.
- Renew or drop expiring masks and fallbacks when asked [F88].
- When a runner is down for 4 hours: follow the one-page procedure in its issue.

## 17. Findings table

Applied = in this plan. Check first = decision 35 step in section 12. Needs decision = section 19. Role disagreements and the chosen fix are noted.

| # | Severity | Ruling | What was done |
|---|---|---|---|
| 1 | critical | confirmed | Applied: sealed old builds from a trusted job, separate builder user, digest check, runner wipe, sabotage case (§7) |
| 2 | critical | confirmed | Applied. Roles disagreed: direct tool calls (2) vs full trust-zone split (80). Both applied; the split is the main fix, because PR code in the same job could rewrite the gate (§5, §7) |
| 3 | high | confirmed | Applied: failures stick to code content; attempts shown |
| 4 | high | confirmed | Applied: flakes classified on old and new build |
| 5 | high | not proven | Check first (M1) |
| 6 | high | confirmed | Applied: checker only tightens; quarantine is a CI rule for old flakes; blind second checker for equivalent mutants; narrowing to you |
| 7 | high | confirmed | Applied via decision 30: you approve every safety-system change |
| 8 | high | not proven | Check first (M1) |
| 9 | high | confirmed | Applied: one protected-path list, CODEOWNERS generated from it. Roles disagreed on scope: runner configs added, but not all of `package.json`, because the gate no longer runs npm scripts |
| 10 | high | confirmed | Applied: spec criteria tier 1 with a different checker; narrowing to you. Roles disagreed (tier 1 / tier 2 / own tier): tier 1 chosen – tier 2's extra fuzz proves nothing about text |
| 11 | high | confirmed | Applied: decided cards tier 3 via `owner-approval` |
| 12 | high | confirmed | Applied: cap 3 enforced by CI now; no overnight runs at level 0. Roles disagreed (enforce vs note): enforcement chosen. Declined part: one batch approval per milestone – decision 30 needs each change approved |
| 13 | medium | not proven | Check first (M0) |
| 14 | high | confirmed | Applied: two limits; corrected throughput (§10) |
| 15 | high | confirmed | Applied: drafts + scheduler + `admitted` check. Roles disagreed: scheduler chosen over runner-label queuing, which has no order or visibility |
| 16 | high | confirmed | Applied: queue full suites on Win-B / Mac-B only, judged against a shrinking known-failures list (both roles' fixes) |
| 17 | medium | confirmed | Applied: night budget and priority order; sampled A/A |
| 18 | high | confirmed | Applied via decision 32: revert first; daily app updates only on green nights |
| 19 | high | confirmed | Applied: "must not exist" push plus read-back |
| 20 | medium | not proven | Check first (M2) |
| 21 | medium | confirmed | Applied: lead lease |
| 22 | medium | confirmed | Applied: session-start hook; `.proof/` ignored; preflight check |
| 23 | low | rejected | Not applied (§18) |
| 24 | high | confirmed | Applied: agent host. Declined part: "no workflow permission" – agents must build CI; server-side rules protect it |
| 25 | critical | confirmed | Applied: rulesets on `develop`, `graph`, `main`, `v*` tags; red-team test. Roles each saw one branch; all covered |
| 26 | medium | confirmed | Applied: keyboard owner module and lint rule (M5) |
| 27 | medium | confirmed | Applied: no stacking at levels 0–1 |
| 28 | medium | confirmed | Applied: blocked-PR lifecycle |
| 29 | medium | confirmed | Applied: CI follow-up PR at the front of the queue |
| 30 | medium | not proven | Check first (M1) |
| 31 | medium | confirmed | Applied: expect file in first commit; late entries flagged |
| 32 | medium | confirmed | Applied: system-wide level; mechanical escape rules |
| 33 | medium | confirmed | Applied: scheduler respects attended hours |
| 34 | medium | confirmed | Applied: decision 29 machines, one-Mac start, VM path. Roles disagreed (plan vs decisions file): plan changed; the decisions file is outside this task |
| 35 | medium | confirmed | Applied: old = `develop` now, new = test merge. Roles disagreed: chosen because it tests the code that would land and reuses one sealed old build |
| 36 | high | confirmed | Applied: plan check in M0, proof in M1, fallback |
| 37 | high | not proven | Check first (M1 spike). Roles disagreed (separate repo vs spike): spike first, separate repo if real |
| 38 | medium | rejected | Not applied (§18) |
| 39 | medium | confirmed | Applied: agent-instruction docs tier 3 |
| 40 | low | confirmed | Applied: plugin pinned; updates tier 3 |
| 41 | medium | confirmed | Applied: hole 1 "partly closed" |
| 42 | medium | confirmed | Applied: intent audit defined |
| 43 | low | confirmed | Applied: catch-rate drop rule |
| 44 | high | confirmed | Applied: checker lane split from PR code |
| 45 | high | confirmed | Applied: timeout counts as "feature absent"; crash does not |
| 46 | high | not proven | Check first (M2) |
| 47 | high | confirmed | Applied: 8×2 shards; raise workers after audit |
| 48 | high | confirmed | Applied: per-OS coverage maps by changed lines |
| 49 | high | confirmed | Applied: blocking mutation only for unit-testable code; calibration first |
| 50 | medium | confirmed | Applied: provisioning spec |
| 51 | medium | confirmed | Applied: capture rule; build-to-build A/A |
| 52 | medium | rejected | Not applied (§18) |
| 53 | high | confirmed | Applied: noise cleaning; text A/A; gate only stable channels |
| 54 | medium | confirmed | Applied: fuzz failures replayed on old build (A1) |
| 55 | medium | confirmed | Applied: #463 and #449 re-graded |
| 56 | medium | confirmed | Applied: split, resize, divider commands |
| 57 | medium | confirmed | Applied: native input lane in M4 |
| 58 | medium | confirmed | Applied: staleness check plus follow-up PR |
| 59 | medium | confirmed | Applied: auditor scope narrowed |
| 60 | medium | confirmed | Applied: confidence bound, varied corpus, false-alarm rate |
| 61 | medium | confirmed | Applied: "acceptance tests", plus characterization tests (A1) |
| 62 | medium | confirmed | Applied: hook versions must match |
| 63 | low | rejected | Not applied (§18) |
| 64 | low | rejected | Not applied (§18); the narrow gap left (baseline screenshots) is closed under F9 |
| 65 | low | confirmed | Applied: flake-rate definition |
| 66 | low | confirmed | Applied: checker tests run on Windows / macOS when the criterion names them |
| 67 | medium | confirmed | Applied: "about 840–860" |
| 68 | critical | confirmed | Applied: checks bound to GitHub Actions on all three branches; fake-status test |
| 69 | high | confirmed | Applied: `proof-verdict` decides; the comment is a copy |
| 70 | high | confirmed | Applied: fork guard, approval setting, test |
| 71 | medium | confirmed | Applied in part: gate-tool updates tier 3; others tier 2 with review and no install scripts. Declined: all dev dependencies tier 3 – would send every routine update to you |
| 72 | medium | confirmed | Applied: app-only writes; data fence |
| 73 | high | confirmed | Applied: section 16 |
| 74 | medium | not proven | Check first (M2) |
| 75 | medium | confirmed | Applied: host rules; encryption is open decision 3 |
| 76 | medium | not proven | Check first (M2) |
| 77 | medium | confirmed | Applied: `ready-for-agent`; fenced text; no write tools for checker and judge |
| 78 | high | confirmed | Applied via decision 33 |
| 79 | low | confirmed | Applied: deny rules are a second layer |
| 80 | low | confirmed | Applied: required `Claude-Session:` trailer |
| 81 | low | confirmed | Applied: workflow hygiene (A1) |
| 82 | high | confirmed | Applied in reduced form: all go to you (decision 30); per-file list labels "tightens" or "loosens" |
| 83 | high | confirmed | Applied: failover, power, updates, down procedure |
| 84 | high | confirmed | Applied via decision 34; 20-of-20 rule; debug priority |
| 85 | high | confirmed | Applied: bootstrap trust model |
| 86 | medium | confirmed | Applied: code-owner review in rulesets |
| 87 | high | confirmed | Applied via decision 31; time-box is open decision 6 |
| 88 | medium | confirmed | Applied: renewal notice; text-only grade on expiry |
| 89 | medium | confirmed | Applied: `regression` only after merge |
| 90 | medium | confirmed | Applied: spend in monthly report; alert level is open decision 5 |
| 91 | low | confirmed | Applied: possible escapes by default |
| 92 | high | confirmed | Applied: holes close across M0–M4 |
| 93 | medium | confirmed | Applied: no pointers to answered questions |
| 94 | medium | rejected | Not applied (§18) |
| 95 | medium | confirmed | Needs decision (open decision 1) |
| 96 | medium | confirmed | Applied: glossary; machine names |
| 97 | medium | confirmed | Applied: measured / inferred tags |
| 98 | medium | confirmed | Applied: "ready" defined |
| 99 | medium | confirmed | Applied: time-to-merge table |
| 100 | medium | confirmed | Needs decision (open decision 2) |
| 101 | medium | confirmed | Applied: section 15 |
| 102 | low | confirmed | Applied: five unknowns (A5) |
| 103 | low | confirmed | Applied: starting values |
| 104 | low | confirmed | Applied: M7 has an end |
| 105 | low | confirmed | Applied in part: bottom line leads, owner actions in one place, v1 history dropped; the requested section order kept |
| 106 | low | confirmed | Declined here: it edits the study file, outside this one-file task. Recommended follow-up: a status note at the top of the study |

**Totals:** applied 88, needs decision 2, declined 1, check first 9, rejected 6 – 106 in all.

## 18. Rejected findings

The finding verifier ruled these against the plan text.

| # | Finding | Reason |
|---|---|---|
| 23 | The change feed covers only merged work, not work in progress | (Reason inferred from the verifier's evidence.) Claims, "contract first" PRs and `claim-check` already make in-progress work on exclusive areas visible before it merges |
| 38 | Fixers cannot reproduce Windows-only bugs under the Docker rule | The plan already gives fixers debug time on real Windows and Mac machines; "agents will route around the rule" is a prediction, not shown |
| 52 | The 50-run A/A ramp clashes with M3 | (Reason inferred from the verifier's evidence.) At 5 runs a night, 50 runs take about 10 nights, which fits the M3 window; the schedule does not conflict as stated |
| 63 | The Playwright clock does not control main-process timers | The repo already routes main-process time through `src/shared/clock.ts`, `mainClock.ts` and `clockHook.ts` |
| 64 | The fate of the existing visual test project is unstated | The plan says stored screenshots stay as the release-only check. The narrow gap left – the baseline folder was not protected – is fixed under F9 |
| 94 | Decisions taken by Claude are shown as yours | The plan and decisions file already label each one "recommended option, taken by Claude; the owner can change it" |

## 19. Open decisions

**All six were answered on 13 Dec 2026** and are recorded as decisions 36–41 in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md): 1 – the vision judge only gives advice until it is measured (decision 39); 2 – no success date (38); 3 – no disk encryption, the test user logs in automatically (40); 4 – approvals as they arrive (36); 5 – no spend alert (37); 6 – no time-box, no calendar (41). The original questions, for reference:

| # | Decision | Options | Why it matters |
|---|---|---|---|
| 1 | May the vision judge stay **advisory** until its miss rate is measured (about week 14)? [F95] | **Yes, advisory until measured (recommended)** – a judge that has not been measured would block good work or pass bad work / block from day one | Decision 19 says changed screens are judged by a vision model but not when it may block. Until then, only the style auditor and your UAT check how changed screens look |
| 2 | Which month counts for decision 17's "a whole month with zero breaks"? [F100] | **A month after features restart, target ending by 30 Apr 2027 (recommended)** – a clean month with features is the real test / keep 12 Mar 2027 and allow a month during the pause | Features restart about 22 Feb 2027, so the original date can only be met by a month with no feature work |
| 3 | Runner machines: disk encryption with auto-logon? [F75, F83] | **Encryption on, runner user logs on automatically, machines kept physically secure (recommended)** / encryption off for simpler restarts / encryption on with manual unlock after every reboot | GUI tests need a logged-in desktop; encryption protects the machines if stolen; manual unlock means a reboot stops proofs until you unlock it |
| 4 | How do you want to approve safety-system PRs during the build phase? (decision 30) [F85] | **Two fixed sittings a week, PRs waiting in a labelled list (recommended)** / as they arrive / once a week | About 40–70 such PRs in M0–M4 [inferred]; fixed sittings keep agents moving without interrupting you |
| 5 | Spend alert level, without setting a budget (decision 25) [F90] | **An alert when weekly model tokens exceed 60 million or machine hours exceed 150 (recommended starting values)** / no alert, only the monthly report | "Case by case" needs a trigger; the numbers are about twice the inferred normal week |
| 6 | Time-box for the feature pause [F87] | **If M4 is not done by week 13 (about 15 Mar 2027), you choose then: extend, interim gate, or resume (recommended)** / no time-box | Decision 31 ties restart to M4; a time-box stops an open-ended pause |

## Appendix A: technical design

For engineers and agents. Paths marked "new" do not exist yet.

### A1. Jobs and trust zones [F1, F2, F44, F69, F81]

| Zone | Jobs | Runs | Rights |
|---|---|---|---|
| U – untrusted | Build and test PR code: e2e shards, unit shards, A/B tour, fail-before, checker-written tests, mutation, fuzz | PR test-merge code, on hosted Linux and as an unprivileged OS user on self-hosted runners | `permissions: contents: read`; `persist-credentials: false`; no secrets; no `id-token`; `npm ci --ignore-scripts`, then rebuild only allow-listed native modules (node-pty, electron) [F71]; uploads raw data only |
| K – keyed | Checker session, vision judge | Model calls only; never executes PR code | Model API key from the `analysis` environment; reads artifacts by digest; no write tools; no network beyond the model API [F44, F77] |
| T – trusted | Verdict, sealing, comment, scheduler, reverify, revert, ledger | `develop` code only, on GitHub-hosted runners | Validates every artifact against a schema; recomputes all comparisons; sets `proof-verdict`; seals with `actions/attest-build-provenance`; verifies seals with `gh attestation verify` [F69] |
| B – builder | Old-build production | `develop` code only, separate OS user on Win-B / Mac-B (or GitHub-hosted, if M2 shows matching output) | Writes the cache directory that U cannot write; seals each build keyed by `develop` / `graph` SHA [F1] |

- Test tools are called directly with configs from `_gate/` (the `develop` checkout), for example `npx playwright test --config _gate/e2e/proof/playwright.proof.config.ts`; never `npm run` [F2].
- Every self-hosted job has `if: github.event.pull_request.head.repo.full_name == github.repository`; merge groups containing fork PRs are refused [F70].
- Self-hosted runners wipe workspace, temp, writable caches and leftover processes after every U job [F1].
- Workflow hygiene: actions pinned by SHA; job-level least permissions; no `pull_request_target`, and no `workflow_run` that checks out PR code in a privileged job; `zizmor` and `actionlint` in the required `Lint` job; bypass actors listed per ruleset, and no agent-reachable identity among them [F81].
- Sticky failures: results keyed by git tree hash; a gating failure on tree T binds any later run on T; `github.run_attempt > 1` carries earlier failures forward [F3].

### A2. Protected-path list (tier 3) [F2, F9, F11, F39, F62, F64, F71]

One file, `contract/protected-paths.yml` (new), feeds `risk-tier.mjs`, the generated `.github/CODEOWNERS`, and `owner-approval`:

- `.github/**`, `contract/**`, `scripts/proof/**`, `e2e/proof/**`, `e2e/fixtures/**`, `e2e/screenshots/**`
- `playwright*.config.ts`, `vitest*.config.*`, `stryker*.config.*`, `.gitleaksignore`
- `src/shared/testing/**`, the IPC tap in `src/main/ipc/registry.ts`
- `.claude/**`, every `**/CLAUDE.md`, `AGENTS.md`, `SDLC.md`, `CODE_REVIEW.md`, `docs/claude-code/**`, `docs/testing/ai-agent-operating-model*.md`, skill files, hooks
- Runner set-up and provisioning scripts, `build/**`, `electron-builder.yml`, release config
- Not by path (detected by `owner-approval`): any diff to a design card with `status="decided"` or a change to that status; dependency changes to Playwright, Vitest, Stryker, fast-check, electron, electron-builder; plugin version pin
- Loosening keys, always labelled "loosens": `masks.yml`, `quarantine.yml`, any `allow` / `exclude` / `skip` key, any new or changed workflow [F82]

### A3. Components (changes from v2 only)

| # | Component | Change |
|---|---|---|
| K0 | `contract/` | Every change is tier 3 and needs you (decision 30) [F7] |
| K1 | Gate | Trust zones (A1); required workflow if the plan allows, else fallback: a check from the trusted zone that verifies `job_workflow_ref` of each reporting run [F36] |
| K2 | Test integrity | Also flags `testIgnore`, `grep`, project and config edits; expect entries added after preflight showed the same diff [F2, F31] |
| K4 | Old-build cache | Builder zone, sealed, digest-checked before use; key per branch (`develop`, `graph`) [F1, D33] |
| K5 | Text observer | Order compared only within a channel; terminal output reduced to final buffer text; file-watcher events reduced to a final file-state digest; screen structure captured at a fixture hook after the test body; channels gate only after passing text A/A [F53] |
| K6 | A/B tour | Capture after `document.fonts.ready` plus 2 animation frames; capture method and graphics mode recorded; one app launch per build for tour and fail-before [F51, F46] |
| K8 | Runtime rules | Instrumentation hashed; base and head must match, else "hook change" mode [F62] |
| K9 | Impact selector | Per-OS coverage maps from nightly full suites (main-process `NODE_V8_COVERAGE` plus renderer coverage over CDP); selection by changed line ranges; uncovered changed lines run the whole surface on that OS [F48] |
| K10 | Fail-before | Old build may fail by assertion error or locator / action timeout ("feature absent"); crash or launch failure is not accepted; outcome assertions use `expect.soft`; outcome proven also by mutation or by "remove the outcome line, the test must notice". `kind: characterization` tests pass on both builds and are mutation-checked [F45, F61] |
| K11 | Mutation | Blocking only for globs in `contract/` (pure logic, `src/shared`, services); NoCoverage reported apart from Survived; incremental file only in the CI cache; calibrated on 10 past PRs; equivalent mutant needs a second blind checker [F49, F6] |
| K12 | Checker | Zone K; tests run in zone U, on Windows / macOS when the criterion names them; land via CI follow-up PR [F29, F44, F66]; intent audit: each changed function mapped to a criterion [F42] |
| K14 | Style auditor | App CSS only; Monaco and xterm skipped; card exceptions and `deviates:` markers honoured; colour and radius block, spacing and type reported [F59] |
| K15 | Vision judge | Gate on the Clopper-Pearson 95% upper bound below 5%; varied, versioned defect corpus including real escapes; false-alarm rate measured [F60] |
| K16 | Fuzz | Commands add `resize window`, `split pane`, `drag divider to minimum`; rule "terminal width above 0"; failures replayed on the old build – both fail = existing bug, filed, not blocking; a shrunk case becomes a test only if it fails 10 of 10 on head and passes 10 of 10 on base after the fix [F54, F56] |
| K17 | Flake ledger | Re-run N times on old and new build: old N/N pass and new mixed = new race (block, no quarantine); both mixed = existing flake; quarantine is a CI rule for existing flakes only (max 8, 14 days) [F4, F6] |
| K18 | Sabotage | Adds "tamper with old build", "re-run after red", "plausible but wrong criterion link" [F1, F3, F42] |
| K19 | Proof record | `proof-verdict` check-run output is the record; comment is a copy [F69] |
| K22 | Native input lane (new) | `@os-input` tests drive real OS input (SendInput / CGEvent via a tool such as nut.js) for core copy, cut, paste; Accessibility grant in provisioning; serialised under the focus lock [F57] |
| K23 | Scheduler (new) | Draft → admitted by a trusted workflow when the proof pair is free and inside attended hours; `admitted` required check; order in a CI-written ref [F15, F33] |
| K24 | Revert bot (new) | Nightly bisect over merges since the last green night; `erfana-ci` opens the revert PR, front of queue, skips cap [F18] |

### A4. Team layer (changes from v2 only)

| Mechanism | Implementation |
|---|---|
| Claims | `git push --force-with-lease=refs/claims/<x>: origin <claim-commit>:refs/claims/<x>` (empty expected value = must not exist); read back and compare; the same guard for refresh, takeover and release; `claim-check` reads the issue ID from the claim commit [F19] |
| Lead | `refs/claims/role-lead`, same rules; only the holder writes assignments and queue order [F21] |
| Feed | `SessionStart` hook in `.claude/settings.json` (tier 3) fetches `proof-ledger` and injects the delta as quoted data; `.proof/` in `.gitignore` [F22] |
| Cap | Open PRs (not draft, not merged, not closed) by `marcinobel-agent` ≤ level cap; proofs at once ≤ proof pairs; v2's `× 1.5` formula removed [F14] |
| Issues | Only issues authored by you or the agent account, or labelled `ready-for-agent` by you [F77] |

### A5. Expect file and flake policy (changes from v2 only)

- The expect file is committed in the branch's first commit, before code [F31].
- A pre-merge mismatch blocks and is logged in the proof; it is not a `regression` issue [F89].
- Starting limits: declared screens ≤ 3 / 6 / 10 for S / M / L issues; timing check "new no slower than old by more than 15%, median of 5" – both reset from data in M4 [F103].
- **Five unknowns are measured before they gate** [F102]: Windows and macOS durations, pixel stability, text-channel stability [F53], judge miss rate, impact-selector misses. Checker precision is published but does not gate.

### A6. Repo facts checked

- *Measured* (read in the repo, 12 Dec 2026): `playwright.config.ts` has `retries: process.env.CI ? 2 : 0` and caps workers at 2 [F47]; `.github/CODEOWNERS` is `* @marcinobel`; `develop` has a merge queue and seven required checks, without `enforce_admins` (docs/ci.md); five of `main`'s seven checks accept any source (docs/build/release.md) [F68]; `e2e-linux.yml` runs on `pull_request` only.
- *Facts given by you since v2:* `marcinobel-agent` has Write on `qodeca/erfana`; your admin login is off the agents' machine; 4 physical test machines; arm64-only macOS build.

## Sources

Project documents:

- [ai-agent-operating-model.md](ai-agent-operating-model.md) – v2, the plan this file improves
- [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md) – owner decisions 1–35
- [ai-regression-root-cause.md](ai-regression-root-cause.md) – root causes A–H
- [docs/ci.md](../ci.md), [docs/build/release.md](../build/release.md), [docs/design-system/README.md](../design-system/README.md)
- Panel review of PR #505: 172 raw findings merged into 106, each verified (session scratch files, not in the repo)

External (carried over from v2):

- <https://code.claude.com/docs/en/best-practices>
- <https://code.claude.com/docs/en/hooks-guide>
- <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets>
- <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue>
- <https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/managing-access-to-self-hosted-runners-using-groups>
- <https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions>
- <https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations>
- <https://git-scm.com/docs/git-push>
- <https://playwright.dev/docs/clock>
- <https://fast-check.dev/docs/advanced/model-based-testing/>
- <https://stryker-mutator.io/docs/stryker-js/incremental/>
- <https://engineering.fb.com/2025/09/30/security/llms-are-the-key-to-mutation-testing-and-better-compliance/>
- <https://metr.org/blog/2025-06-05-recent-reward-hacking>
- <https://argos-ci.com/blog/playwright-visual-regression-testing-ci>

**Source caveats:** no source measures regression rates for agent-written PRs. The old-vs-new same-machine design with an expect file is this plan's own and is unproven until M3. All timings, costs and owner-time figures are inferred until M2 publishes measurements. The rulesets docs link was added for the runbook and not re-read for this draft; the runbook's **(verify)** marks stand.
