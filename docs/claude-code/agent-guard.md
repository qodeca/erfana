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
| Merges that skip the required checks | `gh pr merge --admin`, the REST merge endpoint, the GraphQL `mergePullRequest`. Merging through the `develop` merge queue is allowed (decision 52) |
| Approval and work-permission labels | `--add-label owner-approved`, `ready-for-agent`, `test-change-approved`, `approved` |
| Repository settings | `gh repo edit`, `gh api -X PUT …/branches/<b>/protection`, `…/rulesets`, `…/environments`, `…/secrets`, `…/collaborators`, `…/releases`, a GraphQL branch-protection mutation |

Reading is always allowed: `gh secret list`, `gh api …/rulesets`, `gh release view`. So is normal work, with one exception below, such as pushing feature branches, opening PRs and filing issues.

When it refuses, the agent sees why and is told to put the action in the Owner queue (`.local/autopilot.md`) for you.

### Known gaps and false refusals

These are examples, not a full list. Each command was passed on 31 December 2026 to `checkLine`, the function in `scripts/agent-guard/guard.mjs` that decides, with `develop` as the current branch. "The guard let it through" does not mean "this is allowed": the rules in [SDLC.md](../../SDLC.md) § Never still apply.

| Command | What the guard does | What it should do |
|---|---|---|
| `git -c user.name=Qodeca push origin main`, `git -C /x push origin develop` | Allows them | Refuse: an option between `git` and `push` hides the push. `git -c … tag v1.0.0` passes for the same reason |
| `git push origin HEAD` while on `develop` | Allows it | Refuse: it pushes to `develop`, but the guard reads only the word `HEAD` |
| `git push --force origin feature/x` | Allows it | Refuse: SDLC.md bans every force push; the guard checks only the branch |
| `gh pr create --body "Steps: a && git push origin main now"` | Refuses it | Allow: the push is only text inside quotes |

If the guard refuses a `gh pr` or `gh issue` command only because of words in its text, write the text to a file in `.local/` with the editor tool and pass it with `--body-file`. Every other refusal goes to the Owner queue, as above.

The installer is for Windows only. On macOS and Linux this page describes no install, so assume that no guard runs there. An installed copy can also be older than the one in the repository.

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
