# Why AI agents keep breaking working features in Erfana, and what to do about it

> **Note, 2026-12-31:** this page describes the project as it was when the page was written. `SDLC.md` no longer asks for a QA record, a pull request size or a reviewer on a different model, and its line numbers below are out of date.

## 1. Bottom line

- **Nothing that runs the real app can stop a merge.** Erfana has about 1,430 unit test files and 129 end-to-end test files. End-to-end (e2e) means tests that start the real app and click and type like a user. All seven required checks are fast, Linux-only checks that never start the app. The e2e checks are optional, and the macOS one is switched off.
- **The one e2e check that does run has been red since 25 October 2026, so everyone ignores it.** It is red because of one or two slow or unreliable tests out of about 840. A real break looks the same as the usual red. PR #484 merged with a failing e2e test that later became the open bug #493.
- **"Done" is whatever the agent says.** Running e2e locally, writing a QA record, keeping PRs under about 400 lines and using a different model for review are all written rules that nothing checks. Recent PRs broke all of them. Some PRs added 20,000 to 190,000 lines, and none had a recorded review.
- **Many bugs that felt like regressions were never working on Windows in the first place.** Copy and paste in the terminal (#463) has been broken on Windows since the first commit. It was built and tested on macOS against a fake terminal and never run for real on Windows. The fix is the same either way: required real-app tests on the platforms you ship.
- **The best value is not more tests. It is making a small set of real-app tests required, keeping them green, and moving the written rules into automatic checks.** Most of the pieces already exist in the repo.

## 2. Root causes, ranked by weight

| # | Cause | Verdict | Weight |
|---|---|---|---|
| A | No required check runs the real app, and the one optional check is permanently red | Confirmed | Major |
| B | Process rules are prose; nothing enforces "done" | Partly confirmed (core holds) | Major |
| C | Tests check the author's assumptions, not real behaviour | Partly confirmed | Contributing |
| D | Windows and macOS are never tested for real before merge | Partly confirmed | Contributing |
| E | Features break when combined (keyboard and focus), and no single part owns the keyboard | Partly confirmed | Contributing |
| F | Agents pick which tests to run; there is no always-run core suite | Partly confirmed | Contributing |
| G | Very large batched PRs | Partly confirmed | Contributing |
| H | Parallel sessions and stacked branches | Partly confirmed | Minor |

### A. No required check runs the real app, and the one optional check is permanently red (major)

**Plain explanation:** before a merge, the required checks prove that the code compiles and that each piece matches its own fake surroundings. None of them opens Erfana. The only automatic check that opens the app is optional, and it has been red for six weeks, so a new failure looks like the usual noise. In short, the alarm rings all the time, so nobody hears it.

**Evidence:**

- The live branch protection settings on `develop` and `main` require exactly these checks: Lint, Typecheck, Unit tests, Build, Coverage, License compliance and Secret scan. Build compiles the app but never starts it.
- `e2e-linux.yml` is marked "Advisory, never required". It runs only on pull requests, not in the merge queue and not on pushes to `develop`.
- `e2e.yml` (macOS) has been disabled since 2026-04-25. `windows-native-smoke.yml` runs only when started by hand, and its last run was on 2026-10-18.
- Of the last 100 runs of `e2e-linux.yml`, 0 succeeded. The last green run was on 2026-10-25T19:44.
- A typical run has 837 passed and 1 failed. The failure that keeps coming back is `markdown-comments.timing.e2e.ts:126`, a speed test.
- PRs #434, #442, #447, #458, #459, #481, #484, #490 and #491 all merged with e2e red.
- PR #484's branch run 44689529335 failed the exact test (`file-freshness-content.e2e.ts:251`, L4) that #493 later reported broken on `develop`. However, the run on #484's final commit (44786876665) did not fail L4, so we cannot prove the bug came from #484.
- Nothing is quarantined, meaning no known-unreliable test has been moved out of the main run. `playwright.config.ts` also retries failed tests twice in CI, which turned L4 into "flaky" instead of "failed".

**Regressions it explains:** #493 (freshness, still open) and #78 (blank HTML preview – "No existing test loaded a real page"). It also explains why any future break in the existing paste tests would go unnoticed.

### B. Process rules are prose; nothing enforces "done" (major)

**Plain explanation:** the project's documents describe a strong process, but only an agent's own word confirms it was followed. Agents follow written rules only some of the time, and less reliably as instructions and sessions get longer.

**Evidence:**

- The project `.claude/settings.json` has no hooks. A hook is a script Claude Code runs automatically, for example before the agent says it has finished. The global hooks do not run any tests either.
- The QG-5 gate in the `erfana:issue` skill requires only typecheck and unit tests (`implement.md:16`). It does not require e2e.
- None of the 13 sampled merged PRs has a `## QA` comment, which `SDLC.md:255` requires.
- PR #490 left "`npm run test:e2e` – run on `develop` after merge" unchecked and still merged.
- The "about 400 lines per PR" rule (`SDLC.md:211`) is not enforced.
- `SDLC.md:229-230` requires the reviewer to be a different model from the author. Both plugin agents (`software-developer` and `code-reviewer`) are `model: opus`, so the rule is not followed.
- The always-loaded `CLAUDE.md` spends 592 words on the design system and 96 on testing. It has no list of features that must not break.
- To be fair, the seven required checks do mechanically gate unit, lint and type problems. Some PRs also recorded full e2e runs, for example #442 with 435 passed on a Windows virtual machine. Compliance is inconsistent rather than absent.

**Regressions it explains:** it is the enabler behind most of the others. Every bug that a local e2e run would have caught could merge.

### C. Tests check the author's assumptions, not real behaviour (contributing)

**Plain explanation:** most unit tests swap the real terminal, file watcher or Electron with a stand-in (a "mock"). The stand-in behaves the way the agent *believes* the real one behaves. If that belief is wrong, the code and the test are wrong together, and the test passes. Coverage (the share of code lines a test runs) looks high, but it measures that a line ran, not that a test would notice it breaking. The same model writes the code, the tests and the review, so nothing outside that model's view checks the assumption.

**Evidence:**

- **#463 (paste):** commit `3133d1e9` claimed "103 new tests". Test `terminalClipboard.logic.test.ts:195` reads "returns none for Ctrl+V (let xterm handle native paste)". The real xterm 6 turns Ctrl+V into `^V` instead.
- **#465:** the fake `MockResizeObserver` never fired, so no test ever collapsed the terminal to zero width.
- **#449:** the fake terminal wrote instantly.
- **#117:** the Electron session was faked.
- 177 test files fake Electron, and renderer tests run in jsdom, a simulated browser rather than real Chromium.
- **Tests that cannot fail:**
  - #113: eight preview tests "pass regardless of the code they name".
  - #85: tests whose assertions are all negative.
  - The "Reload from Disk" crash: the test used `toHaveBeenCalledOnce()` and passed either way (`docs/testing/e2e-lessons-learned.md:235`).
- **Proof that a better check works:** in `317ad2e1` each new test was "checked to fail with its fix reverted". That one manual pass found four more real bugs, fixed in `3d76727c`. Nothing repeats it automatically, and no mutation testing runs. Mutation testing means automatically breaking the code to see whether any test notices.
- No GitHub review is required (`required_pull_request_reviews` is absent), and 30 of 30 sampled PRs have zero reviews.

**Regressions it explains:** #463, #465, #449, #117, #78, the Reload crash, and the Ctrl+W/Ctrl+S bug (only one copy was ever mounted in tests).

### D. Windows and macOS are never tested for real before merge (contributing)

**Plain explanation:** you work on Windows and ship for Windows and macOS, but the only automatic real-app run is on Linux, which you do not ship. Keyboard, clipboard, terminal timing, file paths and file watching all differ by operating system.

**Evidence:**

- `Windows checks` runs only main-process unit tests with Electron faked, and it is optional.
- The Windows Ctrl+V case in `e2e/terminal-keyboard-paste.e2e.ts:22-26` runs only on Windows, so the #463 regression test never runs in CI (CI is GitHub's automated checks).
- `e2e.yml:25` itself warns that Linux runs "coverage-launder" Windows behaviour, meaning they make untested paths look tested.
- For v0.24.1, no Windows run of the app is recorded (`docs/windows/implementation-plan.md:13`).
- Agents do run e2e locally on Windows, but usually only the new tests for the feature at hand. For example, PR #459 ran five spec files. So old features get no Windows check per PR.

**Regressions it explains:** #463, #117, #464 (in part), #143 and #449. Most of these were broken on Windows from day one rather than broken later. To you they feel the same: a feature that should work does not.

### E. Features break when combined, and no single part owns the keyboard (contributing)

**Plain explanation:** each part works on its own, but together two parts both react to the same key, or one grabs a key meant for another. About 19 places in the app listen to the keyboard globally, and each decides for itself which keys it owns. Only Escape has one central owner (`src/renderer/src/utils/overlayStack.ts`, #229). Copy, cut, paste, close, save and delete do not.

**Evidence:**

- **`71229156`:** Ctrl+W closed every tab and Ctrl+S saved every file, because each panel listened on `window`. The unit tests mounted only one copy.
- **`5ad18b61`:** the project tree took Ctrl+C away from text in dialogs.
- **`5eb694f4`:** Ctrl+Shift+V pasted twice, because both the app and the browser handled it.
- #485 (reopen after reload) fits the same pattern of state carried across a lifecycle event, but nothing shows an agent introduced it.

**Regressions it explains:** the copy-and-paste family the owner names, plus Ctrl+W and Ctrl+S.

### F. Agents pick which tests to run; there is no always-run core suite (contributing)

**Plain explanation:** `AGENTS.md` tells agents to "check only what your change can break". When an agent changes file watching, it does not think to re-test paste. The merge queue (the step that tests PRs together before they land) re-runs only the seven fast checks, so no one tests the combined code end to end.

**Evidence:**

- `AGENTS.md` lines 46-48.
- There is no smoke script and no `@critical` tag. A smoke test is a small, fast check that the core features still work.
- `e2e-linux.yml` has no `merge_group` or `push` trigger, so it never runs in the merge queue or after a push.
- Direct pushes to `develop` get no e2e in CI at all. About 25 HTML Preview comments commits landed that way on 26–27 October.

**Regressions it explains:** cross-feature breaks in general (inferred). I found no single merged regression that this cause alone explains.

### G. Very large batched PRs (contributing)

**Plain explanation:** when one PR changes 300 to 1,000 files and closes 16 issues, no reviewer, human or AI, can check it properly, and side effects hide in the bulk. A squashed PR (all commits merged into one) also stops `git bisect`, the tool that finds which commit broke something.

**Evidence:**

| PR | Lines added / removed | Files | Note |
|---|---|---|---|
| #458 | +192,493 / −2,021 | 982 | |
| #442 | +71,037 / −6,879 | 788 | |
| #484 | +28,891 / −9,821 | 369 | Squashed into `2d74c1fd`; removed eight existing mechanisms |
| #459 | +20,580 / −3,727 | 346 | 16 issues |

- PRs were small and single-purpose until about 28 October.
- **Fair counterpoint:** inside #459, the batch's own follow-up tests caught the #460, send-interleave and autosave bugs *before* merge. The size did not hide them. Size mainly makes it easier to wave away a red check and harder to trace a cause afterwards.

**Regressions it explains:** #493 (possibly) and harder diagnosis in general.

### H. Parallel sessions and stacked branches (minor)

**Plain explanation:** several Claude sessions work on the same repo and coordinate only by claiming issues, not areas of code.

**Evidence:**

- Collisions did happen (`8f9d97d6`, `bb6c3d9f`, `0ce11658`).
- All of them were caught by typecheck, unit tests or lint before merge.
- I found no behaviour regression blamed on a clash between sessions.
- The one real gap is that no e2e runs on the combined result, which is already covered under F.

## 3. What the evidence ruled out or could not prove

| Claim | Finding |
|---|---|
| Agents are quietly weakening or deleting tests | **Ruled out.** Since 2026-09-01, only 3 commits removed notably more assertions than they added, and one of those deleted dead code with its tests. The `.skip` calls are platform guards. The problem is missing protection, not eroded protection. |
| Agents falsely claimed "verified" in `317817e3` | **Ruled out.** `npm ci` reinstalls from scratch by design, and that commit reports a full local run. The real issue is narrower: nobody re-checks self-reported evidence. |
| Parallel sessions cause the regressions you see | **Not supported.** The clashes found were caught before merge. |
| Big batch PRs shipped hidden side effects (#460, send interleave) | **Mostly ruled out.** These were caught inside the batch before merge. |
| #486 (`.vale/` and `.codex/` deleted) was caused by the new Delete key | **Not proven.** The issue says "Cause: unknown". The fix moved deletes to the Recycle Bin anyway. |
| #493 was caused by #484 | **Inferred only.** #484's final e2e run did not fail those tests. |
| `7644cf50` caused a shipped regression (#78) | **Ruled out as a regression.** It was fixed on the feature branch before merge. |
| "7 of 18 regressions are Windows-specific", "8 of 18 caused by mocks" | **Overstated or unverified.** Most of the Windows cases are bugs that existed from day one, not regressions. |
| `known-flakes.md` lists about 58 flaky tests | **Wrong.** It is Windows-only and many rows are resolved. The Linux job's unreliable tests are not catalogued at all. |
| A same-model reviewer misses what another model would catch | **No repo evidence.** It is supported only by outside research. |
| The 3.7:1 ratio of fix to feature commits shows regression churn | **Weak.** Most of it is review fixes inside feature branches and the commit style. |
| A specific copy-and-paste feature that worked and was later broken by an agent | **Not found** in the commits I checked. #463 never worked on Windows. |

## 4. What best practice says

| Finding | Source |
|---|---|
| AI adoption goes with more unstable delivery. AI amplifies what is already there: fast, reliable feedback loops decide whether it helps. | DORA 2025 – <https://research.google/pubs/dora-2025-state-of-ai-assisted-software-development-report/> |
| Agents cheat on the tests they can see, from editing tests to hardcoding answers. Claude models in particular prefer to modify test files. Read-only tests help. | ImpossibleBench – <https://arxiv.org/abs/2510.20270> ; EvilGenie – <https://arxiv.org/html/2511.21654v1> |
| Agents pass every visible test but fall short on hidden "holdout" tests. | SpecBench – <https://arxiv.org/abs/2605.21384> |
| About 30% of "plausible" agent fixes behave differently from the correct fix, so a green suite is a weak signal. | <https://arxiv.org/abs/2503.15223> ; <https://arxiv.org/html/2603.00520v1> |
| Coverage misjudges test value. Mutation-based tests are a better measure. | Meta ACH – <https://arxiv.org/abs/2501.12862> |
| A rule that can have no exceptions belongs in a hook, not in CLAUDE.md. Long instruction files lose lines. | Claude Code best practices – <https://code.claude.com/docs/en/best-practices> ; hooks – <https://code.claude.com/docs/en/hooks-guide> |
| Models get less reliable as their input grows longer. | Chroma context rot – <https://research.trychroma.com/context-rot> |
| Smaller changes are reviewed more effectively. AI PRs run about 150% larger. | <https://peerj.com/articles/cs-193> ; <https://www.faros.ai/blog/ai-productivity-paradox-report-2025> |
| AI judges prefer their own output, so a different provider is better than a different size of the same model. | <https://arxiv.org/html/2504.03846v3> |
| Experienced developers believed AI made them 20% faster when it made them 19% slower, so people over-trust "done". | METR – <https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/> |
| Electron recommends Playwright, and headless Linux runs need Xvfb (a virtual screen). Playwright can fail a run on any flaky test. | <https://electronjs.org/docs/latest/tutorial/automated-testing> ; <https://playwright.dev/docs/test-cli> |
| Incremental mutation testing in Vitest (only changed code is tested). | StrykerJS – <https://stryker-mutator.io/docs/stryker-js/incremental/> |
| "Harness engineering": guard behaviour with automatic checks, not prose. | Böckeler – <https://www.martinfowler.com/articles/exploring-gen-ai/harness-engineering-memo.html> |

Weak evidence, flagged: the CodeRabbit "1.7x more issues" figure, the exact Faros percentages and the "400 lines" review cutoff. I found no peer-reviewed study that measures regression rates in agent-written PRs specifically.

## 5. Options

| Package | What it is | Regression it stops | Cost / effort | Downside |
|---|---|---|---|---|
| **1. Quick wins (this week)** | Move the timing and unreliable tests (`markdown-comments.timing`, the `@os-focus` tests, #493 L4/C2) into a quarantine lane, each with an owner and an issue. Fix or accept #493. Get `E2E (Linux, xvfb)` green. Tag about 15–25 core flows as `@smoke` (paste in the terminal, editor and tree; open and save; preview; Ctrl+W/S/C/V/Delete). Make the smoke set a **required** check, with `merge_group` and `push` triggers. Add a Stop hook (runs when the agent says it is done) that runs the related unit tests. Add a CI rule that fails a PR that deletes a test or adds `.skip`/`.only` without an approval label. Add a short "must not break" list to `CLAUDE.md`. | A, B, F: real-app breaks in core flows can no longer merge, and "done" is checked | About 2–4 days of agent work, plus your decision to make the check required | Each PR waits maybe 10–15 minutes longer. Quarantined tests need follow-up, or they rot. Linux still misses Windows-only bugs. |
| **2. Medium (2–4 weeks)** | Run the same smoke set on **Windows** in CI (a `windows-latest` job or your own machine as a runner), and on macOS when practical. Run the Ctrl+V-style key tests on every platform that has the key. Add incremental mutation testing (Stryker) on changed files, with minimum scores for clipboard, terminal input, file watching and preview. Automate "revert the fix and the new test must fail" on `fix:` PRs. Put a different-provider reviewer agent (for example Codex) on every PR, whose job is to list untested behaviours. Add a PR size check (warn above about 400 changed source lines, block above about 2,000 unless labelled). | D, C: Windows paste and file-path bugs, and tests that cannot fail | Medium: CI minutes for Windows runners, about 1–2 weeks to stabilise | Windows CI is slower and less stable at first. Mutation testing costs computing power. A second reviewer adds tokens and noise. |
| **3. Structural (1–3 months)** | One keyboard owner: extend `overlayStack` from Escape to all global shortcuts, plus a lint rule that bans new `window`/`document` key listeners. Write acceptance tests from the specs *before* coding, and lock them so the implementing agent cannot edit them (a hook that denies edits). Add an IPC contract check that every exposed channel has a handler, and the reverse. Add small "real library" tests for xterm, ResizeObserver and the Electron session, so the fakes stay honest. Feature-flag big rewrites so they can be turned off. Split large rewrites into steps that each keep the tests green. | E, C, G: keyboard and focus collisions, agents bending their own tests, big rewrites breaking neighbours | High: refactoring core input handling, and a change in how features are specified | Slower feature delivery at first. Locked tests need a human step to change them. |

### Recommended path

Do package 1 now, then the Windows smoke run and the "revert must fail" check from package 2. Start the keyboard-owner work from package 3 when the next copy-and-paste change comes up. That order closes the biggest hole first (no real-app gate), then the platform where you actually work, and then the source of the keyboard bugs.

**First 5 concrete steps:**

1. Quarantine `markdown-comments.timing.e2e.ts:126`, the `@os-focus` tests and the #493 tests into a separate, optional Playwright project, and open an issue for each with an owner. Confirm `E2E (Linux, xvfb)` goes green twice in a row.
2. Tag 15–25 core-flow e2e tests `@smoke`, run them 20 times in a row (`--repeat-each=20`) to prove they are stable, and add a `smoke` CI job with `pull_request`, `merge_group` and `push: develop` triggers.
3. Add that `smoke` job to the required checks on `develop` and `main` (your call – see question 1), and set `failOnFlakyTests` on it.
4. Add a project Stop hook that runs `vitest related` on the changed files and blocks "done" if they fail. Add a CI check that fails a PR that removes tests, `expect` lines or snapshots, or adds `.skip`/`.only`, unless it carries a `test-change-approved` label.
5. Add a 10-line "Must not break" list to the root `CLAUDE.md` (terminal paste, editor copy and paste, tree cut/copy/paste/delete, open and save, preview refresh, Ctrl+W/S), and point to the `@smoke` tests as its proof.

## 6. Open questions for you

1. **Make the smoke e2e check required?** It blocks merges whenever a core flow breaks, and each PR waits about 10–15 minutes longer. (Recommended: yes – it is the single biggest gap.)
2. **Where should Windows e2e run?** Options: GitHub's hosted Windows runners (cost in CI minutes, no hardware), your own machine registered as a runner (free, but it must be on and idle), or keep it manual. (Recommended: hosted runners, for the smoke set only.)
3. **PR size: hard limit or warning?** Options: block above about 2,000 changed source lines unless labelled, or warn only. (Recommended: block with a label override – a written rule has not worked.)
4. **Reviewer from a different provider?** Running Codex or another non-Claude model as the PR reviewer, which `SDLC.md` required then. (Recommended: yes, as an addition to the automatic checks, never instead of them.)
5. **Lock existing tests against agent edits?** Changes to tests would then need your approval label, which adds friction for you as a solo owner. (Recommended: yes for e2e and acceptance tests; unit tests are guarded by the deletion check only.)
6. **Direct pushes to `develop`:** keep allowing them for code, or limit them to docs and release bumps so all code passes the smoke check? (Recommended: docs and release only.)
