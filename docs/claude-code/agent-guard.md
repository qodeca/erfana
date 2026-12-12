# Agent guard

A small check that Claude Code runs before every shell command an agent types. Inside a clone of `qodeca/erfana` it refuses the commands that change the safety system. It belongs to milestone M0 of the operating model (finding G29).

## What it is – and what it is not

- **It is a deterrent, not a control.** Agents work as your own GitHub account (decision 43), so anything the guard refuses can still be done another way. It stops accidents and casual shortcuts, and it makes a deliberate bypass visible in the session.
- **It acts only inside Erfana.** It reads the `origin` remote of the folder the command runs in. In any other project on this computer it does nothing.
- **It is installed machine-wide by you,** in Claude Code's managed settings under `C:\Program Files\ClaudeCode\`. A standard Windows user cannot change files there; the project's `.claude/settings.json` can be edited by agents and is advisory only.

## What it refuses

| Kind | Examples |
|---|---|
| Pushing to the protected branches | `git push origin develop`, `git push origin HEAD:main`, a force push to `graph`, a bare `git push` while on `develop` |
| Release and approval tags | `git tag v0.25.0`, `git tag -s approve/<sha>`, `git push --tags` |
| Secrets, variables, rulesets | `gh secret set`, `gh variable set`, `gh ruleset create` |
| Switching checks off or on | `gh workflow disable`, `gh workflow enable` |
| Published releases | `gh release upload`, `edit`, `delete`, `create` |
| Merging PRs – your merge is the approval (decision 47) | `gh pr merge` (any form, including `--auto` and `--admin`), the REST merge endpoint, the GraphQL `mergePullRequest`, `enqueuePullRequest` and `enablePullRequestAutoMerge` |
| Approval and work-permission labels | `--add-label owner-approved`, `ready-for-agent`, `test-change-approved`, `approved` |
| Repository settings | `gh repo edit`, `gh api -X PUT …/branches/<b>/protection`, `…/rulesets`, `…/environments`, `…/secrets`, `…/collaborators`, `…/releases`, a GraphQL branch-protection mutation |

Reading is always allowed: `gh secret list`, `gh api …/rulesets`, `gh release view`, and normal work such as pushing feature branches, opening PRs and filing issues.

When it refuses, the agent sees why and is told to put the action in the Owner queue (`.local/autopilot.md`) for you.

## Install (you, once, as administrator)

1. Open PowerShell with **Run as administrator**.
2. Go to the Erfana folder: `cd C:\Users\marci\Projects\erfana`.
3. Run: `powershell -ExecutionPolicy Bypass -File scripts\agent-guard\install.ps1`.
4. It prints the two installed files with their SHA-256 fingerprints. Start a new Claude Code session.

To check it works, ask an agent in a new session to run `gh secret set TEST` inside Erfana: it must be refused with "Erfana agent guard refused this command".

To update the guard after a change to `scripts/agent-guard/`, run the same script again. To remove it, delete `C:\Program Files\ClaudeCode\agent-guard\` and `C:\Program Files\ClaudeCode\managed-settings.d\erfana-agent-guard.json`.

## Files

- `scripts/agent-guard/guard.mjs` – the check (reads the tool call as JSON, exit 2 refuses).
- `scripts/agent-guard/erfana-agent-guard.json` – the managed-settings drop-in that runs it for every `Bash` and `PowerShell` call.
- `scripts/agent-guard/install.ps1` – copies both into `C:\Program Files\ClaudeCode\`.
- `scripts/agent-guard/guard.test.mjs` – the tests (run with the unit tests).

## Not verified yet

- That Claude Code reads a drop-in from `managed-settings.d\` when there is no `managed-settings.json` next to it. The documentation describes the folder as merged after the main file. If the guard does not fire after install, copy the drop-in's content into `C:\Program Files\ClaudeCode\managed-settings.json`.
- That the hook also runs in "bypass permissions" mode. Claude Code documents hooks as running regardless of the permission mode; the install check above proves it on this machine.
