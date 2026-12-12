# Operating model v2: a team of AI agents that proves its work

This is version 2 of the plan for how Claude Code agents build Erfana without breaking what works and without shipping buggy new features. It follows the owner decisions locked on 8–12 Dec 2026 in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md). Where this plan and that file disagree, that file wins. The root causes it answers are in [ai-regression-root-cause.md](ai-regression-root-cause.md).

Version 1 was built around a small owner look at risky changes. Version 2 removes that look (decision 14). Instead it puts a **verification system** at the centre: a set of machine checks that the agent who wrote the change can neither edit nor steer. It also covers a **team of many agents** working at the same time (decision 20).

## 1. Bottom line

- **Nothing merges on an agent's word.** A change merges only after checks the author agent cannot edit have produced evidence, on Linux, Windows and macOS, and a fresh "checker" agent has tested it from the spec alone.
- **The main trick is "old versus new on the same machine".** Every change is run twice, back to back: once as `develop` is today, once with the change. Any difference the change did not declare up front is a regression and blocks the merge. No stored picture can be quietly edited to hide a bug.
- **New features must prove they work, not just that they run.** Every new test must fail on the old build and pass on the new one, on every operating system the feature claims to support.
- **You do no code reviews.** You test new features once per release (UAT) and approve changes to the safety system itself. Everything else is machine-proven.
- **Many agents can work at once; only a few PRs (pull requests – proposed changes) are open at once.** Agents work freely on their own branches. Open PRs are capped by how many free test slots the 2 Windows and 2 Mac machines have – about 3 today, matching decision 9. The cap grows with proven reliability and more machines.
- **Three unknowns are measured before they gate anything:** how long Windows and macOS test runs take, whether those machines draw the same screen pixel-identically every time, and how often the vision judge misses a defect.
- **First 7 weeks: build the loop, pause features (decision 3).** Week 1 closes four holes that today let an agent get round every check, starting with a separate agent account without admin rights.

## 2. What changed since v1 and why

| Area | v1 | v2 | Why |
|---|---|---|---|
| Owner role | 2-minute look at risky (tier 2) PRs at first | No reviews except release UAT and safety-system changes | Decision 14 |
| Platforms before merge | Linux and Windows; macOS at release only | Linux, Windows **and macOS** on every PR | Decision 4: macOS matters as much as Windows |
| Test machines | Hosted Windows, owner's PC nightly | 2 self-hosted Windows, 2 self-hosted Macs, hosted Linux | Decision 5 |
| Regression proof | Core tests plus stored screenshots | Old versus new build on the same machine; stored screenshots only at release | A PR could edit a stored screenshot to match a bug |
| New-feature proof | "Fails before, passes after" for bugfixes only | For every acceptance test, on every OS it claims, checked on an outcome, not just "it is visible" | Decision 1: no bugs in new features either |
| Checker | Advisory, tier 2 only | A fresh Claude session on every code PR; writes its own tests from the spec | Decision 13 |
| Visual proof | A few screenshots | Untouched screens pixel-identical; changed screens checked against design-system cards by a style auditor and a vision judge | Decision 19 |
| Speed | About 35–45 minutes | Target: proof comment within 30 minutes of the PR opening | Decision 19 |
| Flaky tests | Quarantine allowed for core tests with owner label | A flaky core test stops all merges on that platform | Decision 10 |
| Agents | One or a few sessions | A team: lead, builders, checker, fixer; claims, collision rules, a merge queue that scales | Decision 20 |
| AI judge | Dropped as a gate | Kept, but advisory until its miss rate is measured below 5% | Decision 19, with honesty about judges that trust confident wording |
| Mutation testing | Later, nightly, advisory | Per PR on changed lines; untested mutants block | Catches tests that run the code but check nothing |

Kept from v1: the five layers (define, constrain, verify, enforce, learn), the risk tiers worked out from file paths, the autonomy ladder that moves up and down by numbers, the single proof comment, the listener ratchet, the nightly `develop` build as your daily app, and "every escape changes a mechanism".

A red-team review of the draft found holes that would have let an agent get around the gate. All of its fixes are applied here; the main ones are in section 6.

## 3. How one change gets proven (your view)

### The flow

```mermaid
flowchart TD
  L[Lead agent: picks issue,<br/>claims its code areas] --> S{Spec has<br/>acceptance criteria?}
  S -->|no| SP[Spec PR merges first:<br/>criteria and platforms]
  SP --> B
  S -->|yes| B[Builder agent: own clone,<br/>code + tests + expect file]
  B --> PF[Preflight on every push:<br/>build, lint, related tests,<br/>test-integrity]
  PF --> AD{Free Windows and<br/>Mac proof slot?}
  AD -->|wait| AD
  AD -->|yes| PR[PR opens – 30-minute clock starts]
  PR --> LX[Linux: whole suite,<br/>mutation, fuzz]
  PR --> WM[Windows + macOS: core flows,<br/>affected tests, old-vs-new tour]
  PR --> CK[Checker: fresh session,<br/>own tests from the spec]
  LX --> EX[Explain every difference<br/>against the expect file]
  WM --> EX
  CK --> EX
  EX --> C[Proof comment, signed and<br/>bound to the exact commit]
  C -->|all green| MQ[Merge queue: change + current develop,<br/>tested together on 3 OSes]
  C -->|red| B
  MQ -->|green| D[develop – nightly build is your daily app]
  MQ -->|red| B
  D --> R[Release: your UAT of new features]
  D --> N[Nightly: full suites, sabotage run,<br/>long fuzz]
  N -->|break found| RG[regression issue filed,<br/>fixer agent takes it first]
```

### What you see

