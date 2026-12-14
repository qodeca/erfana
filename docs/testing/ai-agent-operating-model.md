# Operating model v4: a team of AI agents that proves its work

**Status:** official plan, version 4 (12 Dec 2026). It replaces v3 for two reasons: your decision 43 (there is no second GitHub account) and a second expert-panel review of v3, merged and verified into 106 findings numbered G1–G106. Your decisions are in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md); where this file and the decisions file disagree, the decisions file wins. A mark in brackets says why text is new or changed: [F1] is a finding from the first panel, [G1] from the second, [D43] a decision. Text without a mark is carried over from v3. Every number is tagged *measured* (checked live), *from docs* (copied from a repo document, not re-checked) or *inferred* (worked out, not run) [F97, G96]. Nothing on Windows or macOS has been measured yet.

## 1. Bottom line

- **There is one GitHub identity, and the agents use it** [D43]. Agents work as your account `marcinobel`, an org admin, from your own Windows machine. So **anything your GitHub login can do, an agent on that machine can do.** A GitHub rule that your account can switch off or skip is not a control against agents. v3 leaned on a separate agent account in many places; v4 replaces each one.
- **Three things remain that an agent cannot fake:**

  | What | Why an agent cannot use it |
  |---|---|
  | A GitHub App for the gate, `erfana-gate` [G2] | Its private key lives only in a GitHub environment that only `develop` and `graph` can open. It is never on your machine. Every required gate check must come from this App |
  | Your approval signature | You approve a safety-system change by signing it with a key that needs your touch or fingerprint each time. An agent cannot press it for you |
  | A limited key for the agents (your decision A) | A restricted access key on your own account, with no admin rights, used by agents instead of your full login |

