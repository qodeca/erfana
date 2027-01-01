<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Agent guard and enforced rules

Which rules a machine enforces for agents, and which only the text protects. The settings are in
`.claude/settings.json`; the guard is `scripts/agent-guard/guard.mjs`.

## What it is

The guard is a hook: a small program that Claude Code runs before each shell command. It answers "refuse",
"ask the owner" or nothing. It stops accidents. It is not a wall, because agents work with the owner's
GitHub account and could reach the same result another way. The real walls are the branch and tag rules on GitHub.

It judges a command only when it runs in a clone of `qodeca/erfana` (read from the `origin` address), also after `cd` or with `git -C`. In other tools it does not run, so there the same rules
in `AGENTS.md` hold by text alone.

## What it refuses

| Command | Why |
|---|---|
| A force push; `git push --all`, `--mirror` or `--tags` | Loses work, or publishes more than was meant |
| A push of a feature branch when `npm run check` has not passed on exactly this code | Saves a red CI run. A push in the same line as a commit, merge or pull is refused too, because the guard reads the line before it runs: push in a command of its own |
| `gh pr merge --admin`, and a merge or a new file version through the API that goes past the pull request | Skips the required checks |
| Changing secrets, variables, rulesets, branch protection, environments, collaborators or repository settings | The owner's act |
| `gh workflow enable` or `disable` | Changes which checks run |
| `pkill`, `killall` and other ways to stop programs by name | They also stop the processes of other agents. Stop the process id you started |
| A bare `npm install` or `npm i` | Rewrites the lock file. `npm install <package>` and `npm install --package-lock-only` are allowed |

`.claude/settings.json` refuses git worktrees by itself, and keeps agent marks out of commits and pull requests.

## What it asks the owner about

| Command | When it is normal |
|---|---|
| A push to `develop`, `main` or `graph`, also a bare `git push` while one of them is checked out | A release |
| Creating or pushing a `v*` tag | A release |
| `gh release create`, `edit`, `upload` or `delete`, and `release.yml` with `dry-run=false` | Publishing a release or removing its draft |
| A push or tag whose name is in a variable, such as `git push origin $B` | Never needed: write the name out |

Anthropic's hook page says that the question also appears in auto mode, and that an unattended run refuses the command, because nobody can answer. We did not try the second case.
Reading is always allowed.

## When it refuses

Do not look for another way. Finish the work that does not need the command, then tell the owner what was
refused and why it is needed. If the guard blocks normal work, report that too: the fix is a change to the guard.

## When the guard itself fails

If it stops with an error, it refuses pushes, tags and commands of `gh`, `npm` and `kill`, and lets other work go on. It does **not**
stop anything when Node.js or Git is missing, when it needs more than 15 seconds, or when the open branch is
older than the guard: Claude Code then runs the command. The rules in `AGENTS.md` still hold.

Agents can edit the guard and `.claude/settings.json`, because both are files of the project. So a change to them needs a security review.

**Windows computers with the old guard:** until 31 December 2026 the owner installed it for the whole machine. Remove
that copy (`erfana-agent-guard.json` in `C:\Program Files\ClaudeCode\managed-settings.d\`, and its script), or it refuses the release commands that this one asks about.

## What only the text protects

| Rule | State |
|---|---|
| Recursive delete outside the project folder | No project guard |
| Temporary files in `.local/` | No guard |
| Waiting for the owner's yes when they asked to try a change | No guard; GitHub only checks that the required checks passed |
| On Windows: no `npm run check` while an end-to-end run uses the virtual machine | No guard. A known random failure showed on 1 January 2027 when both ran |
| Not weakening a test | No machine check. The `reviewer` agent looks for removed assertions, skips and retries |
| No signing keys or production credentials in a session | Not verified |
| In a manual test: no input tool of `ui-driver` beside `npm run manual -- do`, and no `backup` or `restore` of the owner's settings | No guard. The `manual-test` skill does not allow them in advance, so a mode that asks for permission still asks. In auto mode nobody asks. The owner accepted this on 1 January 2027: a rule `"ask": ["mcp__ui-driver"]` in `.claude/settings.json` would close it |
| What a manual test types into the terminal of the test Erfana | No guard, and the command guard does not see it: the command runs as the owner's user. The moved home and the short environment stop accidents only |
| No sign-in of a person in the `chrome-erfana` browser during agent work | No guard. Since 1 January 2027 its window is visible, so a person can sign in, and the agent can then read that page and its network requests. `--isolated` deletes the profile when the browser closes: close it right after use, and open no other site in it |
| Agent marks from tools other than Claude Code | No guard |
| Direct push to `develop` | GitHub blocks force pushes and deletion on `develop`, `graph` and `main`. On `develop` the required checks do not bind an administrator, which the release needs |

Update this table when a mechanism is added or found missing.

## Change the guard

Its tests are in `scripts/agent-guard/guard.test.mjs`, with the list of commands in `cases.json`. They run with the unit tests. A change needs a security
review. After a change, try one refused and one asked command in a new session, on macOS and on Windows.