One comment per PR, written only by CI (GitHub's automated checks), signed and tied to the exact commit. At the top: PASS or FAIL, the risk tier, and one line per operating system, for example:

- "Linux: 860 of 860 tests, 0 unexplained differences."
- "Windows: selected 118 of 860 tests plus 20 core flows. Screens: 41 checked, 38 identical, 3 declared, 0 unexplained, 0 masked."
- "macOS: same."

Below that: for each changed screen, the old screen, the new screen, the difference and the design-system card it should match; the checker's verdict; the mutation result; links to recordings. You never have to read it. It exists so that anyone – you, an agent, an auditor – can see why a merge happened.

### Minute by minute

Clock: PR opened → proof comment ready (decision 19). "W" and "M" are one Windows and one Mac machine. "X" is the analysis lane, where the checker and judge run.

| Minute | Linux (hosted) | Windows (W1) | macOS (M1) | Checker and judge (X) |
|---|---|---|---|---|
| 0–1 | Reuse preflight results for the same commit | Job starts; old build already on disk | Same | Checker reads issue, spec and diff |
| 1–4 | Build new version (0 s if cached, about 50 s if not); load the locked gate from `develop`; partial comment | Build new version (about 1 min) | Same | Checker writes 3–8 tests |
| 4–13 | Whole e2e suite (end-to-end tests that drive the real app) in 4 shards; unit tests in shards; text comparison | 20 core flows plus affected tests (cap about 120), with runtime rule checks on | Same | – |
| 4–14 | Mutation testing on changed lines; fuzzing if a shared area is touched | – | – | – |
| 13–19 | Fail-before check on the old build; Linux screen tour | Fail-before and pass-after on Windows; screen tour, old then new | Same on macOS | Checker's tests run on the CI build |
| 19–22 | Style audit of changed screens | Style audit; upload; **slot freed at about 22 min** | Same | – |
| 20–26 | – | – | – | Vision judge on changed screens; checker verdict |
| 26–29 | Explain every difference; sign and post the comment | – | – | – |
| 29–30 | Buffer | | | |

Honest status:

- The Linux figures are worked out from measured test time (61 test-minutes). They are inferred, not run.
- The Windows and macOS figures are **not measured yet**. Milestone M2 measures them before the 30 minutes is promised.
- If a run takes longer, it still finishes. Proof wins over speed (decision 9). The overrun is logged as a speed defect in the monthly report.
- Two clocks are reported: **opened → proof** (decision 19) and **ready → proof**, which includes waiting for a free slot. See open question 4.

## 4. The verification system

Each part below says what it catches, where it runs and how long it takes. Full build detail is in the appendix.

| Part | In plain words | Catches | Runs on | Time per PR |
|---|---|---|---|---|
| Locked rulebook (`contract/`) | The list of core flows, shared areas, screens to check and rules – read by every check | Agents redefining "correct" | Read by all | – |
| Gate from `develop` | Checks run from `develop`'s copy, not the PR's copy | A PR editing the check that judges it | All | Seconds |
| Test-integrity check | Compares tests before and after | Deleted tests, `.skip`, fewer assertions, more retries, longer timeouts | Linux | Under 1 min |
| Determinism kit | Fixed clock, fixed random numbers, one font, no animations | Noise that would hide or fake differences | All | – |
| Text observer | After every test, records the screen's structure as text (the accessibility tree – what a screen reader sees), the messages between app parts (IPC) and the files written | Silent changes anywhere in 860 tests, cheaply | Linux, every test | Inside the e2e run |
| Old-vs-new screen tour | About 40 chosen screens, captured on the old build then the new build, same machine | Visual and structural regressions on each OS | All 3 OSes | About 6 min |
| Expect file | The author's list of intended differences, written before proof | Lets intended changes through; everything else blocks | Linux | Seconds |
| Runtime rule checks (invariants – rules that must always hold) | Inside test builds: one key press handled twice, focus lost to nowhere, clipboard used outside its one gateway, messages with the wrong shape, crashes | Whole classes of keyboard, clipboard and IPC bugs that no test asks about | All | Inside the runs |
| Impact selector | Picks which tests a change can affect, from the code's import graph and coverage data | Keeps Windows and macOS runs inside 30 minutes | Windows, macOS | Seconds |
| Fail-before / pass-after | Each acceptance test must fail on the old build (on a real outcome) and pass on the new one | Tests that do not test the change; "works on macOS, never on Windows" | All, per the criterion's platform list | Inside the runs |
| Mutation testing | Deliberately breaks changed lines; tests must notice | Tests that run code but check nothing | Linux | Up to 10 min |
| Checker agent | Fresh Claude session; sees the issue, spec, diff and build, never the author's notes; writes its own tests | The author misreading the spec | Analysis lane | About 20 min, in parallel |
| Card renders | The design-system cards drawn as reference pictures per OS | Gives the judge a correct reference | Nightly and when a card changes | – |
| Style auditor | Every colour, spacing, font size and corner in changed screens must come from a design token | Hardcoded values, rounded corners | All | About 2 min |
| Vision judge | An AI model compares changed screens to the card and the spec, 3 times, with a planted defect it must spot | Layouts that are "valid" but wrong | Analysis lane | About 5 min |
| Fuzz model (property-based testing – random command sequences checked against rules) | Random sequences of keys, clicks, paste, reload, project switch, window close | Event-order bugs nobody imagined | Linux per PR (5 min) when a shared area is touched; long runs nightly | Up to 5 min |
| Flake ledger | Records every test that fails then passes | Unreliable tests | All | – |
| Sabotage run | Nightly, plants known bugs and checks which parts catch them | A check that has quietly stopped working | Nightly | – |
| Proof comment | One signed comment, bound to the commit | Forged or stale evidence | Linux | 1 min |
| Team layer | Claims, slots, pair checks, re-proof, change feed | Agents colliding | Linux | Seconds |
| Packaged smoke test | Installs the real installer and runs core flows | Signing and native-module breaks | Each release candidate, plus weekly | – |

Six principles hold the system together:

1. **CI produces every piece of evidence.** The author contributes code, tests and a list of intended changes – never proof.
2. **The gate is judged from `develop`.** A PR cannot change the checks that judge it.
3. **Old versus new on the same machine is the regression test.** No stored pictures a PR could edit.
4. **Text before pixels.** Text comparisons are exact and cheap, so they cover all tests; pixels cover the chosen screens.
5. **A retry never turns a run green.** Passing only on a second try counts as a failure.
6. **Every check is measured.** The nightly sabotage run publishes each check's catch rate, and autonomy follows those rates.

## 5. Visual proof

Decision 19 asks for two things: untouched screens stay pixel-identical, and changed screens match the design-system cards and the spec.

### Untouched screens: zero pixels different

- The old and new builds draw the same screen on the same machine, one after the other. Any pixel difference not declared in the expect file blocks the merge.
- **Noise is proven, not hidden.** A nightly "same against same" run (the same build twice) marks each screen as stable or unstable on each OS. It starts at 5 runs per night and builds up to 50 per screen.
- An unstable screen is fixed, or covered by a **mask** (an area ignored when comparing). A mask is a safety-system change you approve, with an expiry date. There are no "close enough" thresholds.
- If a screen cannot be made stable on one OS (the terminal or editor canvas, a graphics-card path), it falls back to comparing its text structure only. The comment shows this as a weaker grade, and each fallback is an owner-approved exception with an expiry.
- **Coverage, stated honestly:** pixels cover a chosen tour of about 40 screens, picked by the harness, never by the author; it grows with every visual break that escapes. Text structure covers all 860 tests. The comment shows how many screens were **not** checked.

### Changed screens: match the cards and the spec

1. **Style auditor** – exact and certain. Every colour, spacing, font size and corner radius must come from a design token, and corners must be square.
2. **Vision judge** – sees the old screen, the new screen, the card pictures for that OS, the acceptance criterion and a yes/no checklist for that card. It never sees the PR text. It answers 3 times with the pictures in different order and passes only if all 3 agree. Each batch includes a planted defect (a hardcoded colour, a rounded corner, a missing label); if the judge misses it, its verdict is void.
3. **Gating** – the judge is advisory at first. Its findings go to the checker. It becomes a blocking check only after the sabotage run measures a miss rate below 5% over 200 planted defects per OS.
4. **Proposed cards** inform the judge but never fail a PR. Only `decided` cards are binding.
5. **Rot guard** – each checklist is tied to its card's content. When a card changes, its checklist is marked stale and fails until refreshed. A screen in the tour that no longer exists fails the gate.

## 6. Why agents cannot fake it

### Four holes closed first (week 1)

The red-team found these. Each one alone would defeat every other check.

| Hole | Plain words | Fix |
|---|---|---|
| Workflow file in the PR | GitHub runs the PR's own copy of the CI file, so an agent could edit it to skip checks or fake a check with the right name | The proof workflow is a **required workflow** pinned to `develop` in an org ruleset (a GitHub rule set); required checks must come from that pinned source |
| Self-hosted machines run any pushed workflow | An agent with write access could push a branch that runs anything on your Windows PCs and Macs | Runner groups only accept the proof workflows from `develop`; runners use a separate OS user with none of your credentials; the API key and cache are out of a job's reach |
| Agents act as you | Agents commit and use `gh` as your admin account, which can push straight to `develop` | Separate agent account, no admin (decision 8) – an exit criterion of milestone M0; a block on `push … develop` and `--admin` in agent settings |
| Author writes the rules it is judged by | The author could add or widen an acceptance criterion, or shrink its platforms to Linux, in the same PR | Criteria, platforms and issue text are read **from `develop`**: the spec merges before the code. Platforms default to all 3 OSes; narrowing needs the checker plus a reason |

Two more:

- **Monitors inside the app.** The message tap and runtime rules live in app code the author can change. So the gate checks they are alive: a planted test message must be seen, a planted double handler must be caught, and each core flow must produce its known count of rule checks. Missing monitoring is a failure.
- **Code owners.** `.github/CODEOWNERS` today names you for every file, which would make every PR wait for you. It is narrowed to the safety system: `contract/`, `.github/`, `scripts/proof/`, `e2e/proof/` and protected test fixtures.

### Every other way to fake, and what closes it

| Fake | What closes it |
|---|---|
| Edit the checks, fixtures or thresholds | Gate from `develop`; pinned required workflow; code owners; your approval (decision 14) |
| Weaken or delete tests | Test-integrity check; per-spec test counts may not fall without the checker |
| Update a reference picture to match a bug | No editable references; the old build comes from a CI-only cache |
| Pick flattering screens | The harness picks screens; only the checker can add any |
| Narrow the test selection | Linux runs everything; selection rules can only grow |
| Declare too much as "intended" | Breadth rules, cost of declaring (every declared screen goes to the auditor and judge), fixed limits per issue size |
| A test that only checks "it is visible" | At least one fail-before assertion must check a state or outcome: a value, a file written, a message sent |
| A diff too big for mutation testing | Mutants not tested in time count as **unproven** and block |
| Tests that check nothing | Fail-before, mutation, checker's own tests |
| Switch off the monitors | Liveness checks; a release-build scan proves test hooks are absent from shipped builds |
| Forge or reuse evidence | Only the workflow posts; the bundle is signed and bound to the commit |
| Try fuzz seeds until one passes | Seed fixed by CI at run start, logged |
| A check quietly stops catching | Nightly sabotage catch rates; autonomy drops a level when a rate falls |
| Argue with the checker | No open-ended escalation. Above a fixed limit the answer is "blocked", not a debate |
| Persuade the checker with a plausible link to a criterion | Reduced by the intent audit, **not fully closed** |

**The checker's own tests** run against the build from a separate folder (`ci/checker/`). They are added to the code only when the PR merges, so they do not restart the proof clock.

## 7. The agent team: many agents in parallel

Decision 20: many agents, each in its own clone or worktree (a second working copy of the repo), each on a different feature, like a team of developers.

### Roles

| Role | Who | Does | Must not |
|---|---|---|---|
| Lead | Any session; holds no private state | Runs `erfana:next-batch` and `erfana:coordinate`; assigns issues and shared areas; orders the serial lanes | Write feature code |
| Builder | One per clone or worktree | Builds the feature, tests and expect file; preflights; fixes its own failures | Touch a shared area it has not claimed; run e2e on the host machine |
| Checker | A fresh session per PR | Tests the change from the spec, audits the expect file, rules on mutants | See the author's notes; fix the code |
| Fixer | A builder in rotation | Takes nightly failures and `regression` issues first | Skip filing the issue (decision 11) |
| Integrator | CI, not an agent | Merge queue, re-proof, pair checks, change feed | Pass a red run |
| Owner | You | Release UAT; safety-system approvals | Review code |

**The lead is replaceable.** The board, queue order and claims all live in GitHub (git refs, labels and the change ledger), so if the lead session stops or loses its memory, any session can take over.

### How work is split and claimed

1. `erfana:next-batch` picks issues and predicts which files each will touch.
2. Those files are mapped to **shared areas** through `contract/surfaces.yml`: IPC contract, preload, settings, keyboard, clipboard, focus, design tokens, terminal, file watching, browser.
3. `erfana:coordinate` claims the issue and its shared areas.
4. **Claims are atomic.** A claim is a git ref, for example `refs/claims/surface-keyboard`. Creating it fails if it already exists, so two agents can never both hold it (a "take it only if free" step).
5. **Claims are leases.** Each has a heartbeat and expires after 4 hours without one, so a stopped agent does not block others forever.
6. **Mid-task discovery.** If an agent finds it needs a shared area it did not predict, it claims it the same way. If the claim fails, it builds on the holder's branch or waits. It never touches the area anyway.
7. A check (`claim-check.mjs`) fails any PR that touches an exclusive area it does not hold.

Two kinds of shared area (a red-team fix – one list was too broad):

| Kind | Members | Rule |
|---|---|---|
| **Exclusive** – one open PR at a time | IPC contract and preload (`src/preload/index.ts`, `index.d.ts`, `apiContract.types.ts`, `windowApi.types.ts`), settings (`SettingsOverlay.tsx`), `design-tokens.css`, keyboard handling | A second issue waits in a **serial lane** or builds on top of the first branch |
| **Full-suite trigger** | Keyboard, focus, clipboard, design tokens | The merge queue runs the **full** Windows and macOS suites |
| Ordinary shared | Terminal, file watching, browser | Normal proof; the impact selector covers them |

### Removing collisions by design

Today 22% of pairs of open PRs touch the same file. Most of it comes from a few hotspot files. These changes remove the collision instead of managing it:

- **Contract first.** A new IPC message (its shape, types and snapshot) lands as a small PR first; feature PRs build on it.
- **Generated types.** Preload types and the channel table in `docs/ipc-patterns.md` are generated from the schema files, not hand-edited.
- **Settings sections register themselves**, one file per feature.
- **Doc fragments.** `ci.md`, `known-flakes.md` and the changelog take one small file per change in a `*.d/` folder.
- **No shared intent file.** Each issue has its own expect file.
- **Generated snapshots** are rebuilt in the merge queue, never merged by hand.

### Collisions on one machine

Many clones on one computer share one keyboard focus and one clipboard. So:

- Builders run e2e only inside Docker (an isolated container), never directly on the machine.
- Local e2e is limited to related tests, so ten clones do not run out of memory.
- Windows- and macOS-only bugs are fixed through CI. Fixers get a **debug slot** on W2 and M2 outside busy hours.

### Catching problems early

Every hour and on every push, `proof-pairs.yml` checks open agent PRs against each other:

1. **Text conflicts:** `git merge-tree` (a dry-run merge) on every pair, against `develop`. Free and instant.
2. **Overlapping pairs:** pairs whose affected tests or shared areas overlap are merged in a scratch build on Linux, then typechecked and their related unit tests run. (The deeper screen tour per pair is deferred – the merge queue covers it.)
3. Findings are posted to both PRs and the lead's board. Builders also run `merge-tree` locally before each push.

### The merge queue at scale

The merge queue (GitHub's line of PRs waiting to merge, each tested on top of the latest `develop`) is where two separately green features meet for the first time.

- It runs the full Linux suite, the core flows, the union of the group's selected tests and the screen tour on all 3 OSes.
- If any PR in the group touches a full-suite trigger, it also runs the **full** Windows and macOS suites, split across both machines of each OS.
- The combined expect files must explain every difference.
- **This is where a break between two green features is caught:** an unexplained difference, a rule violation (for example a shortcut now handled twice) or a fuzz failure on the combined code.
- Group size: 1 at the start. 2–3 from level 2, once measured queue wait justifies it. A PR on an exclusive area always goes alone.
- Priority: merge queue, then first proof, then re-proof, then pair checks.
- The base build for the next PRs is built from the merge-queue commit that becomes `develop`, so it is ready on disk.
- Once per group, the core flows also run on the plain build without test hooks, because the test hooks change timing slightly.

**Machine split:** W1 and M1 do per-PR proof. W2 and M2 do the merge queue, nightly runs and debug slots. Per-PR proof is then never pushed back mid-run by the queue.

### Re-proof after another PR merges

- A proof is bound to the PR's commit plus "no overlapping merge since its base".
- On every merge into `develop`, `reverify.yml` compares what merged with each open PR's affected tests and shared areas.
- Overlapping PRs get a `proof-stale` label and re-run the affected checks.
- Non-overlapping PRs keep their proof; the merge queue tests the combined code anyway.

### How agents learn what the others changed

- Every merge adds one entry to a CI-only `proof-ledger` branch: areas touched, IPC changes and new messages, shortcut changes, accepted screen-structure changes, new rules.
- Preflight writes the new entries since the branch's base into `.proof/context.md` in the agent's working copy, so they land in its context.
- Honestly: reading the feed is advisory. What forces an agent to deal with others' changes is the re-proof and the merge queue.

### How the team grows

- **Agents working: no limit.** They stay on branches with local Docker proof and preflight.
- **Open PRs: capped.** `cap = min(level cap, free Windows+Mac slot pairs × about 1.5)`.
- Level caps: 3 → 5 → 8. Decision 9's "start with 3" is level 1.
- With 2 + 2 machines and the split above, slot capacity is about 3. So today decision 9 and the hardware agree; there is no real conflict now.
- The cap applies only while the 7-day p90 (the time 9 in 10 PRs beat) of **ready → proof** stays under 30 minutes. If it is breached, the cap drops one step for 48 hours.
- `scripts/autonomy-report.mjs` (new) computes the cap from CI data, never from agent claims.
- Growth past about 3 comes mainly from **more machines**: each extra Windows + Mac pair adds about 1.5 open PRs. That is your call (open question 5).
- Admission: a PR opens only when a Windows and a Mac slot are free. Above about 4 proven PRs per hour, more machines are needed.

### Keeping the machines up

- A health job checks every 15 minutes that each runner is online, logged in and unlocked (focus tests need a real desktop session).
- A runner that is down files an issue. Merges on that OS wait; work on branches continues.
- The always-logged-in desktop is itself a risk, which is why the runner hardening in section 6 comes first.

## 7b. Autonomy ladder (no owner reviews)

### Tiers – how risky one change is

Worked out by a script from the changed files, never from the agent's label.

| Tier | Touches | Proof needed | Merges without you? |
|---|---|---|---|
| 0 Docs | `docs/**`, `*.md`, spec text (not `CLAUDE.md`, `AGENTS.md`, design pages) | Required checks, test integrity | Yes |
| 1 Ordinary code | Renderer UI, isolated logic, design pages | Full proof on 3 OSes, checker | Yes |
| 2 Shared areas | Keyboard, clipboard, focus, terminal input, IPC, file operations and watching, preload, runtime dependencies, every `fix:` | Tier 1 + fuzz + fail-before on the reported OS + full Windows and macOS suites in the merge queue when a trigger is touched | Yes – the extra proof replaces v1's owner look |
| 3 Safety system | `.github/**`, `scripts/proof/**`, `contract/**`, `e2e/proof/**`, protected fixtures, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, hooks, runner setup, release config | Tier 2 proof + your approval | **Additions that only tighten** (a new screen, rule or core test) are approved by the checker after a mechanical "additions only" check. **Loosening** (removal, mask, quarantine beyond policy, threshold) needs you |

The "additions only" rule keeps you from becoming the bottleneck: every new check would otherwise need your approval.

### Levels – how much the system has earned

| Level | Open PR cap | Merge group size | Judge | Overnight unattended runs | Unlocked by |
|---|---|---|---|---|---|
| 0 Today | Unlimited | – | – | Yes, unearned | Current state |
| 1 Guarded | 3 | 1 | Advisory | No | M0–M3 done: agent account, pinned workflows, first full proof loop |
| 2 Earned | 5 | 2–3 | Advisory, or blocking once its miss rate is under 5% | Up to "proof green" | 4 weeks: 0 escapes on listed flows, flake rate under 2%, p90 ready → proof under 30 min, sabotage catch rates published |
| 3 Trusted | 8 | 3 | Blocking | Yes | 3 months at level 2 with the same numbers; nightly full suites green on 90% of nights |

The cap at each level is also limited by machine slots (section 7).

### What moves a level down

| Trigger | Effect |
|---|---|
| A break on a listed flow reaches you or a release | That tier drops one level for 2 weeks; the fix adds a test and one mechanism |
| Two escapes of any kind in a month | Whole system drops one level until the monthly report |
| A check's sabotage catch rate falls | System drops one level until it recovers |
| A flaky core test | All merges on that platform stop (decision 10) |
| p90 ready → proof over 30 minutes | Cap drops one step for 48 hours |

### Your time

| When | What | Minutes |
|---|---|---|
| Per release | UAT of new features | 15–30 |
| Per safety-system loosening | Approve or reject in GitHub | 2–5 |
| Monthly | Read the plain-words report (decision 17) | 15 |
| **Typical week** | | **About 10–20** |

## 8. Replay of past breaks

Certain = this system would have stopped it. Likely = probably. No = not per PR.

| Break | Verdict | Why |
|---|---|---|
| #463 Windows terminal paste (`^V`) | Likely | The paste criterion covers Windows, so its test must pass on a real Windows terminal; Windows fuzz checks that pasted text appears; the one-off backfill. Certain if the test sends a real OS paste |
| #465 terminal collapses to zero width | Likely | Fuzz over split and resize; a split layout in the screen tour |
| #449 terminal Enter timing on Windows | Likely | Real terminal tests on Windows; the full suite in the merge queue |
| #117 stuck "Saving…" (faked session) | Likely | Checker's own tests on the real build; fail-before on each OS |
| #78 blank HTML preview | Certain | The screen-structure text of every preview test changes; preview is in the tour |
| `448f9de2` Reload from Disk crash | Certain | Mutation testing plus the crash rule |
| `71229156` Ctrl+W / Ctrl+S act on every tab | Certain | The rule "one key press handled once" fires in any 2-tab test |
| `5ad18b61` tree takes Ctrl+C from dialog text | Likely | Fuzz focus model; clipboard rule |
| `5eb694f4` Ctrl+Shift+V pastes twice | Certain | Handler-count and clipboard-gateway rules |
| #485 tab reopens after reload | Likely | Reload is a fuzz command |
| #486 `.vale/`, `.codex/` deleted | Likely | The file channel sees deletions; certain once a fixture project seeds those folders |
| #493 / #484 real break merged as "the usual red" | Certain | Retries 0, a pass on retry is a fail, the suite must be green |
| `317817e3` lockfile pushed straight to `develop` | Certain | Agent account without admin; pinned workflow |
| Two features each green, broken together | Certain if the clash shows in a checked channel; likely otherwise | Merge queue on combined code plus pair checks |
| Silent IPC message change | Certain | Message tap plus shape fingerprint |
| Packaged or native-module break | Likely | Release-candidate and weekly packaged smoke test, not per PR |
| A bug already in `develop` before the change | No, per PR | Old-vs-new cannot see it. One-off backfill on Windows and macOS, nightly long fuzz, release UAT |

v1 called three of these "No". v2 moves them to "Likely" through fuzzing (#465, #485) and the checker (#117).

## 9. Costs and what it will not solve

All figures are inferred until measured.

| Item | Per PR | Per day at 15 PRs plus nightly |
|---|---|---|
| Hosted Linux time | About 2.5 h | About 40 h – free for a public repo (check the plan's concurrency limit) |
| Windows machine time | About 22 min, plus about 15 min in the merge queue | About 9 h plus 3 h nightly – near the 2 machines' limit |
| Mac machine time | Same as Windows | Same |
| Checker tokens | About 0.3–0.6 million | About 5–9 million |
| Judge tokens | About 0.1 million | About 1.5 million, plus about 2 million for nightly sabotage |
| Power | 4 machines always on | – |
| Build effort | – | About 10–12 weeks of agent work in total; the usable loop in about 7 |

No budget is set yet (open question 5).

**What it will not solve:**

- **Bugs already in `develop`.** Comparing old and new cannot see them. A one-off backfill runs every existing acceptance test on Windows and macOS; nightly long fuzz and your UAT cover the rest.
- **A wrong requirement.** If the spec is wrong, the proof proves the wrong thing.
- **Pixel identity on Windows and macOS** may not hold for some screens. Those fall back to a weaker text check, shown as such.
- **Impact selection can miss on Windows and macOS.** The merge queue and nightly runs catch it, up to 24 hours late. The miss rate is published.
- **Performance regressions** found by nightly relative checks arrive up to 24 hours after merge (open question 6).
- **The checker can be persuaded** by a plausible but wrong link to a criterion. Reduced, not closed.
- **The judge's and checker's accuracy is unknown.** Published checker precision elsewhere is about 20% (Meta, mutation-guided). Both are measured before they gate.

**Cut from the first version, to limit what agents must maintain:**

| Cut | Comes back when |
|---|---|
| Deep pair check (merged screen tour per pair) | `merge-tree` plus the merge queue miss a real clash |
| Queue splitting (`queue-bisect.yml`) | Group size rises above 1 and failed groups are common |
| Windows fuzz per PR | Linux fuzz misses a Windows-only event-order bug |
| Warm app pool | The sabotage run can prove it leaks no state |
| Running both builds at the same moment | Never – CPU and clipboard clashes |
| Self-adjusting noise masks | Never – conflicts with pixel identity (decision 19) |

## 10. Build order

### Prerequisites (inside M0)

- Separate agent GitHub account, no admin (decision 8). Your token out of the agents' reach.
- Agent settings block `push … develop` and `--admin`.
- `playwright.config.ts` retries set to 0 in CI (today 2).
- Unit tests split into shards now – they take 15.3 minutes against a 25-minute limit and were cancelled on 11 Dec.

### Milestones

| Milestone | Weeks | Contents | Success measure |
|---|---|---|---|
| M0 Make red mean something | 1–2 | Prerequisites above; timing tests out of the per-PR gate (needs your yes, question 6); flake ledger; quarantine rules | 10 green Linux e2e runs in a row; the agent account cannot push to `develop` |
| M1 Lock the gate, Linux at full speed | 2–3 | `contract/`; pinned required workflow; gate from `develop`; test integrity; narrowed code owners; 4 fat Linux e2e shards; merge-queue triggers; preflight | Linux proof in 15 min or less; a test PR that edits the workflow cannot pass |
| M2 Cross-platform | 3–5 | Register and harden the 4 runners; build caches; Windows and macOS core e2e; health job; **measure durations** | Timings published; 30-minute target confirmed or revised |
| M3 First full proof loop | 5–7 | Determinism kit, text observer, screen tour, expect files on 3 OSes; proof comment; slot admission; core flows | 50 clean same-against-same runs per OS; first PR proven end to end |
| M4 New-feature proof | 6–9 | Fail-before per platform, runtime rules with liveness, mutation, checker | Fail-before enforced on every acceptance test |
| M5 Team layer | 8–10 | Atomic claims, hotspot refactors, pair checks, re-proof, change feed, cap formula | Cap may rise above 3; collision rate measured below today's 22% |
| M6 Visual conformance | 9–12 | Card renders, style auditor, then vision judge (advisory) | Judge miss rate measured |
| M7 Depth | 12+ | Long fuzz, sabotage run, coverage map, Windows/macOS backfill, weekly packaged smoke | Catch rates published; judge may gate |

The usable loop is M0–M3, about 7 weeks of agent work (inferred). New features are paused until then (decision 3). The hotspot refactors in M5 count as safety-system work during the pause if you agree (question 7).

## 11. Open questions for the owner

All eight were answered on 12 Dec 2026 and are recorded as decisions 21–28 in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md):

| # | Answer |
|---|---|
| 1 | Formula approved: the cap grows 3 → 5 → 8, limited by machine slots and the 30-minute target |
| 2 | Old versus new on the same machine is the regression proof (recommended option, taken by Claude; the owner can change it) |
| 3 | Selected set accepted: per PR, Windows and macOS run the core flows plus the affected tests; the full suites run in the merge queue and every night |
| 4 | Both clocks are reported; the cap is based on "ready → proof" (recommended option, taken by Claude) |
| 5 | **No fixed budget – costs are decided case by case** (the owner did not choose the recommended monthly ceiling) |
| 6 | The two timing tests move to the nightly old-versus-new speed check |
| 7 | Both approved: runner hardening and the hotspot refactors, as work during the feature pause |
| 8 | The "never worked" backfill runs in M7 and does not block level 1 (recommended option, taken by Claude) |

The original questions, for reference:

| # | Question | Options (recommended first) | Why |
|---|---|---|---|
| 1 | Replace the fixed cap of 3 open PRs with the formula (level cap 3 → 5 → 8, limited by machine slots and the 30-minute p90) | Approve the formula (recommended) / keep 3 until you raise it | Decision 20 says the cap grows; the formula makes it grow only on measured data |
| 2 | Make old-vs-new on the same machine the regression proof; masks only as your approved, expiring entries | Approve (recommended) / keep stored reference pictures as the gate | Stored pictures can be edited by a PR; masks stay under your control |
| 3 | Decision 19 says "full proof" on 3 OSes within 30 minutes. Per PR, Windows and macOS run core plus selected tests; the full suites run in the merge queue and nightly | Accept, with the comment saying "selected 118 of 860" (recommended) / full Windows and macOS suites per PR, with 60+ minute waits / buy more machines | The full Windows and macOS suites probably take an hour or more on one machine; nothing unproven merges, because the queue runs them |
| 4 | Does waiting for a free proof slot count against the 30 minutes? | Report both clocks; cap PRs on "ready → proof" (recommended) / count only "opened → proof" | Counting only from opening hides a growing queue |
| 5 | Budget for checker and judge tokens, and for more machines | Set a monthly token ceiling now, add machines when the cap is slot-limited for 2 weeks (recommended) / no budget, decide case by case | Money was the least explored area; more machines are the main way the team grows |
| 6 | Two timing tests (`markdown-comments.timing.e2e.ts:126`, 024-AC-024, and freshness-burst) leave the per-PR gate for a nightly old-vs-new speed check. Decision 10 says no parking | Approve as a safety change (recommended) / keep them per PR and fix them first | They fail on timing noise, not bugs; nightly they still block the next release, with a bisect to find the cause |
| 7 | Approve the runner hardening (pinned workflows, separate OS user, no credentials) and the hotspot refactors as work during the feature pause | Approve both (recommended) / hardening only | Without hardening, the Macs and Windows PCs run code any agent branch pushes |
| 8 | Must the "never worked on Windows or macOS" backfill finish before level 1? | No – run it during M7 and treat findings as `regression` issues (recommended) / yes, block level 1 on it | It finds old bugs, not new ones; blocking on it delays every other check |

---

## Appendix: technical design

For engineers and agents. Paths marked "new" do not exist yet; others were checked in the repo on 12 Dec 2026.

### A1. Components

| # | Component | Path | Runs on | Notes |
|---|---|---|---|---|
| K0 | Locked contract: `flows.yml` (about 20 core flows), `surfaces.yml` (with `kind: exclusive / full-suite / shared`), `invariants.yml`, `visual-states.yml`, `rubrics/<card>.yml` (each with `card_hash`), `quarantine.yml`, `masks.yml` (owner-approved, with `expires`), `selection-rules.yml` (add-only) | `contract/` (new) | read by every gate | Tier 3; additions-only diff approved by checker, removals by owner |
| K1 | Base gate checkout: checks out `develop`'s `scripts/proof/`, `contract/`, `e2e/fixtures/` into `_gate/` | `.github/workflows/proof.yml` (new) | all | Enforced as an org-ruleset **required workflow** pinned to `refs/heads/develop`; required checks bound to that workflow source, not to a check name |
| K2 | Test integrity: deleted `test(`, `.only`, `.skip`, `fixme`, fewer `expect`, more retries, longer timeouts, removed `@core`, invariant opt-outs, edits to quarantine or masks; per-spec test counts | `scripts/proof/test-integrity.mjs` (new); extends `scripts/check-no-test-hooks.mjs` | Linux | Also in preflight |
| K3 | Determinism: Playwright Clock and `src/shared/clock.ts`; seeded `Math.random`; bundled font; `--force-device-scale-factor=1`, `--font-render-hinting=none`, `--disable-lcd-text`; animations and caret blink off; fixed prompt; scrubbed paths, ports, IDs | `e2e/proof/hermetic.ts` (new); `e2e/fixtures/isolation.ts` | all | |
| K4 | Base-build cache: `out/` per OS per `develop` SHA, plus base text observations; native modules cached by Electron version | `.github/workflows/proof-base.yml`, `scripts/proof/build-cache.mjs` (new) | all | Built from the merge-group SHA that becomes `develop`; written only by CI; read-only to PR jobs |
| K5 | Text observer: ARIA snapshot, IPC trace (channel, direction, schema-shape hash, scrubbed payload), digest of fake-home writes and deletions | `e2e/proof/observer.ts` (new), wired in `e2e/fixtures/index.ts` (protected); IPC tap in `src/main/ipc/registry.ts` behind `ERFANA_PROOF` | Linux, every test | Liveness: canary IPC message must appear |
| K6 | A/B state tour: states from `visual-states.yml` + core flows + up to 5 checker-added states; base then head, back to back on the same runner; ARIA then pixels | `e2e/proof/ab-tour.e2e.ts`, `scripts/proof/ab-diff.mjs` (new) | all 3 OSes | A state that no longer resolves fails |
| K7 | Expect files (A3) | `proof/expect/<issue>.yml`, `scripts/proof/explain.mjs` (new) | Linux | |
| K8 | Runtime invariants: wraps `addEventListener` in test builds to count handlers acting on one `keydown`/`paste`; focus on `<body>`; clipboard use outside `textClipboard`; IPC schema both ways; terminal events to the wrong window; renderer errors | `src/shared/testing/invariants.ts` (new); `scripts/check-release-bundle.mjs` (new) proves absence from release builds | all | Liveness: a planted double handler must be caught; known hit counts per core flow; missing telemetry = fail |
| K9 | Impact selector: `vitest related` graph, nightly per-test V8 coverage map, spec IDs, filename prefixes; unknown files and full-suite surfaces trigger everything | `scripts/proof/select.mjs` (new) | Windows, macOS | Rules add-only |
| K10 | Fail-before / pass-after per OS in each AC's `platforms:`; at least one assertion on state or outcome (ARIA value, fs effect, IPC payload); must fail with an assertion error, not a crash | extends `scripts/check-spec-trace.mjs`; `platforms:` per AC read from base | all | `platforms:` defaults to all 3; narrowing needs checker + reason |
| K11 | Mutation on changed lines: Stryker incremental, 10-min cap; untested mutants = unproven = block | `stryker.proof.config.mjs` (new) | Linux | Checker may mark a survivor equivalent, with a published reason |
| K12 | Checker: fresh session; issue (first revision), spec from base, diff, CI build, diffs; never the author's notes. Writes 3–8 catching tests in `ci/checker/`, run against the head build; committed at merge time | `.github/workflows/checker.yml`, `ci/checker/` (new) | analysis lane | Mechanical limits replace open-ended escalation |
| K13 | Card renders: the `decided` cards rendered per state to per-OS PNGs, keyed by content hash | `scripts/design-render.mjs` (new) | nightly, on card change | |
| K14 | Style auditor: computed colour, spacing, font size, radius in the changed region must resolve to tokens; `border-radius: 0` | `e2e/proof/style-audit.ts` (new) | all | |
| K15 | Vision judge: binary rubric per card, 3 samples with order swapped, unanimous; planted anchor per batch voids a missed batch | `scripts/proof/judge.mjs` (new) | analysis lane | Advisory until miss rate < 5% over 200 planted defects per OS |
| K16 | Fuzz model: fast-check `asyncModelRun` over focus owner, overlay, clipboard, tab; commands: chords, clicks, paste, blur, Esc, reload, project switch, window close. Seed = head SHA + CI nonce | `e2e/model/` (new) | Linux per PR (5 min) when a surface is touched; long runs nightly | Each shrunk failure becomes a permanent test |
| K17 | Flake ledger and quarantine | `scripts/proof/flake-ledger.mjs` (new) | all | |
| K18 | Sabotage run: reverted `regression` fixes, mutants on recent merges, planted visual defects; per-check catch rates. Corpus seeded from real escapes (#463, #465, `71229156`) | `scripts/proof/sabotage.mjs` (new) | nightly | |
| K19 | Proof comment; `proof-media` orphan branch (30-day prune); attestation with `actions/attest-build-provenance` | `scripts/proof/comment.mjs` (new) | Linux | Posted only by the workflow token |
| K20 | Team layer: claims, admission, pair checks, re-proof, ledger | A5 | Linux | |
| K21 | Packaged smoke: installer, signing, node-pty on 3 OSes | `release.yml` + smoke job | each release candidate; weekly | |
| – | Risk tier and autonomy report | `scripts/risk-tier.mjs`, `scripts/autonomy-report.mjs` (new) | Linux | Computed from CI data only |

### A2. Runners and hardening

| Pool | Machines | Use |
|---|---|---|
| H | GitHub-hosted Linux | 4 fat e2e shards (4 workers each, Docker, reuse `scripts/e2e-linux.sh`), unit shards balanced by measured time, static checks, mutation, fuzz, comment |
| W1, M1 | self-hosted Windows / Mac, persistent logged-in session | per-PR proof only |
| W2, M2 | same | merge group, nightly, A/A rolling runs, debug slots |
| X | hosted job in a protected environment holding the API key | checker, judge |

- Erfana-only runner groups restricted to **selected workflows**: `qodeca/erfana/.github/workflows/proof*.yml@refs/heads/develop`.
- Separate OS user with no owner credentials; workspace cleaned between jobs; cache directories not writable by PR jobs.
- One e2e suite per OS session; `ERFANA_E2E_FOCUS_LOCK_DIR` set per runner user (`e2e/fixtures/osFocusLock.ts`).
- Fork PRs never reach self-hosted runners.
- Health job every 15 min: online, session unlocked, disk free; failures file an issue.
- Hosted concurrency: count jobs per PR against the plan's concurrent-job limit (about 20 on free plans – verify for `qodeca`); cap pair-check parallelism.

### A3. Expect file

`proof/expect/<issue>.yml`, one entry per expectation:

```yaml
- id: e1
  ac: 024-AC-031          # must exist in specs/ on develop
  where: state:settings-general   # state ID or ARIA path; pixel limited to one ARIA-anchored box
  channel: aria           # aria | ipc | fs | pixel | outcome
  change: "adds checkbox 'Wrap long lines', unchecked"
```

| Rule | Effect |
|---|---|
| Every observed difference matches an expectation | Otherwise a regression: block, file a `regression` issue |
| Every expectation is observed on each OS where it applies | Otherwise unproven on that OS: block |
| Breadth | No wildcard states; IPC names exact channels; a schema-hash change needs a `contract-change` entry, which forces a full merge-group run on 3 OSes |
| Causal consistency | A pixel or ARIA difference on a state whose expectation lists only IPC is unexplained |
| Size limits | Declared states ≤ N by issue size; no core screen outside the issue's surfaces; above the limit = block |
| Global change (Electron, font, token bump) | `rebase-visual` entry: full A/B on 3 OSes, judge on every state, checker sign-off; owner if K0 changes |

### A4. Flake policy

- Gating runs: `retries: 0`. After a failure the same runner re-runs the test 3 times in isolation to **classify** only: 3 of 3 fail = real; mixed = flake, logged.
- Core flake: merges on that platform stop until fixed (decision 10).
- Non-core flake: checker may quarantine (max 8 tests, 14-day expiry, `regression` issue first). A PR whose impact set includes a quarantined test blocks until it is fixed.
- Timing tests (owner question 6): nightly same-runner relative check, head no slower than base by more than X%, median of 5; a breach files `regression` and bisects.

### A5. Team layer

| Mechanism | Implementation |
|---|---|
| Claims | `git push origin <sha>:refs/claims/<issue-or-surface>` – fails if the ref exists (compare-and-swap). Lease: heartbeat ref update; expiry after 4 h; `claim-check.mjs` reads refs, not labels. Labels and the claim comment mirror refs for the board |
| Admission | Runner labels + GitHub concurrency group per slot; PR opens when a W and an M slot are free |
| Preflight | On every push to `feature/**`: build into cache, lint, typecheck, `vitest related`, K2, expect lint, `merge-tree` against `develop` and open PRs; results bound to (head SHA, base SHA) |
| Pair checks | `proof-pairs.yml` hourly and on push: `git merge-tree` for all pairs; for intersecting pairs, merged build + typecheck + related unit tests + text-channel compare on H |
| Merge queue | `merge_group` adds e2e-linux, Windows and macOS jobs; base = `develop` HEAD; union of selections + A/B; full Windows/macOS suites sharded across both machines when a full-suite surface is touched; core flows once on uninstrumented `build:e2e` |
| Re-proof | `reverify.yml` on push to `develop`: intersect merged diff with each open PR's impact set and surfaces; intersecting → `proof-stale` + rerun affected checks |
| Ledger | `proof-base.yml` appends to orphan `proof-ledger` (CI-only writer): surfaces, IPC schema diff and new channels, keymap changes, accepted ARIA diff, new invariants. Preflight writes the delta since base into `.proof/context.md` |
| Cap | `cap = min(levelCap[3,5,8], floor(freeSlotPairs × 1.5))`, valid while 7-day p90 ready→proof < 30 min; else one step down for 48 h |
| Local rule | Builders run e2e only in Docker with per-checkout volumes, limited to related tests; rule in agent settings and `AGENTS.md` |

### A6. Measurements before gating

| Unknown | Measured by | Gate when |
|---|---|---|
| Windows and macOS e2e durations | M2 timing runs | Published; 30-min plan confirmed or revised |
| Pixel stability per state per OS | Rolling A/A, 5 per night up to 50 | 50 clean runs, else fix, mask (owner) or fallback |
| Judge miss rate | K18, 200 planted defects per OS | < 5% |
| Checker precision | K18 and escape data | Published monthly |
| Impact-selector misses | Merge group and nightly failures not selected per PR | Published monthly |

### A7. Repo facts checked

- Present: `src/shared/clock.ts`, `src/main/ipc/registry.ts`, `scripts/check-no-test-hooks.mjs`, `scripts/check-spec-trace.mjs`, `scripts/e2e-linux.sh`, `e2e/fixtures/{osFocusLock,isolation,index}.ts`.
- `e2e-linux.yml` runs on `pull_request` only, `cancel-in-progress`, not in `merge_group`.
- `playwright.config.ts:31`: `retries: process.env.CI ? 2 : 0` – M0 changes it.
- `.github/CODEOWNERS` is `* @marcinobel` – M1 narrows it.
- `develop` has no `enforce_admins` (docs/ci.md).

## Sources

Project documents:

- [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md) – locked owner decisions
- [ai-regression-root-cause.md](ai-regression-root-cause.md) – root causes
- [docs/ci.md](../ci.md), [docs/build/release.md](../build/release.md), [docs/design-system/README.md](../design-system/README.md)

External:

- <https://code.claude.com/docs/en/best-practices>
- <https://code.claude.com/docs/en/hooks-guide>
- <https://code.claude.com/docs/en/goal>
- <https://claude.com/blog/building-verification-loops-in-claude-code-with-skills>
- <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue>
- <https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/managing-access-to-self-hosted-runners-using-groups>
- <https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions>
- <https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations>
- <https://git-scm.com/docs/git-merge-tree>
- <https://playwright.dev/docs/clock>
- <https://fast-check.dev/docs/advanced/model-based-testing/>
- <https://stryker-mutator.io/docs/stryker-js/incremental/>
- <https://engineering.fb.com/2025/09/30/security/llms-are-the-key-to-mutation-testing-and-better-compliance/>
- <https://www.anthropic.com/research/property-based-testing>
- <https://argos-ci.com/blog/playwright-visual-regression-testing-ci>
- <https://argos-ci.com/blog/agents-show-their-work>
- <https://metr.org/blog/2025-06-05-recent-reward-hacking>
- <https://simonwillison.net/2026/Feb/7/software-factory/>
- <https://factory.strongdm.ai/>
- <https://vercel.com/blog/58-percent-of-prs-in-our-largest-monorepo-merge-without-human-review>
- <https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html>
- <https://www.thoughtworks.com/de-de/radar/techniques/risk-tiered-human-oversight>
- <https://learn.microsoft.com/en-gb/training/modules/governance-guardrails-operations/2-define-risk-based-autonomy>
- <https://martin.kleppmann.com/2025/12/08/ai-formal-verification.html>
- <https://arxiv.org/html/2606.09863>
- <https://arxiv.org/html/2605.21384v1>
- <https://arxiv.org/html/2511.21654v1>
- <https://arxiv.org/abs/2501.12862>
- <https://arxiv.org/pdf/2603.24586>

**Source caveats:** the false-success rates, the Vercel figure and the StrongDM approach each come from a single study or company. No source measures regression rates for agent-written PRs specifically, and none describes old-vs-new same-machine comparison combined with an expect file for desktop apps – that combination is this plan's own design and is unproven until M3. All timings and costs here are inferred until M2 publishes measurements.
