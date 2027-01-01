<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Files for the faster development plan

Created: 31 December 2026.

**This folder is temporary.** It goes away together with [the plan](../faster-sdlc-plan.md), when the owner has confirmed that everything is done.

**The work is done (1 January 2027). Do not start it again.** The steps and the goal below are kept only until the owner confirms the end of the plan. The drafts here are not live; the rules in force are in the repository root and in `.claude/`.

## Start on another computer

1. In a clone of the repository with no open work: `git fetch origin`, then `git switch feature/faster-sdlc`.
2. `npm ci`.
3. Read the plan and this page.
4. Paste the goal below into Claude Code as one line.

This branch is merged.

## What is here

- `new-rules/`: the draft rules for wave 2. Each file has the path it will get in the repository, plus the ending `.draft`. The ending keeps Claude Code from loading a draft as a live rule. To install a file, copy it to the same path from the repository root, without `.draft`.
- `new-rules/MAPPING.md`: where each old rule went, and why. Section 12 wins over the sections above it. Section 10 lists the scripts and documents that must change in the same commit.
- `tools/workflow-runs.sh`: counts the GitHub runs since a date.
- `tools/short-check.mjs`: times the shorter full check.
- `tools/guard-probe.mjs`: shows what the command guard does with six commands. The old guard gave 4 wrong answers of 6, the new one gives none.

The drafts were written against commit `8205ec5e`. Before wave 2, look for rules that changed later: `git diff 8205ec5e origin/develop -- SDLC.md CLAUDE.md AGENTS.md CODE_REVIEW.md .claude docs/claude-code`. The drafts already hold the Windows time limit that came with `4940211c`.

## Details that the goal leaves out

- **Planted bugs:** `scripts/planted-bugs/` holds 32 bugs. `caught-before.tsv` shows that unit tests catch 24 of them.
- **Safety drill:** do the trial release with `release.yml` and `dry-run` on. Tell the owner when the signing step waits for approval.
- **Removing the tests of deleted tools is allowed**, because the plan names them. Say so in the pull request.
- **Code limits of wave 3** apply to new and changed code. Old code that breaks them goes on a list that may only get shorter.
- **Known at the start:** `Unit tests` failed on `e30c6523`. One test in `src/main/services/browser/profileGenerations.test.ts` ran longer than 5 seconds. The cause is not proven.
- **Times on the owner's Mac on 31 December:** full check 134 to 144 seconds, short check 62 seconds.

## The goal

```text
/goal Outcome: waves 1–3 of docs/claude-code/faster-sdlc-plan.md are merged into develop, with measured speed and no lost checks. Done when, each shown here: 1) before any change, today's numbers (GitHub run data, three timed npm run check) and shasum -a 256 of all files in scripts/planted-bugs are printed; checksums are identical at the end; 2) npm run check:fast takes under 20 s on three sample changes and selects a catching test for all 24 planted bugs unit tests catch; old and new full checks ran on all 32 – show a table, with the later check that catches each difference; 3) gh run list for one pull request push shows 3 workflow runs and about 42 jobs, and .github/workflows holds 8 files; 4) before the workflow removal merged: a planted mistake per moved check failed, tests passed after reverting the removal in a copy under .local/, and a release.yml dry run succeeded; 5) browser-send-keys, browser-capture-content and clipboard-actions each ran 10 times after repair – show all results and causes; 6) wave 2: rules from docs/claude-code/faster-sdlc/new-rules are merged (the plan wins conflicts), and scripts/agent-guard/guard.mjs passes a printed list of commands to refuse and allow; 7) wave 3: the risk script prints the right level for docs, normal and risky sample branches, also when only an early commit is risky, and lint fails on planted mistakes for function size, nesting and import direction; today's violations are in a printed list that may only shrink; 8) after the final change npm run check passes, in 90 s or less on a Mac, required checks on develop are green, finished plan items are ticked, and a report gives each target before and after, push-to-merge and waiting time per clean merge (target 7.5 min over five; do not wait for more), and what is unproven. A speed or run-count target out of reach closes when its blocker and best value are shown. Owner decisions: the 8 recommended choices are accepted; wave 3 does not wait four weeks. An item the owner declines, defers, or reserves in a message here counts as closed once Claude names it; Claude does not apply it or ask again. Owner steps: approving release signing, closing Dependabot pull requests (list with advice first), testing that SDLC.md loads in a new session and after compacting. Not in scope: publishing a release; weakening, skipping or deleting tests to reach a number; retries or longer timeouts; editing scripts/planted-bugs; admin merges, force-push, worktrees; deleting anything the plan does not name, or the plan itself; GitHub settings the plan does not name (print old values first). Bound: or stop once only owner decisions or steps remain, or after 100 turns, reporting each open item. Context: start on branch feature/faster-sdlc from origin and read docs/claude-code/faster-sdlc/README.md; one pull request at a time, waves in order; npm run check before each push; merge when required checks are green.
```