- **The limited key decides how strong everything else is.** Without it, the agents hold your admin login, so they could change the rules themselves. Every GitHub-side control in this plan then only reduces accidents; it does not stop an agent set on getting round it. Recommended: take the limited key ([section 19](#19-open-decisions), decision A).
- **Local guardrails are deterrents, not controls.** Claude Code rules and hooks on your machine block risky commands, such as changing rulesets or secrets, or pushing to `develop`. They catch mistakes. A determined agent on the same machine can get round them.
- **Nothing merges on an agent's word.** The merge decision is a required check posted by the gate App from a trusted job that runs only `develop` code [F2, F69, G2].
- **The second panel found two critical holes; both are fixed in M0:**

  | Hole | Fix |
  |---|---|
  | The release-signing secrets are readable by any workflow pushed to any branch [G1] | They move into a locked `production-signing` environment that only release tags can open – your runbook step in M0 |
  | A branch workflow could post a fake "success" for a gate check, because v3 accepted any check from "GitHub Actions" [G2] | Gate checks must come from the `erfana-gate` App, whose key branch workflows cannot reach |

- **You still do no code reviews, but you approve every safety-system change** (decision 30). GitHub does not let you review your own pull requests, so you now approve with a signature instead of a GitHub review [D43]. Each change comes with a plain-words card; changes that add a check also come with a "try to break it" test [G88, G89].
- **No calendar** (decision 41). A milestone ends when its exit test passes. Features restart when M4's exit test passes (decision 31). The clean-month target in decision 17 has no deadline (decision 38).
- **M0 has started.** Part of it is built on branch `feature/m0-make-red-mean-something`, not merged yet (section 14).
- **Seven decisions are yours** – [section 19](#19-open-decisions). A to C shape M0, so they come first.

## 2. Your next actions [G95]

1. Answer open decisions A, B and C in section 19 (limited key, workflow edits, approval key). M0's runbook depends on them.
2. Do the M0 steps in [section 18](#18-owner-action-runbook), in order. Steps marked **(verify)** are ones we are not sure of; an agent confirms them with you first.
3. Answer decisions D to G when convenient; work that depends on them waits, other work continues.
4. When the agent's draft list of about 20 core flows arrives, edit it in plain words – about 30–60 minutes [G92, decision 12].
5. Approve safety-system PRs as they arrive (decision 36), using "How to approve" in [section 10](#10-risk-tiers-and-your-approvals).

## 3. What changed from v3

| Area | v3 | v4 | Why |
|---|---|---|---|
| Agent identity | Separate `marcinobel-agent` account with Write role | Your own admin account; an optional limited key; a separate Windows user for agents | D43 |
| Your approval | GitHub code-owner review | A signature that needs your touch, checked by the gate App | D43, G80 |
| Source of gate checks | "GitHub Actions" | The `erfana-gate` App only | G2 |
| Release-signing secrets | Repository level, readable by any workflow | In `production-signing`, opened only by `v*` tags | G1 |
| Ruleset bypass | You, as repository admin | Nobody on `develop` and `graph`; the agents' key must not bypass anything (verify) | D43, G79 |
| Local agent settings | "A second layer" | Named as deterrents; installed where the agents' Windows user cannot edit them | G29 |
| M0 exit test | Red-team as the agent account | Canary secret, fake check, missing approval, local deny rules, 10 green runs | D43, G78 |
| Old builds | Self-hosted builder user; GitHub-hosted optional | GitHub-hosted by default | G6, G44, G63 |
| Self-hosted runners | Long-lived registrations | One-job registrations | G71 |
| PR cap | 3 open PRs, drafts free | 3 in progress including drafts; 1 proof at a time; the reading of decision 21 is yours | G7, G8 |
| Clocks | admitted → verdict and ready → verdict | Also opened → verdict | G25 |
| Agent runtime | Not covered | A supervisor that starts, watches and restarts sessions | G9 |
| Team layer | All in M5 | Lead lease and one "safety-system" claim from M0 | G10 |
| Dates | Weeks, dates, "Will we hit decision 17?" | Rough order only; date maths removed; "13 Dec" corrected to 12 Dec | D38, D41, G38–G40 |
| Findings tables | Main body | Appendix B, with the new G table | G95 |

### Owner answers after v4 (12 Dec 2026)

Decisions 44–47 close open decisions A, B and C; decisions 48–51 take the recommended option for D–G. They **override** every part of this plan that depends on them:

- **No limited key** (44): agents keep your full login. GitHub-side rules stay deterrents plus detection.
- **Agents edit workflow files directly** (45): no `ci-proposals/` step.
- **No signing** (46): no hardware key, no SSH-signed `approve/*` tags, no signature-checking job. Where this plan says "signed approval" or "`owner-approval` with signature checking", read: **your normal GitHub merge of the PR**.
- **Safety-system PRs still wait for you** (47): your merge is the approval. Your aim is to be near the loop, not in it, so everything else runs without you.

## 4. Words used in this plan [F96, G94]

| Term | Meaning |
|---|---|
| PR (pull request) | A proposed change, waiting to be merged |
| Draft PR | A PR marked "not ready yet"; it cannot merge |
| CI | GitHub's automated checks that run on every change |
| Workflow | One CI recipe, a file in `.github/workflows/` |
| Required check | A check GitHub insists is green before a merge |
| Ruleset | A set of GitHub rules on branches or tags, for example "only through a PR" |
| Bypass actor | Someone a ruleset lets skip its rules |
| Merge queue | GitHub's waiting line: each PR is re-tested on top of the latest `develop` before it lands |
| GitHub App | A robot identity on GitHub with its own private key and only the rights you give it |
| Environment | A locked box of secrets on GitHub; you choose which branches or tags may open it |
| Secret | A password or key stored in GitHub for CI to use |
| Canary secret | A fake secret whose only job is to show whether something could read it |
| Access key (access token) | A password-like string that lets a program act as your GitHub account |
| Limited key | A fine-grained personal access token: an access key on your own account that can do only the listed things |
| Model tokens | Units of AI usage, which cost money; not related to access keys |
| Signing key | A key that puts a tamper-proof signature on a commit or tag |
| Presence signature | A signature made with a key that needs your physical touch or fingerprint each time |
| Hardware security key | A small USB device (for example a YubiKey) that signs only when you touch it |
| Control | Something that stops an agent even if it tries hard |
| Deterrent | Something that stops accidents and casual misuse, but not a determined agent |
| Audit log | GitHub's record of who changed which setting |
| Runner | A machine that runs CI jobs; "self-hosted" means one of your own |
| One-job runner | A runner registration that is thrown away after a single job |
| Runner group | A named set of runners, limited to chosen repositories and workflows |
| Proof pair | One Windows and one Mac machine running a PR's proof together |
| Fork | A copy of the repository under someone else's account |
| e2e test | End-to-end test – drives the real app like a user |
| Core flows | The about 20 must-never-break things you do in the app (decision 12) |
| Shard | One slice of a test suite, run in parallel with the others |
| Flaky test | A test that sometimes passes and sometimes fails on the same code |
| Quarantine | Taking an old flaky test out of the gate for a limited time; never for core flows |
| Mask | An approved, expiring exception that hides one unstable part of a screen |
| Preflight | Quick checks an agent's push must pass before it may ask for proof |
| Hook | A script Claude Code runs before or after an agent action; a "test hook" is a point in the app that tests can reach |
| Regression | Something that worked and now does not |
| Escape | A bug that got past every check and reached you or a release |
| UAT | User acceptance testing – you try the new features yourself |
| Attestation | A tamper-proof seal GitHub puts on a file, saying which workflow made it |
| Trust zone | A group of jobs with the same level of trust; untrusted code never runs in a trusted zone |
| A/A run | The same build run twice, to measure noise |
| Mutation testing | Deliberately breaking code to check the tests notice |
| Fuzzing | Random sequences of user actions, checked against rules |
| Checker | A fresh Claude session that tests a change from the spec alone |
| Vision judge | An AI model that compares screenshots with the design cards |
| Expect file | The author's list of differences the change is meant to cause |
| Claim / lease | A marker saying "this agent is working on this area", which expires if unused |
| Supervisor | The program that starts, watches and restarts agent sessions |
| WIP cap | The most pieces of agent work in progress at once, drafts included |
| Tier | How risky one change is (0–3) |
| Level | How much freedom the whole system has earned (0–3) |
| p90 | The time 9 out of 10 cases beat |
| "95% sure" | A statistics rule: we accept a claim only when the data leaves at most a 1-in-20 chance it is wrong |

## 5. Who is who on GitHub now (decision 43)

### Five rules this plan follows

1. **Your token is the agents' token.** Anything your GitHub login can do, an agent on your machine can do. A setting your account can bypass or change is not a control against agents. This plan says so wherever it applies.
2. **Two identities stay out of the agents' reach.** (a) The `erfana-gate` App: its private key lives only in a GitHub environment limited to `develop` and `graph`, and is never on your machine. Gate checks come from it, and rulesets accept those checks only from it. (b) Your presence signature: an approval counts only if it is signed with a key that needs your physical confirmation each time.
3. **Local guardrails are deterrents.** Claude Code deny rules and hooks reduce accidents, not determined misuse.
4. **The limited key is your choice.** It is an access key on your own account – not a second account, so it respects decision 43 – without admin rights. Agents use it instead of your full login, which stays out of the agents' Windows user (decision A).
5. **Agent work is labelled, not proven.** The `Claude-Session:` line in each commit is free text that anyone can add or leave out [G28]. It is used for counting, never as proof. Proof comes from the App's checks and your signatures.

### The identities

| Identity | Held by | Where its key lives | Can an agent use it? | Used for |
|---|---|---|---|---|
| Your full login `marcinobel` | You | Your browser and the `gh` login in your Windows user | **Yes today.** With the limited key: no, if the agents run in their own Windows user | Runbook clicks, release tags |
| Limited key | The agents | The agents' Windows user only | Yes – it is theirs | Branches, PRs, issues |
| `erfana-gate` App | CI | GitHub environment `gate`, opened only by `develop` and `graph` | No, unless they can change the environment's rules (only with your full login) | Posting the gate checks |
| `erfana-ci` App | CI | GitHub environment `ci-writer`, same limits | Same as above | Change feed, revert PRs, follow-up PRs, issues |
| Your approval key | You | A hardware key, or 1Password set to ask on every use (decision C) | No – it needs your touch | Approving safety-system changes |

### What is a control and what is a deterrent

| Mechanism | Without the limited key | With the limited key |
|---|---|---|
| Rulesets on `develop`, `graph`, `main`, tags | Deterrent – the agents' login could edit or switch them off | Control – the key has no admin rights (verify that no bypass reaches it) |
| Gate checks only from `erfana-gate` | Deterrent – the agents could drop the requirement | Control |
| Secrets in locked environments | Partly – a pushed branch workflow cannot read them, but the agents could change the environment's rules | Control |
| Your signed approval | Partly – agents cannot sign, but could remove the check from the ruleset | Control |
| Claude Code deny rules and hooks | Deterrent | Deterrent |
| `Claude-Session:` line | Label for counting | Label for counting |
| GitHub audit log | Detection – you find out afterwards (verify that no one can delete entries) | Detection; actions made with the key are marked as such (verify) |

**Settings drift check** [D43]: each night the gate App reads the rulesets, environments, Actions settings and App installations, and compares them with the expected state stored in `contract/`. Any difference is a red line in a daily notice to you and in the monthly report. It detects; it does not prevent. (Reading rulesets needs the App to have "Administration: read" – verify that a read-only right is enough.)

### The limited key (open decision A)

- **What it is:** a fine-grained personal access token on your own account. It can push branches, open PRs and issues, and read CI results. It cannot change settings, rulesets, secrets, environments or Apps, because it has no "Administration" right.
- **Where it lives:** only in a separate standard (not administrator) Windows user, for example `erfana-agent`, where the agents run. Your own Windows user keeps your full `gh` login, your browser, 1Password and your SSH keys, which the agents' user cannot read.
- **What you gain:** GitHub's rules become real controls. An agent can no longer switch off a ruleset, read a secret by changing an environment, or remove a required check.
- **What it costs you:** about 30–60 minutes to set up [inferred]; renewing the key when it expires (a few minutes, every 90 days if you choose that expiry); pushing release tags yourself; and running agents from a second Windows user.
- **What it does not change:** GitHub still shows every commit, PR and issue as `marcinobel` (decision 43).
- **Without it:** this plan still works, but every GitHub-side control in it is a deterrent. The real protection is then your signed approvals plus detection after the fact.

### Your approval signature

How an approval works [D43]:

1. A safety-system PR goes green and gets its plain-words card (section 10).
2. In **your own** Windows user, you run one command from the runbook template. It creates a tag named `approve/pr-<number>` that points at the PR's exact latest commit, signed with your approval key.
3. Your key asks for your touch or fingerprint. Nothing is signed until you give it.
4. You push the tag. The trusted `owner-approval` job, posted by the gate App, checks three things: the signature is valid, the key is listed in `contract/owner-signers` on `develop`, and the tag points at the PR's current latest commit. A new push to the PR makes the approval stale.

Two options for the key (decision C):

| Option | Proves your presence? | Notes |
|---|---|---|
| **Hardware security key, touch on every signature (recommended)** | Yes, inside the signature itself: the checking job can require the "touched" flag | A one-off device purchase, not a service (decision 7 is about services). Nothing on the machine can press it |
| 1Password SSH key, approval asked on every request | Only by setting, not in the signature | Free and already in use. 1Password offers "per key, per request" approval (*from docs*, 1Password developer docs read 12 Dec 2026). Whether each request needs Windows Hello on Windows: **verify**. Never tick "Approve for all applications". If agents run in your Windows user, they might script clicks on the prompt |

The honest limit: **the prompt does not show what you are signing.** Touch your key only for an approval you started yourself. A prompt you did not expect means "deny".

### Local guardrails (deterrents) [G29]

- A Claude Code managed-settings file holds deny and ask rules plus hooks that refuse:
  - `gh api` calls that change settings, rulesets, secrets, environments, Apps or webhooks;
  - `gh secret`, `gh variable`, `gh ruleset`, `gh workflow disable`;
  - `git push` to `develop`, `main` or `graph`, and any `git push --force` to them;
  - `gh pr merge --admin`, and merging a tier-3 PR by hand;
  - creating `v*` or `approve/*` tags;
  - `gh release upload`, `edit` or `delete`;
  - adding labels that mean approval or work permission, such as `ready-for-agent`.
- The file is installed by you, with Windows admin rights, in the system-wide managed-settings location (`C:\Program Files\ClaudeCode\managed-settings.json` – **verify the path**). A standard Windows user cannot edit it; project `.claude/settings.json` can be edited by agents and is advisory only.
- The supervisor records the file's fingerprint at every session start; a change shows in the monthly report. That record is itself agent-made, so it is a deterrent too.

### How agent work is recognised [G28]

- Every agent commit carries a `Claude-Session:` line. It feeds counts: the WIP cap, escapes per session, spend per role.
- It is **not proof**. Anyone with your account can add it or leave it out. No merge decision depends on it.
- With the limited key, GitHub's audit log marks actions made with that key (verify), which gives a second, harder-to-fake count.

## 6. How one change gets proven

### The flow

```mermaid
flowchart TD
  L[Lead agent: picks an issue you marked ready-for-agent,<br/>claims its code areas] --> S{Spec has<br/>acceptance criteria?}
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
  U --> T[Trusted verdict job: runs develop code only,<br/>recomputes every comparison, posts as erfana-gate]
  T -->|green| MQ[Merge queue: change plus latest develop,<br/>tested together on 3 OSes]
  T -->|red| B
  MQ -->|green| D[develop]
  MQ -->|red| B
  D --> N[Nightly: full suites, sabotage, red-team, long fuzz]
  N -->|break confirmed by re-runs| RV[Find culprit, revert it first,<br/>then fix with a test]
  N -->|core flows green on 3 OSes| APP[Your daily app updates]
  D --> R[Release: your UAT]
```

Changes in v4: the verdict is posted by the gate App [G2]; a nightly break is confirmed by re-runs before any revert [G82]; only issues you marked `ready-for-agent` are picked up [G14].

### What you see

- **The merge decision is a required check called `proof-verdict`** [F69], posted only by the `erfana-gate` App from the trusted verdict job [G2]. A check with the same name from any other source does not count.
- **The proof comment is only a readable copy** of that check [F69]. An agent could edit a comment or post a lookalike, so the comment never decides anything.
- At the top of the comment: PASS or FAIL, the risk tier, one line per operating system, and attempts on this PR and on this exact code [F3, G12]. Example:
  - "Linux: 838 passed, 0 failed, 2 skipped (reason: macOS-only test). 0 unexplained differences." The suite has about 840–860 e2e tests [F67] (*from docs*). Skipped tests are shown with their reason, and the verdict fails if more tests are skipped than on the old build [G67].
  - "Windows: selected 118 tests plus 20 core flows. Screens: 41 checked, 38 identical, 3 declared, 0 unexplained, 0 masked."
  - "macOS: same."
- Below: old screen, new screen, the difference, the design card it should match, the checker's verdict, the mutation result and links to recordings.
- The vision judge's advice is added to the comment after the verdict; **the verdict does not wait for it** while it is advisory [G103].

### Which code is compared [F35]

- **Old** = `develop` as it is when the proof job starts.
- **New** = the PR merged onto that same `develop` (a "test merge").
- Both commit IDs are recorded in the proof.
- Why: it tests exactly the code that would land, and one sealed old build per `develop` commit serves every PR.
- If the PR changed a test, the PR's version of that test runs on both builds. Stored results from `develop` are used only for unchanged tests [F35].
- The test hooks must be the same version in both builds. If they differ, the run switches to a slower "hook change" mode that runs everything [F62]. How often this will happen is a check-first item [G64].
- Old and new are built with **one written build recipe**, used word for word by both, so a difference cannot come from the build instead of the code [G63].

### Timing, minute by minute

The proof clock runs from "PR admitted" to "verdict ready". All Windows and macOS figures are **inferred, not measured** – M2 measures them.

| Minute | Linux (GitHub-hosted) | Windows (Win-A) and macOS (Mac-A) | Checker lane |
|---|---|---|---|
| 0–1 | Reuse preflight results for the same code | Fetch the sealed old build and check its seal [F1, G70] | Checker reads issue, spec and diff |
| 1–5 | Build the new version | Install dependencies from the trusted read-only cache, then build (cold build: not measured yet) [G45] | Checker writes 3–8 tests and tries them on both builds [G20] |
| 5–16 | Whole e2e suite in 8 shards of 2 workers [F47]; unit shards; text comparison | 20 core flows plus affected tests, runtime rules and text observer on [G62] | – |
| 5–15 | Mutation testing on changed lines (unit-testable code only [F49]) | – | – |
| 14–21 | Fail-before on the old build; Linux screen tour | Fail-before in fresh launches; then the screen tour, old then new [G48]; checker's tests for criteria that name this OS [F66] | Checker's tests run in an untrusted job [F44] |
| 21–24 | Style audit | Style audit; upload raw results; **pair freed at about 24 min** | – |
| 24–30 | Trusted verdict job recomputes, seals and posts | – | Vision judge (advisory, after the verdict) [G103] |

Honest status:

- The Linux figures come from 61 test-minutes of e2e time with 8 shards of 2 workers, because the app's settings cap e2e at 2 workers today [F47]. The 61 test-minutes come from the v2 draft; I did not find its source in the repo documents I checked [G96]. M0 measures it again. *Inferred.*
- Windows and macOS figures are **not measured**. A cost model comes before the M2 measurements; it now includes the cold build, the per-action timeout on the old build and the focus lock [F46, G45, G53].
- If a run takes longer, it still finishes. Proof wins over speed (decision 9).
- **"Ready"** means: preflight is green on the final commit and the agent has asked for proof. CI records the moment; an agent's word does not count [F98].
- **Three clocks are reported** [G25]: **opened → verdict** (decision 19), **ready → verdict** (decision 24, includes waiting for the proof pair and for a sealed old build [G44]) and **admitted → verdict** (the system's own speed, used for the throttle in section 13 [G22]).

## 7. The verification system

| Part | In plain words | Catches | Runs on |
|---|---|---|---|
| Locked rulebook (`contract/`) | Core flows, shared areas, screens to check, rules, expected settings, your signing key | Agents redefining "correct" | Read by the trusted job |
| Trust zones [F2, F44] | PR code runs with no secrets and no write rights; the verdict is computed separately from raw results | A PR rewriting the checks or their results | All |
| Gate identity [G2] | Gate checks are posted only by the `erfana-gate` App | Fake "success" checks from branch workflows | Trusted job |
| Sealed old build [F1, G70] | Old build made on GitHub-hosted machines by one pinned workflow, sealed, and checked against that workflow before use | A PR poisoning the comparison | Windows, macOS, Linux |
| Test-integrity check | Compares tests before and after | Deleted tests, `.skip`, fewer checks, more retries, edits to test settings [F2] | Linux |
| Sticky failures [F3, G12] | A failure follows the PR across new commits and `develop` moves until the cause is changed or the test passes repeated re-runs | Re-running or pushing small edits until green | Trusted job |
| Determinism kit [G50] | Fixed clock, fixed random numbers, one font, no animations, fixed colour profile, scale, text smoothing and graphics mode, cursor blink off | Noise | All |
| Text observer [F53, G62] | Records screen structure, app messages and files written after every test, cleaned of known noise | Silent changes anywhere | Linux on every test; Windows and macOS on selected tests and core flows |
| Old-vs-new screen tour | About 40 chosen screens (*inferred*), old then new, same machine | Visual and structural regressions | All 3 OSes |
| Expect file | Intended differences, recorded by CI when proof is first requested [F31, G13]; may name a region, not only a whole screen [G68] | Everything not declared blocks | Trusted job |
| Runtime rules | One key press handled twice, focus lost, clipboard misuse, wrong message shapes, crashes | Whole classes of keyboard, clipboard and message bugs | All |
| Impact selector | Picks affected tests from per-OS coverage maps by changed lines [F48] | Keeps Windows and macOS runs short | Windows, macOS |
| Fail-before / pass-after | Acceptance tests must fail on the old build and pass on the new one [F45, F61]; crash fixes may match a recorded crash [G83] | Tests that do not test the change | All, per criterion |
| Mutation testing | Breaks changed lines; tests must notice – blocking only for unit-testable code [F49] | Tests that check nothing | Linux |
| Checker | Fresh session; writes its own tests from the spec and tries them before they gate [G20] | The author misreading the spec | Checker lane |
| Native input lane [F57] | Real OS key presses for copy, cut and paste on core flows | Shortcuts that only fail with real keyboard input | Windows, macOS |
| Style auditor | Colours and corners from tokens (blocking); spacing and type sizes reported [F59] | Hardcoded values | All |
| Vision judge | AI compares changed screens with the cards | Layouts that are "valid" but wrong | Checker lane, advisory (decision 39) |
| Fuzz model | Random keys, clicks, paste, reload, split, resize [F56] | Event-order bugs | Linux per PR when a shared area is touched |
| Flake ledger | Records every test that fails then passes, on old and new build [F4]; core flows can never be quarantined [G84] | Unreliable tests | All |
| Red-team suite [G86] | Every accepted "try to break it" test, re-run each night with the agents' key | A later change that reopens a hole | Nightly |
| Settings drift check [D43] | Compares GitHub settings with the expected state | Rules switched off or changed | Nightly |
| Sabotage run | Nightly planted bugs; measures what each check catches | Checks that stopped working | Nightly |
| Packaged smoke test | Installs the real installer | Signing and native-module breaks | Each release candidate, weekly |

Seven principles:

1. **CI produces every piece of evidence.** The author supplies code, tests and an expect file – never proof.
2. **PR code never decides its own verdict** [F2]. It runs with no secrets. A trusted job that runs only `develop` code reads its raw output as possibly hostile and recomputes every comparison. A missing or skipped result counts as FAIL [G43].
3. **Rules are enforced by identities agents cannot reach** – the gate App and your presence signature [G2, D43]. GitHub rulesets are controls only with the limited key; local agent settings are deterrents.
4. **Old versus new on the same machine is the regression test.** The old side is sealed [F1].
5. **Text before pixels.** Text comparisons cover all tests, but only on channels proven stable by A/A runs [F53].
6. **A retry never turns a run green** – not inside a run, not by re-running the job, and not by pushing a small edit [F3, G12].
7. **Every check is measured.** The nightly sabotage and red-team runs publish catch rates; autonomy follows them.

**What stays open, honestly [F2]:** PR code that runs can lie in its own output, for example by acting differently when tested. The defences are cross-checks: a sealed old build, liveness tests on the monitors, the checker's independent tests, and three operating systems. This is reduced, not closed. And without the limited key, the agents could change the GitHub settings that hold all this together; the drift check would show it the next morning.

## 8. Visual proof

Decision 19: untouched screens stay pixel-identical; changed screens match the design cards and the spec.

### Untouched screens

- The old and new builds draw the same screen on the same machine, one after the other.
- **How screens are captured is fixed** [F51, G52]: the capture waits for the app to settle – editor colouring finished, no pending terminal writes, no pending app messages, no network – then two animation frames. Both builds use a fresh settings folder, a warm-up launch that is thrown away, a fixed shell prompt, and the same fixed order.
- **Launch settings are fixed and recorded** [G50]: sRGB colour profile, fixed scale factor, no sub-pixel text smoothing, a fixed graphics mode, the terminal's renderer fixed, cursor blink off. A/A runs prove they help before they are relied on.
- **A difference is re-captured before it counts** [G46]: the screen is captured again on old and new (old, new, old, new). It blocks only if it repeats on new and not on old. A difference that does not repeat goes to the flake ledger as capture noise, not to sticky failures; the trusted job counts these so they cannot hide a pattern.
- **Noise is measured per machine, not per OS** [G47]. Nightly A/A runs (same build twice) mark each screen stable or unstable on each runner. Some A/A runs happen on Win-A and Mac-A outside attended hours, because those machines do the per-PR proofs. When failover moves proofs to another machine, that machine's own table is used, or the screen drops to the text grade.
- A second nightly run compares `develop` built by the builder workflow with `develop` built by the untrusted recipe, on the gating machine, to catch build-to-build noise [F51, G63].
- A/A runs are sampled: new or unstable screens up to 50 runs, stable ones 5 a week [F17]. How long 50 runs per screen really takes is a check-first item [G93].
- An unstable screen is fixed, masked (you approve, with an expiry), or falls back to text-only comparison, shown as a weaker grade.
- **When a mask or fallback expires** [F88]: you get a renewal request 7 days before. On expiry the screen drops to text-only grade, not to a hard failure, until you decide.
- Coverage, stated honestly: pixels cover about 40 screens the harness picks; text covers every test.

### Changed screens

1. **Expect entries may name a region** [G68]: a selector or a box from the structure snapshot. Pixels outside the declared region stay zero-tolerance.
2. **Style auditor.** It checks only styles set by Erfana's own CSS in the changed area, skips the editor and terminal libraries, and accepts listed exceptions. Colour and corner rules block; spacing and type sizes are reported to the judge [F59].
3. **Vision judge.** It sees old and new screens, card pictures, the criterion and a yes/no checklist – never the PR text. Three answers, pictures shuffled, all must agree. A planted defect in each batch must be caught.
4. **When the judge may block** [F60]: only when we are 95% sure it misses fewer than 1 in 20 planted defects, over 200 varied planted defects per OS (about 4 misses or fewer [inferred]), and its false-alarm rate on good changes is low. Until then it is advisory (decision 39).
5. **In plain words, until M6 measures the judge:** nothing checks that changed screens *look* right except the style auditor and your release UAT [F95].
6. Only `decided` cards are binding. Changing a decided card is a safety-system change you approve [F11].

## 9. Why agents cannot fake it

### The four original holes – status now

| Hole | Status | Closed by | Milestone |
|---|---|---|---|
| Agents act as you | **Open by design** (decision 43). Narrowed by the limited key, the gate App and your presence signature | Limited key (decision A); gate App; signed approvals | M0 |
| The workflow file is in the PR | Open | Trusted jobs load their workflow from `develop` [G3]; required workflow pinned to `develop` if the GitHub plan allows; agents' key without workflow rights (decision B) [G69] | M1 |
| Your machines run any pushed workflow | Open | Runner groups limited to the proof workflows, event-aware fork guard [G43], one-job runners [G71] | M2 |
| The author writes the rules it is judged by | Open | Criteria read from `develop`; spec PRs need the checker [F10] | M4 |

These close across M0–M4, not at once [F92].

### Critical holes from the first panel

- **Poisoned old build [F1].** Old builds are made on GitHub-hosted Windows and arm64 macOS machines by one builder workflow that runs only `develop` code, then sealed [G6, G44]. Every use checks the seal *and* that it came from that exact workflow on `develop` or `graph`; a seal from any other workflow is refused [G70]. The check inside the untrusted job is only advisory; the trusted job checks again and records both in `proof-verdict`. On self-hosted machines the old build sits in a folder the test user can read but not write; whether that holds is a check-first item [G5].
- **Gate runs PR code [F2].** Untrusted jobs run PR code with read-only access, no secrets and no seal-making rights, and upload only raw data. The trusted verdict job runs only `develop` code on a GitHub-hosted machine, with its own small list of dependencies [G74]. Test tools are called directly with settings from `develop`, never through the PR's `npm run` scripts.
- **Direct push [F25].** Rulesets on `develop`, `graph` and `main` require a pull request, with the merge queue on `develop` and `graph`. **Under decision 43 this is a control only with the limited key**, and only if no bypass reaches that key (verify). Without it, the agents hold the admin login that can edit the rulesets.
- **Forged checks [F68].** Replaced by G2 below: "must come from GitHub Actions" was not enough.

### Critical holes from the second panel

- **Signing secrets readable from any branch [G1].** Today every release-signing secret is a repository-level secret (*from docs*, docs/build/release.md). Any workflow pushed to any branch could read them. Fix, in M0: an agent first changes the release workflows so every job that needs a signing secret declares the `production-signing` environment; you then move the secrets into that environment, opened only by `v*` tags, and delete the repository copies. This stops a pushed branch workflow from reading them, which matters even under decision 43. It does not stop someone with admin rights from changing the environment's rules – which is why decision A matters.
- **Forged gate checks [G2].** A check posted by any workflow's built-in token shows up as "GitHub Actions", so a branch workflow could post `proof-verdict: success`. Fix, in M0: the `erfana-gate` App posts every gate check, and each ruleset accepts those checks only from that App. The App's key is in the `gate` environment, which only `develop` and `graph` can open.

### Other ways to fake, and what closes them

| Fake | What closes it |
|---|---|
| Edit checks, fixtures, test settings | Trust zones [F2]; one protected-path list; your signed approval [F9, D43] |
| Weaken or delete tests | Test-integrity check, including test-setting edits [F2] |
| Re-run, or push small edits, until green | Failures follow the PR, not only the exact code; a test that failed before must have its covered files changed or pass repeated re-runs on both builds [F3, G12] |
| Call a new race "flaky" | Flakes are classified on old and new build; a race only on the new build blocks [F4] |
| Write the expect file after seeing the differences | CI records the expect file when proof is first requested, per issue across branches; later additions, and entries matching differences seen in earlier CI runs, are flagged [F31, G13]. Local runs can still show differences, so the expect file is a declaration to audit, not a commitment |
| Weaken criteria before building | Spec PRs are tier 1 with a different checker; narrowing platforms goes to you [F10] |
| Talk the checker into loosening | The checker can only tighten. Quarantine is a CI rule for old flakes only; "equivalent mutant" needs a second blind checker; narrowing goes to you [F6] |
| Persuade the checker with a plausible link | Intent audit: each changed function maps to a criterion with one line of reason; unmapped changes block; sabotage measures persuasion [F42]. Reduced, not closed |
| Authorise its own work | Only issues **you** mark `ready-for-agent`, plus `regression` issues from a recorded break [G14]. Under decision 43 GitHub shows agents and you the same, so this is a deterrent (local deny rule) plus detection (audit-log marks with the limited key, verify) |
| Steer an agent through public text | Outside text is fenced as data; checker and judge have no write tools [F77] |
| Poison the change feed or screenshots store | Those refs accept writes only from `erfana-ci`, and the ruleset also restricts their creation [F72, G77] |
| Forge a gate check | Gate checks count only from `erfana-gate` [G2] |
| Forge your approval | Approvals count only with your presence signature on the PR's latest commit [D43] |
| Read a secret from a branch workflow | Secrets only in locked environments; a canary secret proves it [G1] |
| Edit a published release | Immutable releases; a nightly job compares release files with their seals [G75] |
| Edit or imitate the proof comment | The comment never decides; `proof-verdict` does [F69] |
| Run code on your machines from a fork | Event-aware fork guard; your approval for outside contributors [F70, G43] |
| Install scripts in a dependency | Untrusted jobs install without running package scripts; the trusted zone has its own small dependency list; gate-tool updates are tier 3 [F71, G74] |
| Switch off the monitors | Liveness checks; a release-build scan proves test hooks are absent |
| A check quietly stops catching | Sabotage catch rates with a defined drop rule [F43]; nightly red-team suite [G86] |
| Change GitHub settings | Limited key (decision A); nightly drift check [D43] |

### The agent host [F24, G87]

- Agents run on your own Windows machine. **Recommended (decision A):** in a separate standard Windows user, so your browser, `gh` login, SSH keys and 1Password stay out of their reach.
- Their GitHub credential is the limited key, if you choose it. Otherwise it is your full login.
- Whether agents edit workflow files directly is decision B [G69].
- Settings come from the managed-settings file you install; project settings are advisory [G29].
- The `erfana` plugin version is pinned; updating it is a safety-system change [F40].
- A supervisor starts and watches the sessions (section 11) [G9].
- **M0 check, run as the agents' Windows user** [G87]: no readable owner profile, SSH keys, `gh` login of yours, credential-manager entries, 1Password session or browser profile, and the GitHub login answers with the limited key's rights only.

## 10. Risk tiers and your approvals

Worked out by a script from changed files and linked issues – never from the agent's label or commit prefix [G26].

| Tier | Touches | Proof | Merges without you? |
|---|---|---|---|
| 0 Docs | `docs/**`, `*.md` – except agent-instruction docs, spec criteria and decided cards [F10, F11, F39] | Required checks, test integrity | Yes |
| 1 Ordinary | App UI, isolated logic, proposed cards and `docs/designs/**`, **spec acceptance criteria** [F10] | Full proof on 3 OSes, checker | Yes |
| 2 Shared areas | Keyboard, clipboard, focus, terminal input, IPC, file operations, preload, runtime dependencies (with dependency review [F71]), and every PR linked to a `regression` issue [G26] | Tier 1 + fuzz + fail-before on the reported OS + full Windows and macOS suites when a trigger area is touched | Yes |
| 3 Safety system | The protected-path list (A2) [F9] | Tier 2 proof + a plain-words card + a "try to break it" test where it adds a check + **your signed approval, every change** (decision 30) | **No** |

A `fix:` prefix can raise a PR's tier, never lower it [G26].

### How your approval is enforced [D43]

- GitHub code-owner review is **no longer used**: GitHub does not let you approve your own PRs, and every PR is now yours [G80]. `CODEOWNERS` no longer gates anything.
- The trusted check `owner-approval`, posted by the gate App, is required on `develop`, `graph` and `main`. It passes a PR only if the PR is not tier 3, or if a valid presence-signed approval tag points at the PR's latest commit (section 5).
- Some tier-3 changes cannot be seen by path – a decided card, a gate-tool dependency. `owner-approval` finds those too [F11, F71].
- Each tier-3 PR comes with a **plain-words card**, standard from M0 [G88]: what changes, labelled **tightens** (adds a rule, screen or test) or **loosens** (removes something, adds a mask or quarantine, changes a limit), using a per-file list [F82].
- **Evidence** [G89]: a change that adds a check comes with a "try to break it" test, shown both before (the attack works) and after (it is blocked) [G86]. The attack is written by a separate fresh session that sees only the threat, not the author's code. A loosening change comes with a reason and the sabotage catch rates before and after.
- A revert of a safety-system change still needs you (decision 30), unless you pre-approve exact reverts (decision F) [G35].
- **Before `owner-approval` exists** (early M0): agents do not merge tier-3 PRs. You merge them yourself in the browser after reading the card. A local deny rule backs this; it is a deterrent.

### How to approve a safety-system PR [G88]

1. Open the PR's plain-words card (the first comment, posted by CI).
2. Read the top line: **tightens** or **loosens**.
3. If it says "tightens": check that the "try to break it" line reads "worked before, blocked after".
4. If anything says "loosens": read the reason line. If the reason does not make sense to you, do not approve – write "why?" in the PR. The agent answers in plain words or withdraws the change.
5. To approve, in your own Windows user, run the command from the card's approval box. It has the PR number and the latest commit ID. Check that the commit ID matches the one shown on the PR page. Touch your key when asked, then push. (The exact command is fixed in the runbook template, not written by the agent each time.)
6. To reject: comment "no" with one line why. The agent closes or reworks the PR.
7. If unsure: do nothing. The PR waits (decision 16); other work continues.

### Bootstrap, before the checker exists (M0–M4) [F85]

Nearly every PR is tier 3. Each comes with its card and a negative test ("a PR that edits the workflow cannot pass"), and you approve on that evidence. A fresh session reviews each against its milestone's exit test.

## 11. The agent team

### Roles

| Role | Who | Does | Must not |
|---|---|---|---|
| Lead | One session holding the lead lease [F21] | Picks issues you marked `ready-for-agent`, assigns them and shared areas, acts on blocked PRs within 24 hours [F28] | Write feature code; set queue order [G15] |
| Builder | One per clone or worktree | Expect file first, then code and tests; preflight; fixes its own failures | Touch an unclaimed exclusive area; run e2e outside Docker |
| Checker | Fresh session in the checker lane | Writes tests from the spec, tries them on both builds, audits the expect file and intent mapping [G20] | See the author's notes; loosen anything [F6] |
| Classifier | Fresh session started by CI on a new issue from you [G31] | Proposes whether an issue is an escape, with a reason; `erfana-ci` applies it | Be the fixer of that issue |
| Fixer | A builder in rotation | Reverted changes and `regression` issues first | Skip filing the issue (decision 11) |
| Supervisor | A small program, not an AI session [G9] | Starts, watches and restarts sessions | Change rules or approve |
| Integrator | CI, not an agent | Scheduler, merge queue, re-proof, reverts, change feed | Pass a red run |
| Owner | You | Release UAT, every safety-system change, the runbook clicks | Review code |

If the checker's tests seem wrong, the builder files an objection; a second blind checker rules, and the ruling is recorded in the proof [G20].

### Agent runtime [G9]

- **The supervisor** runs in the agents' Windows user. It starts one session per role, up to the level's limit (section 13).
- **Wake-ups:** a session waiting on CI sleeps; it is woken by CI finishing, a new change-feed entry, or a timer – it does not poll in a loop.
- **Crashes, full context, rate limits:** the supervisor restarts the session from its saved state. If a session dies holding a claim, the claim passes to its replacement or is released.
- **Limits:** a token limit per session and per day, reported monthly (no alert – decision 37).
- First version in M0 (one lead plus builders); full version with M5.

### Claims

1. `erfana:next-batch` picks issues and predicts files; files map to shared areas through `contract/surfaces.yml`.
2. **Agents request a claim; CI grants it** [G19]. The agent asks with a label or comment; the scheduler checks it and writes the claim to a ref only `erfana-ci` may write (verify that rulesets can protect that ref). v3's agent-pushed claim refs are a fallback only, and called coordination, not security.
3. **A claim lives as long as its PR** [G18]: while a PR that uses it is open – waiting for proof, the queue or your approval – it does not expire. Claims with no PR expire after 4 hours without activity. Closing a PR releases its claims.
4. **The lead role is a lease too**, so two sessions can never both act as lead [F21].
5. A trusted check (`claim-check`) fails any PR that touches an exclusive area it does not hold. It becomes required only in M5, when claims are built [G90].
6. **From M0: one "safety-system" claim** covering the protected-path list, so only one tier-3 PR is in flight at a time, plus the lead lease [G10]. This is the minimal team layer for the build phase.
7. **Claims cover `develop` and `graph` together**, because `graph` later merges into `develop` (decision 33).
8. **No stacked PRs at levels 0–1** [F27]: if an area is held, the agent waits. Stacking returns at level 2 with defined rules.

| Kind of area | Members | Rule |
|---|---|---|
| Safety system (from M0) | The protected-path list (A2) | One open PR at a time [G10] |
| Exclusive | IPC contract and preload, settings overlay, design tokens, keyboard owner module and keymap [F26] | One open PR at a time |
| Full-suite trigger | Keyboard, focus, clipboard, design tokens | Full Windows and macOS suites before the queue [G49] |
| Ordinary shared | Terminal, file watching, browser | Normal proof |

**Keyboard needs one owner first** [F26]: about 19 global key listeners have no single home (*from docs*, the regression study), so a path-based claim cannot see them. M5 moves them into one module, and a lint rule bans new window-level key listeners elsewhere.

### Admission and the PR lifecycle [F15, F28, F33]

- Builders open PRs as **drafts** and add a `ready-for-proof` request.
- A **scheduler** (a trusted workflow) admits the oldest request when the proof pair is free, marks the PR ready for review and starts the proof. "Oldest" means the time of the latest request, first in, first out [G33].
- **Everything that needs the proof pair goes through the scheduler** – re-proofs, flake re-runs and checker re-runs too – with stated priorities: reverts first, then re-proofs, then new proofs [G60, G34].
- **Attempt limits** [G33]: at most 4 proof attempts per PR per day [inferred starting value], and a growing wait after two reds in a row. A PR that hits the limit becomes "blocked".
- A required check, `admitted`, fails any non-draft PR the scheduler did not admit, and any queue entry that jumped the line without an `erfana-ci` revert label [G81].
- The queue order lives in a ref only `erfana-ci` writes. The lead may ask for a priority change with a label; the scheduler applies it by written rules [G15].
- At levels 0–1 the scheduler admits nothing outside attended hours (default 08:00–22:00 your time). **The merge queue also pauses outside attended hours, except for reverts** [G32].
- **Blocked PRs** move back to draft and stop counting against the admitted cap. The lead must split, re-spec or close within 24 hours. Time spent blocked is in the monthly report [F28].
- **"Proof green, waiting for you"** is its own state [G11]. It does not use a proof slot and has its own small limit of 3 [inferred]. Your approval triggers a fresh re-proof if `develop` has moved.
- **Exemptions** [G27]: PRs opened by `erfana-ci` (reverts, follow-ups, regenerated files) skip `admitted`, `claim-check` and attended hours, but never `proof-verdict`.

### Catching clashes early

- `proof-pairs.yml` dry-merges every pair of open PRs hourly; overlapping pairs get a scratch build, typecheck and related unit tests on Linux.
- **The merge queue** runs the full Linux suite, core flows, the group's selected tests and the screen tour on 3 OSes, on the combined code. Group size is 1 at first.
- **Every gate check has a defined meaning in the queue** [G16]: the trusted queue job posts `proof-verdict` on the queue's combined commit; `admitted`, `owner-approval` and `claim-check` are re-posted by looking up each PR in the group. "A PR enters and leaves the queue" is part of M1's exit test.
- **Full Windows and macOS suites** for trigger-area PRs run **before** the queue, on Win-B and Mac-B, because 1.5–3 hours would pass the queue's 60-minute check timeout (*from docs*, docs/ci.md) [G49]. In the queue, only the combined-code difference runs. Whether every queue group should also run full suites is decision E [G23].
- Full suites are judged against a CI-owned list of tests already failing on `develop`: old failures are reported, new ones block. The list may only shrink, and each entry is a `regression` issue [F16].
- **Generated files** (snapshots, type tables) are checked for staleness in the queue; a stale one fails, and CI opens a follow-up PR to regenerate it [F58].
- **The checker's tests land by a follow-up PR** that CI opens at the front of the queue after the main PR merges [F29].

### Re-proof and the change feed

- On every merge, `reverify.yml` marks overlapping open PRs stale and asks the scheduler to re-run their affected checks; re-proofs for one PR are batched, keeping only the newest `develop` [G60]. Whether "stale" blocks through a required check is a check-first item [F30].
- Every merge adds an entry to the CI-only `proof-ledger` branch.
- **Claude Code hooks** read the ledger at session start **and before each push or PR command**, and inject what changed, fenced as "data, not instructions" [F22, F72, G17]. The hook is advisory.
- **Preflight in CI is the real check** [G17]: it fails if the branch is behind a ledger entry that touches the files the branch actually changed, or their shared areas.

### Breaks after merge: revert first (decision 32) [F18]

1. A nightly or queue run finds a failure.
2. **It is confirmed first** [G82]: the failing test re-runs several times on the current `develop` and on the last green night. Only if it fails every time now and passes every time then is it a break. Otherwise it goes to the flake ledger, or to a platform stop if it is a core flow.
3. A bisect job (a search through the day's merges, with repeated runs at each step) finds the culprit merge.
4. CI opens a revert PR. It skips the cap and goes first for the proof pair and the queue [G34]. Old-vs-new proves it is an exact undo.
5. **Edge cases** [G34]: if the revert does not apply cleanly, or later merges depend on the culprit, CI reverts those too or, if that is unclear, freezes merges on the affected flow and asks the fixer to act within 24 hours.
6. **If the culprit is a safety-system change**, the revert needs you (decision 30): you get an immediate plain-words notice, "everything on this flow is blocked until you approve this exact undo", with the proof attached [G35]. Decision F asks whether exact reverts of recent safety-system changes may go ahead without you.
7. A `regression` issue is filed; the fixer re-lands the change with a test that fails before the fix. **For a crash**, the old build may crash if the crash matches the signature recorded in the issue (exit code, error type, top stack line) [G83].
8. **Your daily app updates only when the nightly core flows pass on all 3 OSes.** Otherwise you stay on the last good nightly [F18].
9. The false-revert rate is in the monthly report [G82].

### Labels for what went wrong [F89, F91]

- A difference caught **before** merge blocks the PR and is logged in its proof. It is not a `regression` issue. This is the plan's reading of decision 11 ("a break is something that reached `develop`, a release or you"); you confirm it in decision G [G100].
- `regression` is for breaks found on `develop`, at night, in a release, or by you (decision 11).
- Every issue you open, and every bug you mention, counts as a possible escape by default. Only the classifier – not the fixer – may reclassify it, with a reason, listed in the monthly report [F91, G31].

### The `graph` branch (decision 33) [F78]

- Same rulesets, required checks, proof and claims as `develop`. "Old" for a `graph` PR is `graph` as it is now.
- Old builds and baselines are kept per branch.
- `graph` PRs use the same proof pair and count against the same caps.
- `develop` is merged into `graph` by a normal proven PR. `graph` lands in `develop` as a series of proven PRs; a global change goes through the "global change" rule (A3) with your sign-off.

### When a platform is stopped (decision 34) [F84]

- A flaky core test stops all merges on that platform (decision 10). Core-flow tests can never be quarantined [G84].
- While stopped, only a PR that fixes that test or its cause may merge, with full proof except that one test.
- **The stop lifts when that test passes 60 of 60 times** on that platform, spread across both machines for that OS and run in parallel at night [G58]. That makes us 95% sure its failure rate is below 5%; v3's 20 of 20 let a test failing 1 time in 10 through about 1 time in 8 [inferred].
- Fixers get the debug machine immediately. Stop durations go in the monthly report.

## 12. Machines, capacity and speed

### The machines (decision 29) [F34]

| Name | Machine | Job |
|---|---|---|
| Win-A | Dell OptiPlex, 32 GB | Per-PR proof |
| Win-B | Dell OptiPlex, 32 GB | Pre-queue full suites, merge queue, nightly, A/A runs, debug |
| Mac-A | MacBook Pro M1 Max, 64 GB | Per-PR proof |
| Mac-B | Second Apple Silicon Mac – **not yet set up** [G105] | Pre-queue full suites, merge queue, nightly, A/A runs, debug |
| Linux | GitHub-hosted | Full suites, mutation, fuzz, verdict |
| Old-build builders | GitHub-hosted Windows and arm64 macOS [G6, G44] | Build and seal old builds for each new `develop` and `graph` commit |

- The Intel MacBooks are not used: Erfana ships arm64-only on macOS.
- **Until Mac-B is set up, Mac-A does both jobs**, and per-PR proof waits behind the queue on macOS [F34].
- **Old builds come from GitHub-hosted machines by default** [G6, G44]. That frees Win-B and Mac-B, removes the separate builder OS user, and means a proof never waits behind the queue for an old build. If M2 shows that hosted and self-hosted builds differ in ways that matter, self-hosted building comes back with its own runner registration that never shares a machine with test jobs.
- Which machines back the 2 existing `homelab-macos` runners is checked in M2.
- **Self-hosted runners are registered for one job at a time** [G71]: each registration is thrown away after its job, and the runner program is installed under an account the test user cannot write to. Throwaway virtual machines per job come later, only after bare-metal runs are measured stable.
- macOS virtual machines (up to 2 per Mac) come only after bare-metal runs are measured stable, with their own A/A baselines [F34].
- **Failover** [F83]: if Win-A is down, Win-B takes per-PR proofs and the queue waits; the same for the Macs. The stand-in uses its own stability table [G47].

### Capacity [F14, G7, G8]

Only one Windows and one Mac machine do per-PR proof, so **one proof runs at a time**.

| Limit | Today | What sets it |
|---|---|---|
| Proofs running at once (admitted cap) | 1 | Number of proof pairs |
| Agent work in progress (WIP cap), drafts included | 3 | Decision 9, enforced by CI from M0 [G7] |
| Active builder sessions | 3 | Same as the WIP cap [G7] |
| PRs waiting for you | Up to 3 more | Separate state, does not block agents [G11] |
| Proofs per hour | About 2.5 | About 24 minutes per proof [inferred] |
| Merges per day, ceiling | About 20–30 ordinary PRs | Merge queue on Win-B / Mac-B [inferred] |

- Decision 21 says the cap is "never above free Windows + Mac proof slots", which is 1 today. This plan reads it as: at most 1 PR **in proof**, at most 3 in progress. That reading is yours to confirm – decision D [G8].
- WIP is counted from the `Claude-Session:` line and the agent branch prefix. That count can be fooled, but it is for planning, not security (section 5).
- **The 30-minute target only holds without waiting.** If two PRs become ready together, the second waits about 24 minutes, so its ready → verdict is about 54 minutes [inferred].
- **Growth past 3 needs more proof pairs.** With 4 physical machines, the only path is macOS VMs, plus Windows VMs if they prove stable (verify). Level 2 is out of reach until then [F34].

### Time to merge [F99]

| PR kind | PR admitted → merged | Note |
|---|---|---|
| Ordinary | About 45–75 minutes | Proof plus one queue run [inferred] |
| Touches a full-suite trigger | About 1.5–3 hours | Full Windows and macOS suites on Win-B / Mac-B before the queue [inferred] |

### Night-time budget for Win-B and Mac-B [F17, G65]

Priority order: revert confirmation and bisect > merge queue (reverts only, outside attended hours) > nightly full suites > red-team > sabotage > A/A runs > coverage maps > debug. Old builds no longer use these machines [G44].

| Job, per machine | Minutes per night [inferred] |
|---|---|
| Full suite, `develop` | 60–120 |
| Full suite, `graph` (decision 33) | 60–120 |
| Revert confirmation and bisect, worst case | About 60 |
| Flake re-runs | About 20 |
| Red-team and sabotage (machine part) | About 60 |
| A/A runs, sampled | 30–60 |
| Coverage maps, own job | 30–60 |
| **Total** | **About 5–8.5 hours of an 8–10 hour night** |

This is tight. What is dropped first when a night overruns: coverage maps, then A/A runs, then sabotage, moved to the next night. The full-suite figures here are the suite alone; the 1.5–3 hours in "Time to merge" includes proof and queue [G65].

### Keeping the machines up [F50, F75, F83]

- **Provisioning spec per OS**, versioned as safety-system files: runner mode (Windows runner runs in the logged-in desktop session), auto-logon, fixed screen resolution and scale, power and sleep off, Mac privacy permissions, antivirus exclusions for the workspace, and a probe that proves the desktop is unlocked.
- **A display on every runner** [G51]: a dummy display plug (or a free virtual display driver – verify) with a fixed resolution; Mac-A runs with its lid open or a dummy display, and battery charge limiting on. Remote Desktop to runners is not used, because it changes the screen. The probe checks resolution, scale and active graphics before each job.
- **Host rules:** runner machines are used for nothing else – no agents, no day-to-day use. The runner user is not an admin and has a strong unique password. Screen lock is replaced by physical security.
- **No disk encryption; the test user logs in automatically** (decision 40). Compensating controls [G37]:
  - no secrets are ever stored on runner disks – runners hold only a one-job registration;
  - every old build is checked against its seal before use, so a tampered disk cannot change the comparison;
  - **if a machine is lost or stolen:** remove its runner in org settings at once (runbook, section 18), tell the agent, and re-register a replacement; nothing else needs changing.
- **The set-up script is readable** [G30]: it is a short list of settings in plain words. Before it changes anything it prints what it will change and asks you to type "yes". After it runs, a check job without admin rights confirms the machine matches the spec.
- OS updates and runner updates wait for a weekly maintenance window. Machines power on by themselves after a power cut.
- A health job every 15 minutes checks each runner. How it learns "online" without admin rights is a check-first item [F74].
- A runner down for more than 4 hours files an issue with a one-page procedure for you.

## 13. Autonomy ladder

| Level | WIP cap | Proofs at once | Merge group | Judge | Unattended overnight | Unlocked by |
|---|---|---|---|---|---|---|
| 0 Now | **3, CI-enforced** [F12, G7] | 1 [G106] | 1 | – | **No** – no admissions and no merges except reverts [G32] | Today |
| 1 Guarded | 3 | 1 | 1 | Advisory | No | M0–M4 exit tests passed; features restart (decision 31) |
| 2 Earned | 5 | 2 – needs a second proof pair [F34] | 2–3 | Blocking once qualified (section 8) | Up to "proof green" | 4 weeks: 0 escapes on listed flows, flake rate under 2%, p90 ready → verdict under 30 min, catch rates published |
| 3 Trusted | 8 | 3+ | 3 | Blocking | Yes | 3 months at level 2; nightly full suites green on 90% of nights |

- **Flake rate** = share of gating test runs classified flaky on the old or new build, per OS, over 7 days [F65].
- The level is stored in a safety-system file, so raising it is a PR you approve [G21]. `scripts/autonomy-report.mjs` checks the caps from CI data only.

What moves the **whole system** down one level [F32]:

| Trigger | Effect |
|---|---|
| A break on a listed flow reaches you or a release | Down one level for 2 weeks; the fix adds a test and one mechanism |
| Two escapes of any kind in a month | Down one level until the monthly report |
| A check's 7-night catch rate falls more than 10 points below its 30-night baseline | Down one level until 7 nights back at baseline [F43] |
| A flaky core test | That platform stops (decision 10, with the decision 34 exception) |
| p90 admitted → verdict over 30 minutes | WIP cap drops one step (3 → 2) for 48 hours. Measured on admitted → verdict, because waiting time is set by the single proof pair [G22] |
| **A tampering attempt** [G21]: a PR fails test integrity or the claim check because it edited protected files or test settings without a claim, or a red-team alarm fires | That session is stopped and its work goes to the lead; you get a notice; two in a month drop the level |

**Escapes are classified mechanically where possible** [F32]: if a bisect finds a culprit merge within 14 days, it is an escape; if the flow also fails on the last release, it was already there. Unclear cases count as escapes and are listed for you.

### Your time [F73, F85, F90]

| When | What | Time [inferred] |
|---|---|---|
| M0–M2, once | Runbook clicks (section 18), including the limited key, two Apps and the approval key | About 4–6 hours in total |
| M0 or M1, once | Editing the core-flow list [G92] | 30–60 minutes |
| M2, once | Setting up 4 machines | About 1–2 hours per machine |
| Build phase (M0–M4) | Approving safety-system PRs as they arrive (decision 36) | About 1.5–3 hours a week |
| Per release | UAT; pushing the signed release tag yourself (with the limited key) | 20–40 minutes |
| Later, each week | Safety-system PRs | About 15–40 minutes |
| Monthly | Plain-words report with spend and the settings-drift line [F90] | 15–20 minutes |
| Every 90 days | Renew the limited key, if chosen | About 5 minutes |
| When a runner fails | One-page procedure | 10–30 minutes |

v3's §2 and §11 figures for "later" did not clearly add up; reconciling them is a check-first item [G102].

### Everything that comes to you [G91]

| Trigger | Where it shows | How often [inferred] | Time | If you are away (decision 16) |
|---|---|---|---|---|
| Safety-system PR | PR card, label `needs-owner` | Several a week in M0–M4 | 5–15 min each | Waits; other work continues |
| Exact revert of a safety-system change | Immediate notice | Rare | 5 min | Flow stays frozen (unless decision F) |
| Mask or fallback renewal | Issue, 7 days before expiry | Monthly | 5 min | Screen drops to text grade |
| Narrowing a platform in a spec | Spec PR | Rare | 5 min | Waits |
| Global change from `graph` | PR card | Rare | 15 min | Waits |
| Unclear escape | Monthly report | Monthly | Included | Counted as an escape |
| Settings drift | Daily notice, monthly report | Should be never | 10 min | Logged |
| Runner down 4 hours | Issue | Rare | 10–30 min | That OS's proofs use the other machine |
| Release UAT and tag | Release issue | Per release | 20–40 min | Release waits |
| Key renewal | GitHub email (verify) | Every 90 days | 5 min | Agents stop pushing when it expires |
| Monthly report | Issue or email | Monthly | 15–20 min | Waits |

## 14. Build order

There is no calendar (decision 41). Agents work milestone by milestone without stopping, and a milestone ends only when its exit test passes. Milestones are in rough order; M1 and M2 may overlap. The real waits are your decisions, approvals and GitHub clicks, machine set-up, and CI run time.

### M0 progress – already built, not merged

On branch `feature/m0-make-red-mean-something` (*measured*: read in its worktree, 12 Dec 2026):

- Playwright retries are 0 in CI, and a trace is kept for every failure.
- `e2e-linux` runs the `electron` project only, on pull requests and on every push to `develop`; `develop` runs are never cancelled.
- A new `e2e-nightly.yml` runs the timing and performance projects each night (decision 26).
- Unit tests run in 4 shards behind one `Unit tests` job, so branch protection is unchanged.
- `docs/testing/flake-ledger.md` records flaky tests.

On branch `feature/m0-safety-claim-card` (*measured*: unit tests and a read-only run against the open PRs, 14 Dec 2026; not yet run in CI):

- `contract/protected-paths.yml` holds the A2 list as path patterns, plus the loosening rules; the items that cannot be seen by path are listed in its header for `owner-approval`.
- The `Safety-system claim` check lets only the oldest ready PR against `develop` or `graph` that changes a protected path pass; drafts do not hold the claim. Advisory until you add it to the required checks. The lead lease is not built yet: it needs the supervisor.
- The `Safety-system card` posts one plain-words comment on each safety-system PR – tightens or loosens, the files, "Try to break it" and the reason – and edits it on every push. No approval box (decision 46).

### Milestones

| Milestone | Contents | Exit test | Check first (decision 35) |
|---|---|---|---|
| **M0 Close the outer holes** | The work above; your M0 runbook steps; limited key and agents' Windows user (if decision A is yes) [G87]; release workflows read signing secrets only from `production-signing` [G1]; `erfana-gate` App and the first trusted check, `owner-approval`, with signature checking [G2, D43]; rulesets; immutable releases [G75]; local guardrails [G29]; supervisor, first version [G9]; lead lease and safety-system claim [G10]; CI check for the WIP cap [G7]; plain-words card [G88]; `Claude-Session:` line as a label [G28] | See "M0 exit test" below | F13, G59, G72, G79, G100, G102 |
| **M1 Lock the gate, Linux** | Trust zones, trigger table and trusted verdict job [F2, G3]; `contract/`; protected-path list [F9]; trusted zone's own dependency list [G74]; split environments [G4]; required workflow or fallback [F36]; test integrity; sticky failures per PR [F3, G12]; worker audit, then 8×2 shards [F47]; scheduler and `admitted` [F15]; queue behaviour of every gate check [G16]; preflight; `erfana-ci` App, ledger and media refs [F72, G77]; workflow hygiene [F81]; red-team suite nightly [G86]; settings drift check | A PR that edits the workflow, a test setting or an npm script cannot change its own verdict (the trusted job that ran is the `develop` one); a PR enters and leaves the queue; a "broken gate" drill shows the revert path [G35]; Linux proof in 15 minutes or less | F5, F8, F30, F37, G61, G66 |
| **M2 Cross-platform** | Provisioning spec with displays [G51]; one-job runners [G71]; runner groups and event-aware fork guard [F70, G43]; hosted old builds with pinned seals [G6, G44, G70]; one build recipe [G63]; per-OS coverage maps [F48]; Windows and macOS core e2e; health job; **timings measured, cold build included** [G45]; works with one Mac until Mac-B is set up [F34] | Timings published; a fork PR is refused on self-hosted runners; a queue run whose self-hosted job is skipped fails `proof-verdict` [G43]; a tampered old build is caught; **each core flow passes 50 of 50 on Win-A and Mac-A before it gates**, promoted one by one [G85] | F20, F46, F74, F76, G5, G54, G55, G56, G64, G93 |
| **M3 First full proof loop** | Determinism kit with launch settings [G50]; text observer on all 3 OSes [F53, G62]; screen tour, capture rule and re-capture [F51, G46, G52]; A/A per machine [G47]; expect files recorded by CI [G13]; `proof-verdict` check; revert first with confirmation [F18, G82] | 50 clean A/A runs per screen per machine (or a fallback grade); first PR proven end to end | – |
| **M4 New-feature proof** | Fail-before per OS, with per-action timeouts and crash signatures [F45, G53, G83]; runtime rules with liveness; scoped mutation, calibrated on 10 past PRs including a crash fix [F49, G83]; checker with its own lane and try-out loop [F44, G20]; native input lane [F57] | Fail-before enforced on every acceptance test. **Features restart** (decision 31) | – |
| M5 Team layer | CI-granted claims [F19, F21, G19]; `claim-check` required [G90]; keyboard owner [F26]; hotspot refactors; pair checks; re-proof; feed hooks [F22, G17]; full supervisor [G9] | WIP cap may rise when a second proof pair exists | – |
| M6 Visual conformance | Card renders, style auditor, vision judge (advisory) | Judge miss rate measured with a confidence bound [F60] | – |
| M7 Depth | Long fuzz, sabotage run, Windows / macOS backfill (decision 28), weekly packaged smoke | Catch rates published | – |

- Features restart when M4's exit test passes (decisions 31 and 41) [F87, F104].
- Starting values, to be reset from data in M4 [F103]: speed check "new no slower than old by more than 15%, median of 5"; declared screens at most 3 / 6 / 10 for small / medium / large issues.

### M0 exit test (redefined for decision 43) [G78]

A test script that runs with your full login cannot prove "the agent cannot push": your login can push. So M0 proves what still holds whoever runs it:

1. **A branch workflow cannot read secrets** [G1]: a workflow pushed to a side branch tries to read the canary secret in `gate` and every former signing secret; all come back empty. No repository-level secret remains.
2. **A fake gate check does not count** [G2]: a side-branch workflow posts `owner-approval` and `proof-verdict` "success" on a PR's latest commit through its built-in token; the PR stays blocked.
3. **A safety-system PR waits for your merge** (decisions 46, 47 – no signing): the agent guard refuses every merge an agent tries (`gh pr merge`, the REST merge call, GraphQL merge, enqueue and auto-merge), run from an agent session. This is a deterrent, because agents use your login.
4. **A fake old build is refused** [G70]: a side-branch workflow seals a fake build; the pinned check rejects it.
5. **Releases cannot be changed** [G75]: uploading to and deleting a file from the latest release fails.
6. **The local deny rules block the listed commands** (section 5), run from an agent session.
7. *Dropped – decision 44 (no limited key).*
8. **10 green Linux e2e runs in a row on `develop`**, or – if check G59 shows that bar is out of reach – zero unexplained failures over 10 runs, every failure fixed or quarantined under the flake-ledger rule.

Each passing attack joins the nightly red-team suite [G86].

### Check-first steps (decision 35)

Each concern below was not proven by a panel. It changes nothing until checked.

| # | Concern | Check | When | If the risk is real |
|---|---|---|---|---|
| F13 | Your approval time is underestimated, and approvals become rubber stamps | Count planned tier-3 PRs in M0–M4; time your first 10 approvals | M0 | The plain-words card is already standard [G88]; add a daily digest of waiting PRs, still approved as they arrive (decision 36) [G24] |
| G59 | 10 fully green runs with retries 0 is out of reach | Measure per-test failure rates over repeated retries-0 Linux runs from the flake ledger | M0 | Use "zero unexplained failures over 10 runs", with flake-ledger quarantine active in M0 (never for core flows) |
| G72 | The PR rule might block or wrongly allow merges with 0 approvals now that reviews are not used | On a scratch repo, set up the M0 ruleset and push a PR from the same account through the queue | M0 | Adjust the PR rule; never fall back to review rules you cannot satisfy |
| G79 | "Repository admin" bypass covers every org owner, and maybe the limited key | List `qodeca` owners and `erfana` admins; check whether a fine-grained key without Administration can use a role-based bypass | M0 | Keep bypass lists empty on `develop` and `graph`; on `main` and `v*` tags use the narrowest bypass that works, or none, and route releases through a PR |
| G100 | The plan narrows decision 11 | Answered by decision G | M0 | If every pre-merge difference must be an issue, CI files one per blocked difference |
| G102 | Owner-time figures do not add up | Recompute "later" weekly time from the section 13 table with stated release and failure rates | M0 | Replace both figures with one derived number |
| F5 | A new push starts a new checker, so an agent can "shop" for a friendlier one | Decide whether `checker.yml` starts a fresh session per push | M1 | Checker tests and objections carry across pushes; at most 3 sessions per PR; code comments stripped from the checker's summary |
| F8 | The checker has no GitHub identity of its own | Confirm the checker reaches the merge decision only through `proof-verdict` from the gate App | M1 | Give the checker its own App identity |
| F30 | "Stale proof" is only a label an agent could remove | Confirm stale state blocks through a required check on the latest commit | M1 | Add a required `proof-fresh` check from the gate App |
| F37 | The runner-group limit may not match PR and queue runs | Spike on the `qodeca` org: a PR run and a queue run are accepted, a branch-edited copy is refused, wildcards work | M1 | Move the gate workflows to `qodeca/erfana-gate`, called pinned to a fixed commit |
| G61 | Proof screenshots on a git branch grow the repo without limit and burden the secret scan | Decide what `proof-media` stores and for how long; check whether the secret scan reads it | M1 | Keep screenshots as workflow artifacts with a retention limit; keep only fingerprints and links in `proof-ledger` |
| G66 | Stored Linux text results for `develop` may have no producer | Confirm whether the queue's full Linux run records the text observer and is kept as the baseline for that commit | M1 | A trusted job runs the full Linux observer suite on every `develop` and `graph` push; add it to the hosted-time table |
| F46 | Windows and macOS proof cannot fit in 30 minutes | Write a cost model (cold build + launch time × tests ÷ workers + screens × 2 builds + fail-before timeouts + focus-lock waits) and compare with M2 timings [G45, G53] | M2 | One app launch per build for the tour; selection size set from measured cost; you decide a revised target (proof wins, decision 9) |
| F74 | The health job needs admin rights to see runners | Check whether a job without admin can tell a runner is online | M2 | A small App with "self-hosted runners: read" only, from a hosted job |
| F76 | Debug slots let agents run code on the proof machines | Define what a debug slot is and which OS user | M2 | Debug is a timed hand-over of the test user's session through a workflow, or a throwaway VM |
| F20 | Claim liveness cannot work without a background timer | Prototype with the supervisor | M2 | Liveness from the latest push, preflight run or open PR [G18] |
| G5 | The untrusted job might run the old build from a folder it can write | Write down where the old build sits on Win-A and Mac-A and which user owns it | M2 | Builder-owned, read-only folder; a launcher outside the test user records the program's fingerprint at launch; sabotage case "PR test rewrites the old build mid-run" |
| G54 | nut.js may now need a paid registry (decision 7) | Check nut.js distribution and licence | M2 | Build a small native input helper (Windows `SendInput`, macOS `CGEventPost`), under the protected-path list |
| G55 | macOS loses the Accessibility grant when the runner updates itself | Let a runner self-update, then run a native key-press job | M2 | Register with self-update off, update in the maintenance window and re-grant; probe a real key press before each native-input job |
| G56 | Only one OS user owns the desktop, but several users share a machine | Name which user's jobs run GUI tests on each machine | M2 | The test user owns the desktop; builders never launch the app; a probe fails GUI jobs outside the desktop session |
| G64 | "Hook change" mode may trigger on most feature PRs | Count recent feature PRs that changed test hooks; define which files are "instrumentation" | M2 | New hooks are allowed without the slow mode; only changed or removed hooks trigger it |
| G93 | The M3 A/A target takes far longer than stated | Count A/A runs per screen per night against the night budget | M2 | Use one A/A rate across the plan, restate how long M3 takes, and reopen F52 |

### The clean month (decision 38)

Decision 17's "a whole month with zero breaks of listed flows" has no deadline. It is measured from when features restart, so it proves something about real work.

## 15. Replay of past breaks

*Predicted, not tested* [F97]. Certain = this plan would have stopped it. Likely = probably.

| Break | Verdict | Why |
|---|---|---|
| #463 Windows terminal paste (`^V`) | Likely once M4 lands [F55, F57] | The paste criterion covers Windows; the native input lane sends a real OS paste |
| #465 terminal collapses to zero width | Likely [F56] | Split, resize and divider-drag fuzz commands with a "width above 0" rule; a split layout in the tour |
| #449 terminal Enter timing on Windows | Likely [F55] | Real terminal tests on Windows per PR via impact selection; full suite before the queue if a trigger area is touched |
| #117 stuck "Saving…" | Likely | Checker's own tests on the real build; fail-before on each OS |
| #78 blank HTML preview | Certain | Screen-structure text changes; preview is in the tour |
| `448f9de2` Reload from Disk crash | Certain | Crash rule; fail-before accepts the recorded crash signature [G83] |
| `71229156` Ctrl+W / Ctrl+S act on every tab | Certain | "One key press handled once" rule |
| `5ad18b61` tree takes Ctrl+C from dialog text | Likely | Focus fuzz; clipboard rule |
| `5eb694f4` Ctrl+Shift+V pastes twice | Certain | Handler-count and clipboard rules |
| #485 tab reopens after reload | Likely | Reload is a fuzz command |
| #486 `.vale/`, `.codex/` deleted | Likely | The file channel sees deletions |
| #493 / #484 real break merged as "the usual red" | Certain | Retries 0; sticky failures [F3, G12] |
| `317817e3` lockfile pushed straight to `develop` | Certain with the limited key; otherwise likely (deny rule only) | Rulesets: no direct push [F25, D43] |
| Two green features broken together | Certain if the clash shows in a checked channel; likely otherwise | Merge queue on combined code; pair checks |
| Silent IPC message change | Certain | Message tap plus shape fingerprint |
| Packaged or native-module break | Likely | Release-candidate and weekly packaged smoke |
| A bug already in `develop` | No, per PR | Backfill in M7, nightly fuzz, your UAT |

## 16. Costs and limits

No budget is set; costs are decided case by case (decision 25), and there is no spend alert (decision 37). The monthly report shows spend [F90].

| Item | Per PR [inferred] | Per day at 15 PRs plus nightly [inferred] |
|---|---|---|
| Hosted Linux time | About 2.5 hours (8 shards) | About 40 hours – free for a public repo; the concurrent-job limit must be checked [F47] |
| Hosted Windows and macOS old builds | None per PR | About 15 minutes per new `develop` or `graph` commit – free for a public repo (*from docs*, GitHub; verify arm64 macOS) |
| Windows machine time | About 24 min proof, plus about 15 min in the queue | Near the limit of 2 machines |
| Mac machine time | Same | Same |
| Checker tokens | About 0.3–0.6 million | About 5–9 million |
| Judge tokens | About 0.1 million | About 1.5 million, plus about 2 million for nightly sabotage |
| One-off hardware | – | Dummy display plugs; a hardware security key if decision C |
| Power | 4 machines always on | – |

What it will not solve:

- **An agent with your admin login.** Without the limited key, GitHub-side controls are deterrents plus next-day detection [D43].
- **Bugs already in `develop`.** Old-vs-new cannot see them.
- **A wrong requirement.** The proof proves the wrong thing.
- **PR code that lies in its own output** [F2]. Reduced by cross-checks, not closed.
- **Pixel identity** may not hold for some screens; those fall back to a weaker text grade.
- **Impact selection can miss** on Windows and macOS; the queue and nightly catch it, up to 24 hours late.
- **The checker can be persuaded.** Reduced by the intent audit, not closed [F42].
- **Judge and checker accuracy are unknown.** Published checker precision elsewhere is about 20% (Meta; a different setting – mutation-guided test generation – so a weak comparison [F97]).

Cut from the first version: deep pair checks, queue splitting, Windows fuzz per PR, a warm app pool, running both builds at once, self-adjusting masks. **The nightly revert bisect is not queue splitting** and is in M3 [F18].

## 17. From root causes to plan parts [F101]

The study [ai-regression-root-cause.md](ai-regression-root-cause.md) ranked causes A–H. Its sections 5–6 are historical; they were answered by this plan and decisions 1–43 (a status note on the study is a recommended follow-up, outside this file [G97]).

| Cause | What addresses it | Dropped from the study, and why |
|---|---|---|
| A No required check runs the real app | Linux full suite and Windows / macOS core flows per PR; retries 0; sticky failures | – |
| B Rules are prose | Gate App checks, trusted verdict job, signed approvals, CI-enforced caps, rulesets (with the limited key), hooks as deterrents | "Must not break" list in `CLAUDE.md`: replaced by `contract/flows.yml` |
| C Tests check assumptions | Fail-before per OS, scoped mutation, checker's own tests, runtime rules | "Test-change approval label": replaced by the test-integrity check and tier 3 |
| D Windows and macOS untested | Self-hosted proof per PR, before the queue and nightly; native input lane | Hosted Windows test runners: decision 5 chose your own machines (hosted machines only build old builds) |
| E Combined features, no keyboard owner | Keyboard owner module, handler-count rule, merge queue, fuzz | – |
| F Agents pick tests | Harness picks; Linux runs all; selection rules can only grow | – |
| G Very large PRs | Expect-file size limits; unfinished mutation blocks | Separate PR-size check: dropped, covered indirectly |
| H Parallel sessions | Supervisor, CI-granted claims, pair checks, re-proof, no stacking at levels 0–1 | – |
| Also dropped | – | Different-provider reviewer (decision 13 chose a fresh Claude session); "real library" tests for xterm and friends and feature flags for rewrites – can return with a big rewrite |

## 18. Owner action runbook

[F73, D43] These steps are yours: some need your full login in the browser, some need your physical presence. Steps marked **(verify)** are ones where we are not sure of GitHub's or Windows' exact menu names, or whether your plan has the feature; an agent confirms them with you before you start. "Repo settings" means <https://github.com/qodeca/erfana/settings>. "Org settings" means <https://github.com/organizations/qodeca/settings>. Never paste a key or secret into a chat with an agent.

### M0 – before agents get new access

1. **Check the GitHub plan** [F36]. Org settings → *Billing and plans*. Note the plan name (Free, Team or Enterprise). **(verify the menu name)**
2. **If decision A is yes – the agents' Windows user** [G87]. Windows Settings → *Accounts* → *Other users* → *Add account* → *I don't have this person's sign-in information* → *Add a user without a Microsoft account*. Name `erfana-agent`, a strong password. Leave it as **Standard user**, not Administrator. **(verify the menu names on your Windows build)**
3. **If decision A is yes – the limited key.** github.com → your picture → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*.
   - Name `erfana-agents`. Expiration: 90 days. Resource owner: `qodeca`. Repository access: *Only select repositories* → `erfana`.
   - Repository permissions: **Contents** read and write; **Pull requests** read and write; **Issues** read and write; **Actions** read; **Checks** read; **Commit statuses** read; **Metadata** read (set automatically). **Workflows**: as decision B says (recommended: no access).
   - Leave **Administration, Secrets, Environments, Variables, Webhooks, Deployments** at *No access*. No account permissions.
   - *Generate token*. If your org requires approval of fine-grained keys, approve it under Org settings → *Personal access tokens* → *Pending requests*. **(verify)**
   - Sign in to the `erfana-agent` Windows user, open a terminal, run `gh auth login --with-token`, and paste the key there – nowhere else. Close the browser tab with the key.
4. **List secrets** [G1]. Repo settings → *Secrets and variables* → *Actions*: write down every repository secret's name (not its value). Do the same in Org settings → *Secrets and variables* → *Actions* for secrets shared with `erfana`. Give the agent the list of names.
5. **Move the release-signing secrets** [G1] – only after the agent's PR that makes the release workflows read them from the environment has been approved and merged.
   - Repo settings → *Environments* → `production-signing` → *Deployment branches and tags* → *Selected branches and tags* → *Add deployment branch or tag rule* → *Ref type: Tag* → `v*`. Keep its required reviewers. **(verify against docs/build/release.md that no release job runs from a branch)**
   - Same page → *Environment secrets* → *Add environment secret*, once per signing secret, same names, values from 1Password.
   - Repo settings → *Secrets and variables* → *Actions* → delete the repository copies of those secrets.
   - The agent then runs a release rehearsal to show signing still works. **(verify how to rehearse without publishing)**
6. **Turn on immutable releases** [G75]. Repo settings → *General* → *Releases* → enable release immutability. **(verify the label)**
7. **Create the gate App** [G2]. Org settings → *Developer settings* → *GitHub Apps* → *New GitHub App*.
   - Name `erfana-gate`. Homepage URL: `https://github.com/qodeca/erfana`. Untick *Webhook → Active*.
   - Repository permissions: **Checks** read and write; **Pull requests** read; **Contents** read; **Metadata** read. **Administration** read only, for the drift check **(verify that read is enough)**. Nothing else.
   - *Where can this GitHub App be installed?* → *Only on this account*. *Create GitHub App*.
   - On the App page: note the App ID; *Generate a private key* (a `.pem` file downloads). *Install App* → `qodeca` → *Only select repositories* → `erfana`.
8. **Create the `gate` environment.** Repo settings → *Environments* → *New environment* → `gate` → *Deployment branches and tags* → *Selected branches and tags* → add `develop` and `graph`. Add secret `GATE_APP_PRIVATE_KEY` (paste the `.pem` file's contents), variable `GATE_APP_ID`, and secret `CANARY` with any random text. Then delete the `.pem` file and empty the Recycle Bin: the key must not stay on your machine.
9. **Register your approval key** (decision C).
   - Hardware key: the agent gives you one command to run in **your** Windows user, which creates the key on the device and asks for a touch. 1Password: create an SSH key in 1Password and set SSH agent approval to *per key, per request*. **(verify the 1Password setting name and that it asks for Windows Hello)**
   - github.com → *Settings* → *SSH and GPG keys* → *New SSH key* → Key type **Signing Key** → paste the public key.
   - The agent opens a PR that adds the public key to `contract/owner-signers`. You approve that PR with the new key; this first approval proves the key works.
10. **Rulesets** [F25, G2, G79]. Repo settings → *Rules* → *Rulesets* → *New ruleset* → *New branch ruleset*.
    - Name `develop – PR and queue only`. Enforcement **Active**. **Bypass list: leave empty.** You can still add yourself in an emergency by editing the ruleset; the change is logged.
    - Target `develop`. Tick **Restrict deletions** and **Block force pushes**.
    - Tick **Require a pull request before merging**, required approvals **0**. Do **not** tick code-owner review or approval of the most recent push (decision 43: you cannot review your own PRs).
    - Tick **Require status checks to pass** → add `owner-approval` with source **`erfana-gate`** once the agent shows it ran green on a PR. Later add `admitted` (M1), `proof-verdict` (M3) and `claim-check` (M5) the same way [G90]. If merges stall after adding one, remove it and tell the agent. **(verify the source picker)**
    - The seven existing checks stay where they are, source GitHub Actions; they are hygiene, not a control.
    - The merge queue stays in the old branch-protection settings. Set its status-check timeout above the measured full-suite time when the agent gives you the number [G49]. **(verify they do not conflict)**
    - *Create*. Repeat for `graph`.
    - `main`: same, but no merge queue, and `owner-approval` is required for every PR into `main`. Releases then land through a PR you approve; the agent updates the release skill to match. **(verify with check G79 whether you need a bypass here)**
11. **Tag rulesets.** *New ruleset* → *New tag ruleset*.
    - `v*`: tick **Restrict creations**, **Restrict updates**, **Restrict deletions**; keep your signed-tag rule. Bypass: **Repository admin**, so you can push release tags – check G79 confirms whether the limited key can use this.
    - `approve/*`: tick **Restrict updates** and **Restrict deletions** only, so you can create approval tags but nobody can move or delete them.
12. **Fork PRs** [F70]. Repo settings → *Actions* → *General* → *Approval for running fork pull request workflows from contributors* → **Require approval for all external contributors**. **(verify the label)**
13. **Default CI permissions** [F81]. Same page → *Workflow permissions* → **Read repository contents and packages permissions**; untick **Allow GitHub Actions to create and approve pull requests**.
14. **Install the local guardrails** [G29]. The agent gives you the managed-settings file. Open a terminal **as administrator** in your own Windows user and copy it to `C:\Program Files\ClaudeCode\managed-settings.json`. **(verify the path)**
15. **Watch the M0 exit run** (section 14). You read the result in its PR, about 10 minutes.

### M1

1. **Required workflow, if your plan has it** [F36]. Org settings → *Repository* → *Rulesets* → *New branch ruleset*. Target repository `erfana`, branches `develop` and `graph`. Add **Require workflows to pass before merging** → `.github/workflows/proof.yml`, ref `refs/heads/develop`. **(verify: the menu path and whether your plan offers it)** If it is missing, tell the agent; the fallback needs no payment (decision 7).
2. **Create the CI writer App** [F72, G4]. As in M0 step 7, name `erfana-ci`. Permissions: **Contents**, **Pull requests**, **Issues** read and write; **Metadata** read; nothing else. Install on `erfana` only.
3. **Two more environments** [G4], both limited to `develop` and `graph` as in M0 step 8: `ci-writer` holding only the `erfana-ci` key, and `analysis-model` holding only the model API key. Delete the `.pem` file afterwards.
4. **Protect the CI data refs** [F72, G77]. After the agent says `erfana-ci` has created `proof-ledger` (and `proof-media`, if check G61 keeps it): *New branch ruleset* → targets those branches → tick **Restrict creations**, **Restrict updates**, **Restrict deletions**, **Block force pushes** → bypass: the `erfana-ci` App only.
5. **Edit the core-flow list** [G92] if not done in M0: the agent's plain-words draft of about 20 flows.
6. **Who may jump the queue** [G81]. The agent tests whether `erfana-ci` and the agents' key can put a PR at the front of the queue, and reports back. **(verify)**

### M2

1. **Runner groups** [F36, F70]. Org settings → *Actions* → *Runner groups* → *New runner group*.
    - `erfana-proof` (Win-A, Mac-A) and `erfana-queue` (Win-B, Mac-B).
    - Repository access: **Selected repositories** → `erfana`; tick **Allow public repositories**.
    - Workflow access: **Selected workflows** → the exact proof workflow paths at `refs/heads/develop`, as the agent lists them after the F37 spike. **(verify: whether "Selected workflows" exists on your plan)**
2. **Set up each runner machine** [G30, G104], one at a time:
    - (a) Plug in the dummy display plug [G51].
    - (b) Sign in with that machine's **admin** account.
    - (c) Run the agent's set-up script. It first lists, in plain words, every change it will make; type "yes" only if the list matches the provisioning spec the agent showed you.
    - (d) The script creates the runner user, turns on its automatic login (decision 40), and installs the one-job runner service.
    - (e) Sign out. From now on the machine logs in as the runner user by itself.
    - (f) The agent runs a check job, without admin rights, that confirms the machine matches the spec.
    - Set up Mac-B when it is available.
3. **Confirm each runner machine is used for nothing else** [F75], and tell the agent which machines back the existing `homelab-macos` runners.
4. **Health-check App, only if check F74 says so.** An App with "self-hosted runners: read" only.

### Ongoing

- Approve every safety-system PR as it arrives (decision 36), as in section 10.
- With the limited key: push release tags yourself, signed, from your own Windows user.
- Renew the limited key before it expires: same page as M0 step 3 → the key → *Regenerate token*; then repeat the `gh auth login --with-token` step in the agents' Windows user.
- Renew or drop expiring masks and fallbacks when asked [F88].
- When a runner is down for 4 hours: follow the one-page procedure in its issue.
- **If a runner machine is lost or stolen** [G37, G71]: Org settings → *Actions* → *Runners* → the runner → *Remove*. Tell the agent.
- **If your approval key is lost**: remove it under github.com → *Settings* → *SSH and GPG keys*; register a new one as in M0 step 9. Safety-system PRs wait until then.

## 19. Open decisions

Recommended option first. Work that does not depend on the answer continues meanwhile.

| # | Decision | Options | Why it matters |
|---|---|---|---|
| A | Should agents use a **limited key** instead of your full GitHub login? [D43, G69, G87] | **Decided: No** (decision 44). **Yes – a fine-grained key on your own account, no admin rights, used only in a separate standard Windows user for agents (recommended)** – it turns GitHub's rules into real controls / No – agents keep your full login; every GitHub-side control is a deterrent plus next-day detection | Without it, an agent could change any rule in this plan. With it, you push release tags yourself, renew the key every 90 days, and run agents from a second Windows user |
| B | May the agents' key **edit CI workflow files**? [G69] | **Decided: Yes, directly** (decision 45). **No – agents put workflow changes in `ci-proposals/`; after your signed approval, `erfana-ci` copies them into place (recommended)** – a pushed branch can then never run a new workflow / Yes – rely on locked secrets and App-only checks | A workflow pushed to any branch runs at once, before any review. Locked secrets and App checks limit the damage; "no" removes it |
| C | Which **approval key** do you use? | **Decided: no signing at all; your normal merge approves** (decisions 46, 47). **A hardware security key that needs a touch for every signature (recommended)** – the signature itself proves you were there / 1Password SSH key set to ask on every request – free, but presence is a setting, not proof, and Windows Hello per request is not verified | Your approval is the last line of defence for the safety system (decision 30) |
| D | How should decision 21's cap be read? [G8] | **Decided: the recommended option** (decision 48). **At most 1 PR in proof (equal to proof pairs) and at most 3 pieces of agent work in progress, drafts included (recommended)** / at most 1 open agent PR until a second proof pair exists | Decision 21 says the cap is never above free proof slots (1 today); decision 9 says start at 3 |
| E | Should **every** merge-queue group run the full Windows and macOS suites? (decision 23) [G23, G49] | **Decided: the recommended option** (decision 49). **No – full suites run before the queue for trigger-area PRs, and nightly for everything; the queue runs the rest (recommended)** – this is an amendment to decision 23 / Yes – every group, which cuts merges to a few a day [inferred] and needs a queue timeout of several hours | Decision 23 says full suites run "in the merge queue and nightly"; v3 ran them only for trigger areas without asking |
| F | May CI revert a **safety-system change** without waiting for you? [G35] | **Decided: the recommended option** (decision 50). **Yes, only an exact undo of a safety-system change merged in the last 72 hours, proven identical to the state before; you are told at once (recommended)** / No – every such revert waits for you, and work on that flow stays frozen while you are away | Decision 30 sends every safety-system change to you; decision 32 says reverts are automatic |
| G | Is a difference **caught before merge** a "break" under decision 11? [G100] | **Decided: the recommended option** (decision 51). **No – it is blocked and logged in the proof; only breaks that reach `develop`, a release or you get a `regression` issue (recommended)** / Yes – CI files an issue for every blocked difference | Decides how many issues get filed and what the monthly report counts |

## 20. Answered decisions

The six questions put to you in v3 were answered on 12 Dec 2026 [G36, G98]. They are decisions 36–41:

| Question in v3 | Your answer | Decision |
|---|---|---|
| Vision judge advisory until measured? | Yes, advisory until its miss rate is measured (in M6) | 39 |
| Which month counts for the success target? | No deadline for the clean month | 38 |
| Runner disks: encryption and auto-logon? | No disk encryption; the test user logs in automatically (compensating controls in section 12) | 40 |
| How to approve safety-system PRs? | As they arrive | 36 |
| Spend alert? | No alert; spend only in the monthly report | 37 |
| Time-box for the feature pause? | No time-box and no calendar | 41 |

Also recorded since v3: decision 42 (temporary switch back to your account) and decision 43 (no second account), which replaces decisions 8 and 42. Decision 13's clause that the checker approves changes to locked core tests is superseded by decision 30 [G41].

## Appendix A: technical design

For engineers and agents. Paths marked "new" do not exist yet.

### A1. Jobs, trust zones and triggers [F1, F2, F44, F69, F81, G3, G4]

| Zone | Jobs | Runs | Rights |
|---|---|---|---|
| U – untrusted | Build and test PR code: e2e shards, unit shards, A/B tour, fail-before, checker-written tests, mutation, fuzz | PR test-merge code, on hosted Linux and as an unprivileged OS user on one-job self-hosted runners | `permissions: contents: read`; `persist-credentials: false`; no secrets; no `id-token`; `npm ci --ignore-scripts` from a trusted read-only cache, then rebuild only allow-listed native modules (node-pty, electron) [F71, G45]; uploads raw data only |
| K – keyed | Checker session, vision judge, classifier | Model calls only; never executes PR code | Model API key from `analysis-model` only [G4]; reads artifacts by digest; no write tools. The "model API only" network limit is **not enforced** on hosted runners – stated plainly; sabotage case: PR text asking the checker to print environment variables [G4] |
| T – trusted | Verdict, `owner-approval`, `admitted`, scheduler, reverify, revert, ledger, drift check | `develop` code only, on GitHub-hosted runners | Own manifest and lockfile `scripts/proof/package.json` (new), installed with `--ignore-scripts`, never importing `src/**` [G74]; validates every artifact against a schema; recomputes all comparisons; posts checks with an `erfana-gate` installation token; writes with an `erfana-ci` token |
| B – builder | Old-build production | `develop` / `graph` code, GitHub-hosted `windows-latest` and arm64 macOS [G6, G44] | `id-token: write`, `attestations: write`; seals only the bytes it built, keyed by branch and commit [F1, G70] |

Triggers and sources [G3]:

| Zone | Trigger | Workflow file loaded from | Environment | Binds its inputs by |
|---|---|---|---|---|
| U | `pull_request`, `merge_group`, `schedule` | The PR (untrusted by design) | None | – |
| K | `workflow_run` after U completes | `develop` (GitHub runs `workflow_run` from the default branch – *from docs*, verify) | `analysis-model` | Run ID and head commit of the U run; artifact digests |
| T | `workflow_run` after U completes; scheduler on `schedule` or `workflow_dispatch` | `develop` | `gate`, `ci-writer` | Checks the U run's `job_workflow_ref` and head commit match the PR; artifact digests; never checks out PR code |
| B | `push` to `develop` or `graph` | That branch | None needed | Its own commit |

- Gate check source: every gate check is created through the `erfana-gate` App; rulesets require that App as the source [G2].
- Seal check: `gh attestation verify <file> --repo qodeca/erfana --signer-workflow qodeca/erfana/.github/workflows/<builder>.yml --source-ref refs/heads/develop` (or `graph`); the check in U is advisory, T re-checks and records both [G70].
- Event-aware fork guard [G43]: `if: (github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository) || github.event_name == 'merge_group' || (github.event_name == 'schedule' && github.ref == 'refs/heads/develop')`. A separate trusted check refuses fork content in merge groups. The verdict treats a skipped or missing platform result as FAIL.
- Self-hosted runners are one-job registrations (`--ephemeral`, or just-in-time configurations) with the runner program installed under an account the job user cannot write to; the workspace, temp folders, writable caches and leftover processes are wiped after every U job anyway [F1, G71].
- Workflow hygiene: actions pinned by SHA; job-level least permissions; no `pull_request_target`, and no `workflow_run` that checks out PR code in a privileged job; `zizmor` and `actionlint` in the required `Lint` job [F81]. Bypass lists are empty on `develop` and `graph`; under decision 43 the only bypass identity left is your account, which is also the agents' unless decision A.
- Sticky failures [F3, G12]: results keyed by tree hash **and** tracked per PR across trees. A test that failed on any earlier tree of the PR counts green only if the files it covers changed, or it passes N/N re-runs on both builds (N = 5 [inferred starting value]). The proof shows attempts per PR and per tree.

### A2. Protected-path list (tier 3) [F2, F9, F11, F39, F62, F64, F71]

One file, `contract/protected-paths.yml` (new), feeds `risk-tier.mjs`, `owner-approval` and the safety-system claim. `CODEOWNERS` no longer gates [D43].

- `.github/**`, `ci-proposals/**` (new, decision B), `contract/**` including `contract/owner-signers` and the expected-settings file, `scripts/proof/**`, `e2e/proof/**`, `e2e/fixtures/**`, `e2e/screenshots/**`
- `playwright*.config.ts`, `vitest*.config.*`, `stryker*.config.*`, `.gitleaksignore`
- `src/shared/testing/**`, the IPC tap in `src/main/ipc/registry.ts`
- `.claude/**`, every `**/CLAUDE.md`, `AGENTS.md`, `SDLC.md`, `CODE_REVIEW.md`, `docs/claude-code/**`, `docs/testing/ai-agent-operating-model*.md`, skill files, hooks, the managed-settings file
- Runner set-up and provisioning scripts, `build/**`, `electron-builder.yml`, release config, the autonomy-level file [G21]
- Not by path (found by `owner-approval`): any diff to a design card with `status="decided"` or a change to that status; dependency changes to Playwright, Vitest, Stryker, fast-check, electron, electron-builder; plugin version pin
- Loosening keys, always labelled "loosens": `masks.yml`, `quarantine.yml`, any `allow` / `exclude` / `skip` key, any new or changed workflow [F82]

### A3. Components (changes from v3 only)

| # | Component | Change |
|---|---|---|
| K0 | `contract/` | Adds `owner-signers` (allowed signers with the "touch required" option for hardware keys) and the expected GitHub settings for the drift check [D43] |
| K1 | Gate | Checks posted through `erfana-gate` [G2]; trigger table (A1) [G3]; required workflow if the plan allows, else fallback: a trusted check that verifies `job_workflow_ref` of each reporting run [F36] |
| K2 | Test integrity | Also flags `testIgnore`, `grep`, project and config edits [F2]; expect entries compared with differences seen in any earlier CI run for the same issue [G13] |
| K4 | Old-build cache | GitHub-hosted builder zone, sealed, verified with the pinned signer workflow; on self-hosted machines a builder-owned read-only folder [G5, G6, G70] |
| K5 | Text observer | Runs on all 3 OSes (selected tests and core flows on Windows and macOS); channels gate per OS only after passing that OS's text A/A [F53, G62] |
| K6 | A/B tour | One launch per build **for the tour only**, with a verified reset between screens; fail-before runs in its own fresh launches; fixed order; quiescence hook; warm-up launch; fresh `userData`; A/B/A/B re-capture [F51, G46, G48, G52] |
| K7 | Launch flags (new) | `--force-color-profile=srgb`, `--force-device-scale-factor` fixed per machine, `--disable-lcd-text`, a fixed GPU mode, fixed terminal renderer, cursor blink off; recorded in the proof [G50] |
| K8 | Runtime rules | Instrumentation hashed; base and head must match, else "hook change" mode [F62]; additive hooks pending check G64 |
| K10 | Fail-before | Proof config sets `use.actionTimeout` and `expect.timeout` (5–10 s [inferred]) on the old build; "feature absent" = first action timeout [G53]; crash accepted only when it matches the signature in a linked `regression` issue, captured by T [G83]; `kind: characterization` tests pass on both builds and are mutation-checked [F45, F61] |
| K12 | Checker | Zone K; its draft tests run in U against both builds and it sees only outcomes, then finalises [G20]; objection → second blind checker [G20]; tests land via CI follow-up PR [F29] |
| K15 | Vision judge | Gate on the Clopper-Pearson 95% upper bound below 5%; varied, versioned defect corpus including real escapes; false-alarm rate measured [F60]; verdict does not wait for it [G103] |
| K17 | Flake ledger | N = 5 old + 5 new [inferred]; new N/N-pass-old and mixed-new = new race (block); both mixed = existing flake; quarantine max 8, 14 days, **never for tests in `contract/flows.yml`**, checked mechanically [F4, F6, G84]; all re-runs go through the scheduler [G60] |
| K18 | Sabotage and red-team | Adds the M0 exit attacks, "skipped self-hosted job", "tampered old build mid-run", "checker asked to print secrets", "tier-2 dependency bump touching a module the verdict imports" [G4, G5, G43, G74, G86] |
| K19 | Proof record | `proof-verdict` check-run output is the record; comment is a copy [F69]; passed / failed / skipped per OS [G67] |
| K22 | Native input lane | Real OS input for core copy, cut, paste; tool chosen after check G54; Accessibility grant probed before each job [F57, G55] |
| K23 | Scheduler | First in, first out per request; attempt limits and back-off; all proof-pair work goes through it; order in an `erfana-ci` ref [F15, F33, G15, G33, G60] |
| K24 | Revert bot | Confirmation re-runs before bisect; repeated runs at each bisect step; revert stacks; `erfana-ci` opens the revert PR [F18, G34, G82] |
| K25 | Settings drift check (new) | Nightly T job reads rulesets, environments, Actions settings and App installations with a read-only App token and compares them with `contract/` [D43] |
| K26 | Supervisor (new) | Runs in the agents' Windows user; roles, session counts, wake-ups, restarts, claim hand-over, token limits [G9] |
| K27 | Approval checker (new) | `owner-approval`: fetches `approve/pr-<N>` tags, runs `ssh-keygen -Y verify` against `contract/owner-signers` on `develop`, requires the tag to point at the PR's head commit [D43] |

### A4. Team layer (changes from v3 only)

| Mechanism | Implementation |
|---|---|
| Claims | Requested by label or comment; granted by the scheduler, which writes `refs/claims/<x>` with `erfana-ci`; agent-pushed refs with `--force-with-lease=refs/claims/<x>:` (must not exist) and read-back are the fallback only; life tied to an open PR [F19, G18, G19] |
| Lead | `refs/claims/role-lead`, same rules; writes assignments only – queue order belongs to the scheduler [F21, G15] |
| Feed | `SessionStart` hook plus a hook before push and PR commands, injecting ledger deltas as quoted data; `.proof/` in `.gitignore`; CI preflight is the real check on changed files and their surfaces [F22, G17] |
| Caps | WIP: open agent PRs including drafts plus active builder sessions ≤ level cap, counted by `Claude-Session:` line and branch prefix; admitted: proofs at once ≤ proof pairs; "waiting for owner" counted separately [G7, G11] |
| Issues | Only issues labelled `ready-for-agent` by you, plus `regression` issues from a recorded break; label adds by agents are blocked locally and flagged from the audit log where it marks the limited key (verify) [F77, G14] |
| Exemptions | `erfana-ci` PRs skip `admitted`, `claim-check` and attended hours; the `Claude-Session:` line is report-only [G27, G28] |

### A5. Expect file and flake policy (changes from v3 only)

- CI records the expect file at the first `ready-for-proof` request, keyed by issue across branches, and flags later additions [G13].
- Entries may name a region (selector or structure-snapshot box) [G68].
- A pre-merge mismatch blocks and is logged in the proof; it is not a `regression` issue (decision G) [F89].
- Starting limits: declared screens ≤ 3 / 6 / 10 for S / M / L issues; timing check "new no slower than old by more than 15%, median of 5" – both reset from data in M4 [F103].
- **Five unknowns are measured before they gate** [F102]: Windows and macOS durations, pixel stability, text-channel stability [F53], judge miss rate, impact-selector misses. Per-OS core-flow stability is a sixth, measured in M2 [G85]. Checker precision is published but does not gate.

### A6. Repo facts checked

- *Measured* (read in the repo, 12 Dec 2026): on `develop`, `playwright.config.ts` has `retries: process.env.CI ? 2 : 0`, caps workers at 2 and sets a 60-second test timeout with no action timeout [F47, G53]; `.github/CODEOWNERS` is `* @marcinobel`; `e2e-linux.yml` runs on `pull_request` only. On `feature/m0-make-red-mean-something`: retries 0, traces kept on failure, unit tests in 4 shards.
- *From docs*: `develop` has a merge queue with a 60-minute check timeout and seven required checks, without `enforce_admins` (docs/ci.md) [G49]; five of `main`'s seven checks accept any source (docs/build/release.md) [F68]; every release secret is a repository-level secret, and `production-signing` holds none of its own (docs/build/release.md) [G1].
- *Facts given by you:* agents work as `marcinobel`, an org admin, from your own Windows machine (decision 43); 4 physical test machines; arm64-only macOS build.
- *Git history*: v3 and decision rows 30–43 were committed on 12 Dec 2026, which settles the date question [G40].

### A7. Identity mechanics [D43]

- **Approval tag:** `git tag -s approve/pr-<N> <head-SHA> -m "approve PR <N>"`, then `git push origin approve/pr-<N>`, run in your own Windows user with `gpg.format=ssh` and your approval key. A newer push to the PR makes the tag stale; you sign a new one (`approve/pr-<N>-2`).
- **Verification:** `ssh-keygen -Y verify -f contract/owner-signers -I marcinobel -n git`; for hardware keys the allowed-signers entry carries the option that requires user verification, so a signature made without your touch or PIN is refused.
- **1Password on Windows:** the SSH agent listens on a named pipe; whether another Windows user can connect to it must be checked (verify). If it can, a request from the agents' user would raise a prompt on your desktop – deny anything you did not start.
- **Why rulesets are not enough alone:** a ruleset is only as strong as the weakest identity that can edit it. Under decision 43 that is your login; the limited key moves the agents off it.

## Appendix B: review history

### B1. What the first panel changed (v2 → v3)

| Area | v2 | v3 | Finding |
|---|---|---|---|
| Who produces the verdict | The same job that ran the pull request's code | A separate trusted job that runs only `develop` code and recomputes everything from raw results | F2, F44, F69 |
| The "old" build | A cache on the runner, writable by the same user that runs PR code | Built by a trusted job, sealed (attested), checked against its seal before every run | F1 |
| Server-side rules | Agent settings "block" a push; nothing on GitHub | Rulesets on `develop`, `main`, `graph` and release tags | F25, F68, D33 |
| Safety-system approvals | Checker approves "tightening", you approve "loosening" | You approve every change (decision 30) | F7, F82 |
| Open-PR arithmetic | "About 3 slots" from a wrong formula | One proof at a time today; cap 3 counts open PRs, not slots | F14, F34 |
| Admission | GitHub "concurrency groups" (which cancel waiting runs) | Draft PRs plus a CI scheduler; a required check refuses PRs it did not admit | F15 |
| Feature restart | After M3 | After M4 | F87, D31 |
| Breaks after merge | Fixer takes the issue first | Revert first, then fix; your daily build only updates when its core flows pass | F18, D32 |
| Flaky core test | All merges on that platform stop | Same, but a PR that fixes the cause may still merge | F84, D34 |
| Re-running until green | Not covered | A failure sticks to the code; re-runs carry it forward | F3, F4 |
| Fail-before rule | Must fail with an assertion error | A timeout on the old build also counts as "feature absent"; a crash does not | F45 |
| Machines | "4 runners" | 2 Windows OptiPlex, 2 Apple Silicon Macs, arm64-only macOS build | F34, F50, F75, F83 |
| Owner workload | "About 10–20 minutes a week" | Build phase about 1.5–3 hours a week; later about 30–60 minutes [inferred] | F13, F73, F85 |

### B2. First-panel findings (F)

Applied = in v3. Rows marked "v4:" were changed again by decision 43 or the second panel.

| # | Severity | Ruling | What was done |
|---|---|---|---|
| 1 | critical | confirmed | Applied: sealed old builds from a trusted job, digest check, runner wipe, sabotage case. v4: builders GitHub-hosted, signer workflow pinned [G6, G70] |
| 2 | critical | confirmed | Applied. Roles disagreed: direct tool calls vs full trust-zone split. Both applied; the split is the main fix |
| 3 | high | confirmed | Applied: failures stick to code content; attempts shown. v4: also per PR [G12] |
| 4 | high | confirmed | Applied: flakes classified on old and new build |
| 5 | high | not proven | Check first (M1) |
| 6 | high | confirmed | Applied: checker only tightens; quarantine for old flakes; blind second checker; narrowing to you |
| 7 | high | confirmed | Applied via decision 30 |
| 8 | high | not proven | Check first (M1) |
| 9 | high | confirmed | Applied: one protected-path list. v4: it no longer generates CODEOWNERS – `owner-approval` uses it [D43] |
| 10 | high | confirmed | Applied: spec criteria tier 1 with a different checker; narrowing to you |
| 11 | high | confirmed | Applied: decided cards tier 3 via `owner-approval` |
| 12 | high | confirmed | Applied: cap 3 enforced by CI; no overnight runs at level 0. v4: WIP cap includes drafts [G7] |
| 13 | medium | not proven | Check first (M0). v4: fallback matches decision 36 [G24] |
| 14 | high | confirmed | Applied: two limits; corrected throughput |
| 15 | high | confirmed | Applied: drafts + scheduler + `admitted` check |
| 16 | high | confirmed | Applied: known-failures list. v4: full suites before the queue [G49] |
| 17 | medium | confirmed | Applied: night budget and priority order; sampled A/A |
| 18 | high | confirmed | Applied via decision 32. v4: confirmation before bisect [G82] |
| 19 | high | confirmed | Applied: "must not exist" push plus read-back. v4: fallback only; CI grants claims [G19] |
| 20 | medium | not proven | Check first (M2) |
| 21 | medium | confirmed | Applied: lead lease (v4: from M0) |
| 22 | medium | confirmed | Applied: session-start hook; `.proof/` ignored; preflight check |
| 23 | low | rejected | Not applied (B3) |
| 24 | high | confirmed | Applied: agent host. v4: rewritten for decision 43 – limited key and agents' Windows user |
| 25 | critical | confirmed | Applied: rulesets on `develop`, `graph`, `main`, `v*`. v4: a control only with the limited key [D43] |
| 26 | medium | confirmed | Applied: keyboard owner module and lint rule (M5) |
| 27 | medium | confirmed | Applied: no stacking at levels 0–1 |
| 28 | medium | confirmed | Applied: blocked-PR lifecycle |
| 29 | medium | confirmed | Applied: CI follow-up PR at the front of the queue |
| 30 | medium | not proven | Check first (M1) |
| 31 | medium | confirmed | Applied. v4: CI records the expect file [G13] |
| 32 | medium | confirmed | Applied: system-wide level; mechanical escape rules |
| 33 | medium | confirmed | Applied: scheduler respects attended hours. v4: queue pauses too [G32] |
| 34 | medium | confirmed | Applied: decision 29 machines, one-Mac start, VM path |
| 35 | medium | confirmed | Applied: old = `develop` now, new = test merge |
| 36 | high | confirmed | Applied: plan check in M0, proof in M1, fallback |
| 37 | high | not proven | Check first (M1 spike) |
| 38 | medium | rejected | Not applied (B3) |
| 39 | medium | confirmed | Applied: agent-instruction docs tier 3 |
| 40 | low | confirmed | Applied: plugin pinned; updates tier 3 |
| 41 | medium | confirmed | Applied: hole 1 "partly closed". v4: open by design (decision 43) |
| 42 | medium | confirmed | Applied: intent audit defined |
| 43 | low | confirmed | Applied: catch-rate drop rule |
| 44 | high | confirmed | Applied: checker lane split from PR code |
| 45 | high | confirmed | Applied: timeout counts as "feature absent"; crash does not. v4: matching crash signature accepted [G83] |
| 46 | high | not proven | Check first (M2) |
| 47 | high | confirmed | Applied: 8×2 shards; raise workers after audit |
| 48 | high | confirmed | Applied: per-OS coverage maps by changed lines |
| 49 | high | confirmed | Applied: blocking mutation only for unit-testable code; calibration first |
| 50 | medium | confirmed | Applied: provisioning spec |
| 51 | medium | confirmed | Applied: capture rule; build-to-build A/A |
| 52 | medium | rejected | Not applied (B3); reopened as check G93 |
| 53 | high | confirmed | Applied: noise cleaning; text A/A; gate only stable channels |
| 54 | medium | confirmed | Applied: fuzz failures replayed on old build |
| 55 | medium | confirmed | Applied: #463 and #449 re-graded |
| 56 | medium | confirmed | Applied: split, resize, divider commands |
| 57 | medium | confirmed | Applied: native input lane in M4 |
| 58 | medium | confirmed | Applied: staleness check plus follow-up PR |
| 59 | medium | confirmed | Applied: auditor scope narrowed |
| 60 | medium | confirmed | Applied: confidence bound, varied corpus, false-alarm rate |
| 61 | medium | confirmed | Applied: "acceptance tests", plus characterization tests |
| 62 | medium | confirmed | Applied: hook versions must match |
| 63 | low | rejected | Not applied (B3) |
| 64 | low | rejected | Not applied (B3); baseline screenshots protected under F9 |
| 65 | low | confirmed | Applied: flake-rate definition |
| 66 | low | confirmed | Applied: checker tests run on Windows / macOS when the criterion names them |
| 67 | medium | confirmed | Applied: "about 840–860" |
| 68 | critical | confirmed | Applied: checks bound to GitHub Actions. v4: replaced – gate checks only from the `erfana-gate` App [G2] |
| 69 | high | confirmed | Applied: `proof-verdict` decides; the comment is a copy |
| 70 | high | confirmed | Applied: fork guard, approval setting, test. v4: guard made event-aware [G43] |
| 71 | medium | confirmed | Applied in part: gate-tool updates tier 3; others tier 2 with review and no install scripts. Declined: all dev dependencies tier 3 |
| 72 | medium | confirmed | Applied: app-only writes; data fence |
| 73 | high | confirmed | Applied: section 18 |
| 74 | medium | not proven | Check first (M2) |
| 75 | medium | confirmed | Applied: host rules; encryption answered by decision 40 |
| 76 | medium | not proven | Check first (M2) |
| 77 | medium | confirmed | Applied: `ready-for-agent`; fenced text; no write tools for checker and judge |
| 78 | high | confirmed | Applied via decision 33 |
| 79 | low | confirmed | Applied: deny rules are a second layer. v4: called deterrents [G29] |
| 80 | low | confirmed | Applied: required `Claude-Session:` line. v4: a label for counting, not a blocking check [G28] |
| 81 | low | confirmed | Applied: workflow hygiene |
| 82 | high | confirmed | Applied in reduced form: all go to you (decision 30); per-file list labels "tightens" or "loosens" |
| 83 | high | confirmed | Applied: failover, power, updates, down procedure |
| 84 | high | confirmed | Applied via decision 34. v4: 60 of 60 instead of 20 of 20 [G58] |
| 85 | high | confirmed | Applied: bootstrap trust model |
| 86 | medium | confirmed | Applied: code-owner review in rulesets. v4: replaced by signed approvals – you cannot review your own PRs [D43] |
| 87 | high | confirmed | Applied via decision 31; no time-box (decision 41) |
| 88 | medium | confirmed | Applied: renewal notice; text-only grade on expiry |
| 89 | medium | confirmed | Applied: `regression` only after merge (decision G confirms the reading) |
| 90 | medium | confirmed | Applied: spend in monthly report; no alert (decision 37) |
| 91 | low | confirmed | Applied: possible escapes by default |
| 92 | high | confirmed | Applied: holes close across M0–M4 |
| 93 | medium | confirmed | Applied: no pointers to answered questions |
| 94 | medium | rejected | Not applied (B3) |
| 95 | medium | confirmed | Answered by decision 39 |
| 96 | medium | confirmed | Applied: glossary; machine names |
| 97 | medium | confirmed | Applied: measured / inferred tags |
| 98 | medium | confirmed | Applied: "ready" defined |
| 99 | medium | confirmed | Applied: time-to-merge table |
| 100 | medium | confirmed | Answered by decision 38 |
| 101 | medium | confirmed | Applied: section 17 |
| 102 | low | confirmed | Applied: five unknowns (A5) |
| 103 | low | confirmed | Applied: starting values |
| 104 | low | confirmed | Applied: M7 has an end |
| 105 | low | confirmed | Applied in part: bottom line leads, owner actions in one place |
| 106 | low | confirmed | Declined: it edits the study file, outside this task. Recommended follow-up: a status note at the top of the study |

**Totals (first panel, as of v3):** applied 88, needs decision 2 (since answered), declined 1, check first 9, rejected 6 – 106 in all.

### B3. First-panel rejected findings

| # | Finding | Reason |
|---|---|---|
| 23 | The change feed covers only merged work, not work in progress | (Reason inferred from the verifier's evidence.) Claims and `claim-check` already make in-progress work on exclusive areas visible before it merges |
| 38 | Fixers cannot reproduce Windows-only bugs under the Docker rule | The plan already gives fixers debug time on real Windows and Mac machines; "agents will route around the rule" is a prediction, not shown |
| 52 | The 50-run A/A ramp clashes with M3 | (Reason inferred from the verifier's evidence.) At 5 runs a night, 50 runs take about 10 nights. v4: reopened as check G93 |
| 63 | The Playwright clock does not control main-process timers | The repo already routes main-process time through `src/shared/clock.ts`, `mainClock.ts` and `clockHook.ts` |
| 64 | The fate of the existing visual test project is unstated | Stored screenshots stay as the release-only check; the narrow gap left is fixed under F9 |
| 94 | Decisions taken by Claude are shown as yours | The plan and decisions file already label each one "recommended option, taken by Claude; the owner can change it" |

### B4. Second-panel findings (G)

Applied = in v4. Moot = the finding's fix relied on the dropped agent account (decision 43); what replaces it is named. Check first = section 14. Needs decision = section 19.

| # | Severity | Ruling | What was done |
|---|---|---|---|
| 1 | critical | confirmed | Applied: signing secrets into `production-signing` opened only by `v*` tags; release workflows changed first; secrets inventory; canary test (M0 runbook 4–5). A control only with the limited key |
| 2 | critical | confirmed | Applied: `erfana-gate` App posts every gate check; rulesets require that source; fake-check attack in the M0 exit test |
| 3 | high | confirmed | Applied: trigger and source table (A1); M1 exit test compares the trusted job that ran |
| 4 | high | confirmed | Applied: separate `analysis-model`, `ci-writer` and `gate` environments; network limit stated as not enforced; sabotage case |
| 5 | high | not proven | Check first (M2) |
| 6 | high | confirmed | Applied: GitHub-hosted builders by default |
| 7 | high | confirmed | Applied: WIP cap including drafts and sessions, counted by label (decision 43) |
| 8 | high | confirmed | Needs decision D |
| 9 | high | confirmed | Applied: agent runtime and supervisor (M0 first version) |
| 10 | high | confirmed | Applied: lead lease and a safety-system claim from M0 |
| 11 | medium | confirmed | Applied: "waiting for you" state with its own limit |
| 12 | high | confirmed | Applied: failures tracked per PR across trees |
| 13 | high | confirmed | Applied: CI records the expect file per issue; earlier differences compared; stated as a declaration |
| 14 | medium | confirmed | Applied, changed for decision 43: one rule (you label); deterrent plus audit-log detection, since GitHub cannot tell you and the agents apart |
| 15 | medium | confirmed | Applied: scheduler owns queue order |
| 16 | high | confirmed | Applied: queue meaning of every gate check; M1 exit case |
| 17 | medium | confirmed | Applied: hook before push and PR commands; CI preflight on changed files |
| 18 | medium | confirmed | Applied: claim life tied to the PR |
| 19 | medium | confirmed | Applied: CI-granted claims; agent refs called coordination only |
| 20 | high | confirmed | Applied: checker try-out loop and dispute path |
| 21 | medium | confirmed | Applied: tampering-attempt trigger; level in a safety-system file |
| 22 | medium | confirmed | Applied: throttle on admitted → verdict; step 3 → 2 |
| 23 | medium | confirmed | Needs decision E |
| 24 | medium | confirmed | Applied: F13 fallback matches decision 36 |
| 25 | high | confirmed | Applied: three clocks reported |
| 26 | low | confirmed | Applied: tier 2 from linked `regression` issues and files; prefix only raises |
| 27 | high | confirmed | Applied, changed for decision 43: `erfana-ci` PRs exempt; the `Claude-Session:` check is report-only |
| 28 | low | confirmed | Moot under decision 43 (the fix registered a key on the dropped agent account). Replaced: the line is a counting label; proof comes from App checks and your presence signature |
| 29 | medium | confirmed | Applied: managed-settings file installed by you; called a deterrent |
| 30 | medium | confirmed | Applied: readable script, confirmation, post-run check |
| 31 | low | confirmed | Applied: classifier role |
| 32 | low | confirmed | Applied: queue pauses outside attended hours, reverts excepted |
| 33 | medium | confirmed | Applied: first in, first out; attempt limits; back-off |
| 34 | low | confirmed | Applied: revert stacks, freeze, reverts first for the proof pair |
| 35 | medium | confirmed | Needs decision F; immediate notice and "broken gate" drill applied |
| 36 | high | confirmed | Applied: decisions 36–41 shown as answered everywhere |
| 37 | low | confirmed | Applied: decision 40 recorded with compensating controls and a lost-machine step |
| 38 | medium | confirmed | Applied: date maths removed |
| 39 | medium | confirmed | Applied: weeks and dates removed from owner-facing text and runbook headings |
| 40 | low | not proven | Applied: settled by you and by git history – dates corrected to 12 Dec 2026 in both files |
| 41 | medium | confirmed | Applied: decision 13's clause marked superseded |
| 42 | low | confirmed | Applied: strengths kept |
| 43 | high | confirmed | Applied: event-aware guard; missing result = FAIL; sabotage case |
| 44 | high | confirmed | Applied: hosted old builds; wait reported in ready → verdict |
| 45 | high | confirmed | Applied: cold build in the cost model; trusted read-only dependency cache |
| 46 | high | confirmed | Applied: A/B/A/B re-capture; capture noise not sticky |
| 47 | high | confirmed | Applied: A/A per machine |
| 48 | high | confirmed | Applied: one launch for the tour only, with resets; fail-before in fresh launches |
| 49 | high | confirmed | Applied: full suites before the queue; queue timeout in the runbook |
| 50 | medium | confirmed | Applied: fixed launch flags (K7) |
| 51 | medium | confirmed | Applied: display plugs, lid rule, no Remote Desktop, display probe |
| 52 | medium | confirmed | Applied: quiescence hook, warm-up, fresh settings folder, fixed order |
| 53 | medium | confirmed | Applied: action and expect timeouts; cost model terms |
| 54 | medium | not proven | Check first (M2) |
| 55 | medium | not proven | Check first (M2) |
| 56 | medium | not proven | Check first (M2) |
| 57 | medium | rejected | Not applied (B5) |
| 58 | medium | confirmed | Applied: 60 of 60, spread across both machines |
| 59 | medium | not proven | Check first (M0) |
| 60 | medium | confirmed | Applied: all proof-pair work through the scheduler; N fixed |
| 61 | medium | not proven | Check first (M1) |
| 62 | medium | confirmed | Applied: text observer on Windows and macOS |
| 63 | medium | confirmed | Applied: one build recipe; cross-zone no-op check |
| 64 | medium | not proven | Check first (M2) |
| 65 | low | confirmed | Applied: bisect, flake re-runs and coverage in the night budget; drop order |
| 66 | low | not proven | Check first (M1) |
| 67 | low | confirmed | Applied: skipped counts per OS; more skips fails |
| 68 | low | confirmed | Applied: region-scoped expect entries |
| 69 | high | confirmed | Needs decision B (with A); bottom line no longer claims agents "cannot edit, run or forge" the jobs |
| 70 | high | confirmed | Applied: signer workflow and source ref pinned; T re-checks |
| 71 | high | confirmed | Applied: one-job runners; runner program not writable by jobs; lost-machine step. Per-job VMs later |
| 72 | high | not proven | Check first (M0), reworded: review rules are no longer used |
| 73 | high | rejected | Not applied (B5) |
| 74 | high | confirmed | Applied: trusted zone's own dependency list; sabotage case |
| 75 | high | confirmed | Applied: immutable releases; nightly comparison; red-team case |
| 76 | medium | rejected | Not applied (B5). With the limited key, releases do return to you; the runbook covers it |
| 77 | medium | confirmed | Applied: Restrict creations; `erfana-ci` creates the refs first |
| 78 | medium | confirmed | Applied: M0 exit test rebuilt for decision 43 |
| 79 | low | not proven | Check first (M0) |
| 80 | medium | confirmed | Moot under decision 43: code-owner review is no longer used. Replaced by `owner-approval` with your signature |
| 81 | low | confirmed | Applied: queue-jump check (verify); `admitted` refuses unlabelled jumps |
| 82 | high | confirmed | Applied: confirmation re-runs before bisect; false-revert rate reported |
| 83 | high | confirmed | Applied: crash signature accepted for crash fixes |
| 84 | medium | confirmed | Applied: core flows never quarantined |
| 85 | medium | confirmed | Applied: 50 of 50 per core flow per OS before it gates |
| 86 | medium | confirmed | Applied, changed for decision 43: nightly red-team suite runs with the agents' key; attack written by a separate session |
| 87 | medium | confirmed | Applied, changed for decision 43: agents' Windows user and a credential check in M0 |
| 88 | high | confirmed | Applied: "How to approve" and the plain-words card from M0 |
| 89 | medium | confirmed | Applied: evidence rule matches between bottom line and tiers |
| 90 | medium | confirmed | Applied: `claim-check` required only in M5; add checks only after a green run |
| 91 | medium | confirmed | Applied: "Everything that comes to you" table |
| 92 | medium | confirmed | Applied: core-flow editing step |
| 93 | medium | not proven | Check first (M2) |
| 94 | medium | confirmed | Applied: glossary expanded; judge rule rephrased |
| 95 | medium | confirmed | Applied: next-actions list; findings moved to this appendix |
| 96 | medium | confirmed | Applied: *from docs* label; 61 test-minutes marked as unsourced |
| 97 | medium | confirmed | Declined: it edits the study file, outside this task. Recommended follow-up |
| 98 | low | confirmed | Applied: old question table replaced by answers |
| 99 | low | confirmed | Applied: v2 and v3 cited by commit; decisions 1–43 |
| 100 | low | not proven | Check first (M0), put to you as decision G |
| 101 | low | rejected | Not applied (B5) |
| 102 | low | not proven | Check first (M0) |
| 103 | low | confirmed | Applied: verdict does not wait for the advisory judge |
| 104 | low | confirmed | Applied: runner set-up split into ordered steps |
| 105 | low | confirmed | Applied: "not yet set up" |
| 106 | low | confirmed | Applied: 1 proof at a time at level 0 |

**Totals (second panel):** applied 82 (4 of them changed for decision 43), needs decision 4, moot under decision 43 2, declined 1, check first 13, rejected 4 – 106 in all.

### B5. Second-panel rejected findings

| # | Finding | Verifier's reason |
|---|---|---|
| 57 | Per-process coverage cannot give per-test maps with shared app launches | The one-launch rule applies only to the proof run, not to the nightly suite that builds coverage maps, and the repo's e2e fixtures start a new app for each test |
| 73 | Fine-grained tokens do not work for outside collaborators; make the agent an org member | Decision 43 removes the `marcinobel-agent` account, so the question no longer applies; that the account was an outside collaborator was also never shown |
| 76 | Releases and other admin tasks fall to the owner with no procedure | Under decision 43 agents act as the admin account again, so those tasks do not fall to the owner. (If you take the limited key, release tags do; section 18 covers it) |
| 101 | You are not told that your absence pauses M0–M4 | The plan already says the real waits are your approvals and clicks, that nearly every early PR is tier 3, and that tier 3 does not merge without you |

## Sources

Project documents:

- [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md) – owner decisions 1–43
- Earlier versions of this file in git history: v2 at commit `68fc40a6`, v3 at commit `5a543582` [G99]
- [ai-regression-root-cause.md](ai-regression-root-cause.md) – root causes A–H
- `docs/testing/flake-ledger.md` – on branch `feature/m0-make-red-mean-something` only, not yet on this branch
- [docs/ci.md](../ci.md), [docs/build/release.md](../build/release.md), [docs/build/whisper-binaries.md](../build/whisper-binaries.md), [docs/design-system/README.md](../design-system/README.md)
- First panel review of PR #505: 172 raw findings merged into 106 (F1–F106); second panel review of v3: merged into 106 (G1–G106); each verified (scratch files, not in the repo)

External:

- <https://www.1password.dev/ssh/agent/security/> – 1Password SSH agent approval options (read 12 Dec 2026)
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

**Source caveats:** no source measures regression rates for agent-written PRs. The old-vs-new same-machine design with an expect file is this plan's own and is unproven until M3. All timings, costs and owner-time figures are inferred until M2 publishes measurements. The GitHub docs on rulesets, immutable releases, fine-grained keys and App-sourced required checks were not re-read for this draft; the runbook's **(verify)** marks stand. Only the 1Password page was read for v4.
