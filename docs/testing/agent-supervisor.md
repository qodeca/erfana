# Agent supervisor

> **Note, 31 December 2026:** the safety-system claim check that this page names was removed on 31 December 2026 (see [the plan](../claude-code/faster-sdlc-plan.md)). The supervisor script itself is still here.

> **Changed by the owner on 22 Dec 2026:** the owner coordinates; there is no lead or coordinator agent. Each agent works independently in its own clone ([SDLC.md](../../SDLC.md) § One folder, one branch, one pull request). Where this page describes a lead session, that rule wins.

A small program – not an AI session – that starts the agent sessions, watches them and restarts them. It is the first version from milestone M0 of the [operating model](ai-agent-operating-model.md) (section 11 "Agent runtime", finding G9), together with the lead lease (G10). The full version (wake-ups from CI and the change feed, token limits) comes with M5.

## What it does

- **Starts one session per slot** in the config: one lead, plus builders up to the autonomy level's builder cap (`LEVEL_CAPS` in `scripts/agents/config.mjs`: 3 at levels 0 and 1). Decision 74 raised only the open agent PR cap that the `WIP cap` check enforces (3 → 8); the builder cap is unchanged. Extra builder slots are skipped and listed in the status.
- **Gives the lead the lead lease** before it starts, and renews it every tick while the lead runs. If another session took the lease, the supervisor stops its lead and waits until the lease is free.
- **Records the managed-settings fingerprint** (SHA-256 of the agent-guard files under `C:\Program Files\ClaudeCode\`) at every session start, in `fingerprints.jsonl`. A change is flagged in the record and the event log. Agents write this record, so it is a deterrent, not proof (section 5).
- **Restarts a session that ended**, from its saved state – see the table below.
- **Hands over claims of a dead session**: a restarted lead gets the lease passed to it; a slot that gives up releases the lease, and its PR is listed under `orphanedClaims` in the status for the lead to take over or close.
- **Stops only the processes it started**, by their PID – never by command-line pattern (project rule). On Windows it uses `taskkill /PID <pid> /T /F`, which also ends the programs that session started.

## Start, stop, status

Run these from the repository root, in the agents' Windows user.

1. Once: copy `scripts/agents/supervisor.example.json` to `.local/agents/supervisor.json` (git-ignored) and edit the slots – each builder needs its own clone, made by the owner, as `cwd` (git worktrees are banned: [SDLC.md](../../SDLC.md)). The file holds no secrets: sessions use the Windows user's own `claude` and `gh` logins.
2. Check what it would do – starts nothing and writes nothing:
   `node scripts/agents/supervisor.mjs start --dry-run`
3. Start it, in its own terminal window: `node scripts/agents/supervisor.mjs start`
4. See what runs: `node scripts/agents/supervisor.mjs status`
5. Stop it from another window: `node scripts/agents/supervisor.mjs stop`. It stops its sessions and releases the lead lease within one tick (30 s). Ctrl+C in its own window does the same at once.

Add `--config <file>` to any command to use another config file. Only one supervisor may run per state folder; a second one refuses to start while the first one's PID is alive.

## What happens when a session ends

A session says how it ended by writing its saved-state file (path in `ERFANA_AGENT_STATE`): `status` (`working`, `waiting`, `done`, `context-full`, `rate-limited`), `wakeAt`, `retryAt`, `pr`, `safetySystem` and a one-line `note`. A session that dies before writing is judged from its exit code and the end of its output (the `detect` patterns in the config).

| How it ended | What the supervisor does |
|---|---|
| Crash (non-zero exit) | Resumes the same session after a back-off (10 s, 1 min, 5 min). More than 5 crashes in 60 minutes: gives up on the slot, releases its lease and lists its PR as orphaned |
| Rate limit | Resumes the same session at `retryAt`, or after 30 minutes. Not counted as a crash |
| Full context | Starts a fresh session at once, told to read the old one's saved state |
| Waiting (on CI) | Resumes the same session at `wakeAt`, or after 15 minutes |
| Done | Starts a fresh session after 15 minutes |
| Lead lease lost | Waits until the lease is free, then resumes |

All numbers are in the config's `restart` block.

## The lead lease

Only one session may act as lead (section 11, Claims item 4). The lease is the file `.local/agents/lead-lease.json`. It expires 10 minutes after its last renewal, so a lead whose supervisor died frees it on its own. Each new holder gets a higher `generation` number.

`node scripts/agents/lead-lease.mjs <status|check|acquire|renew|release>` – inside a supervised session the holder comes from `ERFANA_AGENT_SESSION`; elsewhere pass `--holder <id>`. Exit 0 means done or held, exit 1 means refused.

- **The lead runs `check` before every lead action** and stops acting as lead when it fails. That covers the one gap the supervisor cannot close: a lead that keeps running after its supervisor died.
- A session started by hand can take the lease with `acquire` and must `renew` it at least every 10 minutes.

## The safety-system claim

Only one open PR may change the safety system (the protected-path list, `contract/protected-paths.yml`) at a time – section 11, Claims item 6. CI decides it: the `Safety-system claim` check passes only the oldest ready PR against `develop` or `graph` that changes a protected path (`scripts/safety/safety-claim.mjs`). The supervisor does not decide the claim; it carries it:

- Open a tier-3 PR as a **draft** first – drafts do not hold the claim. Mark it ready only when the queue the check prints (`node scripts/safety/safety-claim.mjs <pr>`, needs `GITHUB_REPOSITORY=qodeca/erfana`) shows no other PR.
- Write `pr` and `"safetySystem": true` in the saved state. A restarted session then continues the same PR. A slot that gives up leaves the PR to the lead (`orphanedClaims`).
- The supervisor warns in the status and event log when two of its sessions both say they hold the claim.

## Files in `.local/agents/`

| File | Holds |
|---|---|
| `supervisor.json` | The config (you write it) |
| `supervisor-status.json` | What runs now, next restarts, orphaned claims, warnings – read by `status` and by the lead (`ERFANA_AGENT_STATUS`) |
| `events.jsonl` | Every start, end, restart, lease change and warning, one JSON line each |
| `fingerprints.jsonl` | The managed-settings fingerprints, one line per file per session start |
| `lead-lease.json` | The lead lease |
| `sessions/<slot>/state.json` | The session's saved state (the session writes it) |
| `sessions/<slot>/output.log` | Everything the session printed |

## Not verified yet

- The session command in the example config (`claude -p … --session-id …` and `--resume …`) and the `detect` texts for rate limits and full context are written from memory of the Claude Code CLI and were not run. Check them with one real session before relying on the restarts.
- No real Claude session has been started by the supervisor; the tests use fake processes and a fake clock, plus a real `node` child for starting and stopping.
- The fingerprint paths assume the agent guard is installed by `scripts/agent-guard/install.ps1` ([agent guard](../claude-code/agent-guard.md)).

Code and tests: `scripts/agents/` (run with the unit tests).
