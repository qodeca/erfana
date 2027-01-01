<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Plan: a faster software development process

Created: 31 December 2026.

**This is a temporary file.** It will be deleted when the plan is fully done and the owner has confirmed it.

Status: accepted by the owner on 31 December 2026, with the recommended choice in all 8 decisions. Waves 1 to 3 are merged into `develop` (#747, #752, #753). What is left: the weekly count of the numbers for four weeks, and the owner's confirmation. The files for the work and the goal text are in [faster-sdlc/](faster-sdlc/README.md). The rules in force are in [SDLC.md](../../SDLC.md), not here.

## Goal

Make development much faster and keep the quality of the product.

- Check while coding: from 2.5 minutes to under 20 seconds.
- Full check before the push: from about 2.5 minutes to 90 seconds or less. A trial on the owner's Mac took 62 seconds. On the owner's Windows computer it took between 209 and 227 seconds in six runs on 1 January 2027.
- Last push to merged, with no failures: from about 16 minutes to about 7.5 minutes, when GitHub has free computers.
- Checks started by one push: from 13 runs (about 66 jobs) to 3 runs (about 42 jobs).
- Workflow files: from 19 to 8.
- These are targets. We measure them after wave 1.

## What is slow today

- The required checks on GitHub take about 6 minutes when GitHub has free computers. On the last 8 green pull request commits they took 5.6 to 34 minutes, and half took more than 8.
- Too many jobs make their own waiting line. GitHub runs at most 60 of our jobs at once, and one push starts about 66. When three pushes came within two minutes on 31 December, half of the jobs waited about 3 to 7 minutes for a free computer, and some waited 10.
- The same code is tested 3 times per merge: on the pull request, in the merge queue and on `develop`. In the last 18 merges the queue tested nothing new.
- One push starts 13 check runs, about 66 jobs. Some start twice for the same commit.
- E2E tests (they start the real app) failed at random in 11 of 127 repeat runs in December.
- Speed tests take 59 of the 143 seconds of the full local check, even when nothing they cover changed.
- Automatic library updates used 22% of the computer time of the main checks since 25 December. None merged in December.

## The new steps

1. **While coding:** `npm run check:fast` (new) checks only what the changed files can break.
2. **Review:** a fresh reviewer on the Fable model reads the finished change once. The security reviewer uses Fable too. The author fixes the bugs and code smells.
3. **Before the push:** `npm run check` once, with every unit test. Speed tests only when relevant.
4. **Risky change only:** the E2E tests of that area, on the local computer, 10 minutes at most. For the large browser area, run only the test files of the changed part.
5. **Pull request:** all required checks, with the full Linux E2E suite.
6. **Merge:** no second test, if the branch holds the newest `develop`.
7. **After the merge and at night:** the full run on `develop`; Windows checks, speed tests and parked tests at night.

Risky means: terminal, file saving, messages between app parts, built-in browser, keys, packaging, release.

## Wave 1: quick wins

- [x] Record the numbers of today, to compare later.
- [x] Add the new reviewer agent on the Fable model. It comes before the clean-up, because it replaces the Test Integrity check.
- [x] Clean up the GitHub workflows (next section).
- [x] Library updates: keep the daily check. The owner chose it on 3 November for Electron security, and a test guards it. Stop the automatic rebuild of open update requests, and merge or close the 13 open ones. The claims check matches text, not line numbers in `package.json` and the lock file. **Done on 1 January 2027:** the automatic rebuild is off. Of the 13 open requests, 1 was merged, 2 were repaired together on one branch, and 10 big updates were closed.
- [x] Add `check:fast`. It must pick a catching test for at least 23 of the 24 planted bugs that unit tests can find.
- [x] Shorten `npm run check`: speed tests only when relevant, coverage counted on CI.
- [x] Repair the 3 worst random tests: `browser-send-keys`, `browser-capture-content`, `clipboard-actions`.
- [x] Build the list of parked tests with an end date for each, if the owner agrees. It does not exist today.
- [x] Switch the merge queue off, if the owner agrees. Done on 1 January 2027, on the web page, because GitHub has no command for it.

The agent counts the numbers once a week for four weeks and shows them to the owner. The owner decides. Go back when more than 1 in 10 pushes fails on GitHub on something the old local check would have found.

## GitHub workflows: 19 files become 8

The owner is right: 19 is too many. Only 3 workflows hold the 8 required checks. No file on the remove list holds one.

**Keep (8):**

- `checks.yml`: lint, types, unit tests, build, licences. Required.
- `e2e-linux.yml`: tests of the real app. Required.
- `secret-scan.yml`: looks for passwords and keys. Required, because the project is public. Run it once per commit, on the push. A pull request from outside the project has no push run here, so it keeps its own run.
- `e2e-nightly.yml`: becomes the one night run, with speed tests, Windows checks, parked tests, the full secret scan and the outside link check. A red night opens or updates one GitHub issue, so the owner gets a message. It is repaired before the next merge in that area.
- `release.yml`, `build_mac.yml`, `build_win.yml`: make the release. They run only for a release.
- `whisper-binaries.yml`: builds the speech tool. It runs only by hand.

**Remove (11):**

- [x] `e2e.yml` ("E2E Tests"): switched off since 25 April 2026. The app tests hung or failed at random on GitHub's Mac computers. The Linux run replaced it as the gate. Mac tests stay local (`npm run test:e2e`).
- [x] `browser-isolation.yml`: its tests already run inside `e2e-linux.yml`, also with no retries. In December it failed 6 times. The E2E check failed on the same code 4 times. The other 2 were failed downloads, not bugs.
- [x] `advisory-checks.yml`: move the text checks into the `Lint` job. The outside link check goes to the night run, because websites fail at random.
- [x] `wip-cap.yml`, `safety-claim.yml`, `safety-card.yml`: traffic rules for many agents. The failures I read were about waiting for another pull request, not about bugs.
- [x] `gate-hygiene.yml`: 275 runs in December, 0 failures. Move its workflow safety check into the `Lint` job. There it can block a merge, but a pull request could change the check itself, so the reviewer reads every change to it.
- [x] `test-integrity.yml`: 50 of 275 runs failed, and it blocks nothing. The 4 failures I read only listed test changes. The Fable reviewer checks removed or weaker tests instead, so that reviewer must work first.
- [x] `redteam-nightly.yml`: today it only counts green E2E runs.
- [x] `whisper-binaries-canary.yml`: none of its 6 monthly runs passed. Only runs started by hand passed. A release uses the Apple login too, so a bad login shows there, but later.
- [x] `windows-native-smoke.yml`: 5 runs ever, the last on 18 October. Git keeps the file if we need it again.

**Make `checks.yml` smaller:**

- [x] Run the unit tests once, not twice. The coverage run gives both results. The check names stay the same. The old job also holds two guards that must move: the one for the `chokidar` version and the one for deprecation warnings (a tool says that something we use will go away).
- [x] Move the Windows checks to the night run. Also run them by hand for a risky change. Today a red Windows check stops a release by itself. Keep that: `release.yml` must ask for a green Windows run of the same commit.
- [x] Repair or remove the speed test "F-001 save". It failed in 9 of the 11 failed night runs in December, so a red night means little today.

**Fewer false alarms:**

- [x] `secret-scan.yml` failed 24 times in December. The failures I read were made-up keys in test files and one failed download. Give test files one safe way to write a made-up key, so nobody adds to the 79-line `.gitleaksignore` by hand.
- [x] That scan reads every branch, so one false alarm also blocks all other branches. For a pull request, scan only its own commits. Scan everything on `develop`, at night and before a release.
- [x] The night run builds its test computer from zero each time, and those downloads can fail. Use the saved image, as `e2e-linux.yml` does.

**Order of the work, so nothing breaks:**

1. Add the Fable reviewer, and move the checks we keep to their new place. Show that each one fails on a planted mistake.
2. Then remove the old files, in one commit, so that one revert brings them back. The same commit removes `scripts/redteam/` and corrects 34 entries in `docs/user-guide/claims.json`. A trial without this broke 10 tests and the claims check.
3. Do not rename the 8 required checks. A missing name blocks every merge.
4. Keep `checks.yml` running on `develop` and on tags. A release looks for its green run and for the file fingerprint it saves.
5. Correct the documents that name the old files, first `docs/ci.md`, `docs/build/release.md` and `docs/build/whisper-binaries.md`.
6. GitHub still lists 4 old workflows without a file: Agent Label, Mac Runner Probe, Red Team Canary and Secrets Relay. Switch them off there, if the owner agrees. **Done:** all four are off (checked on 1 January 2027).

Also remove the scripts and documents that only the removed workflows use. Three traps:

- `scripts/agents/process.mjs` stays, because the Mac tests use it.
- `test-integrity.mjs` and `trusted-imports.mjs` use `scripts/safety/`, so they go together.
- The "raw results" steps in `checks.yml` and `e2e-linux.yml` make files that nothing reads today. Remove them, with their tests.

## Wave 2: new rules

- [x] Replace the rule files. The text loaded in every session falls from 4,211 to about 2,500 words. That includes `SDLC.md`.
- [x] One rule in one place: `AGENTS.md` (core), `CLAUDE.md` (Claude only), `SDLC.md` (how we work), `CODE_REVIEW.md` (at a review), `.claude/rules/` (loads only for matching files).
- [x] The agent reads `SDLC.md` at the start of each session and again after each compacting (when Claude shortens a long chat). `CLAUDE.md` imports it with `@SDLC.md`, and Claude Code loads `CLAUDE.md` again by itself after compacting. Test this once in a real session. **Done:** the import, and the test on 1 January 2027: a new session without tools quoted `SDLC.md` word for word, and again after compacting.
- [x] Set `model: fable` for the `security-auditor` agent too.
- [x] Follow Anthropic's advice for Claude Code and Opus 5.6: short rules, and a machine check for each rule without exceptions.
- [x] Remove the old Xezar rules that have no reason today, such as updating every open pull request after each merge.
- [x] Remove the last agent-team tool from December: the agent supervisor.
- [x] Repair the command guard first. Today it misses `git -c user.name=… push origin main`. Then switch it on for every computer.

The drafts are in `docs/claude-code/faster-sdlc/new-rules/`. `MAPPING.md` there shows where each old rule went.

The drafts follow this plan: `CLAUDE.md` imports `SDLC.md`, and both reviewers use Fable. They say that the risk level is chosen by hand; since wave 3 a script prints it.

Put the new rules in one commit. Go back with one revert when agents break a rule more often than before, or when the owner does not like the result.

## Code quality rules (part of wave 2)

- **Architecture:** a message handler checks, calls one service and returns. Imports point one way. New services receive what they need. No extra layers for needs that do not exist.
- **Test first:** for bug fixes, clear logic, messages between app parts, and saving. Not for layout, simple connections or experiments.
- **Refactoring:** in small steps, each in its own commit, with no change in behaviour.
- **Code smells:** the reviewer finds them in every file it reads. The author fixes every one in the same pull request.
- **Big smells:** the author fixes them too, in small steps, each in its own commit. The cost: some pull requests get larger.
- **One exception:** a fix that changes saved files, settings, shortcuts or messages between app parts needs the owner's yes, because it changes behaviour.

## Wave 3: automatic limits

The owner decided on 31 December to do this right after wave 2, without the wait of four weeks.

- [x] A script chooses the risk level. It looks at the whole branch, not only the last push.
- [x] Lint limits function size, nesting and wrong import directions.

## What stays

- The full Linux E2E suite and every unit test before a merge. Without E2E as a gate, #531 broke 8 tests on `develop`.
- A failing test before each bug fix, no automatic retries, the security review and releases only by the owner.
- One branch and one pull request per folder, and no worktrees.

## Decisions for the owner

1. **Merge queue:** switch it off (recommended), or keep it for times when many folders finish together. The cost: after each merge, every other open pull request must take the new `develop` and run its checks again before it merges.
2. **When to merge:** after each finished task (recommended), or collect tasks as today.
3. **Who starts the merge:** the agent when all is green, as today (recommended), or the owner each time.
4. **Tests that fail at random:** park them for 14 days with the owner's yes (recommended), or let them block. Parking changes the earlier decision on core tests.
5. **Agent-team tools:** remove them (recommended), or keep them switched off.
6. **Windows checks:** at night, before a release and for risky changes (recommended), or every push as today. The cost: a Windows bug can show up a day later.
7. **Workflows:** remove the 11 files (recommended), or keep some of them.
8. **Secret scan:** own commits on a pull request and everything at night (recommended), or everything every time as today. The cost: an old secret on another branch shows up at night, not at once. GitHub's own block for known key types stays on.

## Not known when the plan was written (31 December 2026)

- The sample since 25 December is small: 17 to 18 merges.
- The shorter full check ran once, on one Mac: 15 of 15 checks passed. It was not measured on Windows.
- `check:fast` does not exist yet. Trials of the idea took 8 to 20 seconds.
- How much time we save with fewer rebuilds of library updates.
- Local E2E times, measured once on the owner's Mac: the terminal tests took 53 seconds, and 10 files of browser tests took 6 minutes. All 85 tests passed. The whole browser area and Windows were not measured.
- No agent has worked with the new rules yet.
- The job count after the clean-up is a calculation, not a measurement.
