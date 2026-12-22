### Internal

- **`SDLC.md` now loads at the start of every Claude Code session.** `CLAUDE.md` imports it, `AGENTS.md` tells other agents to read it first, and both files are shorter with the same rules. The local check list now also names `check:claims`.
- **Git worktrees are banned, and each project folder has one open branch and one pull request.** Agents push once, when the work is ready, and keep temporary files in `.local/`. `.claude/settings.json` makes Claude Code refuse worktree commands.
- **`SDLC.md` is half its former size.** It holds the rules every change needs; the rules for special cases (design work, CI workflows, releases, tickets, guards) moved to `docs/claude-code/sdlc-details.md`, each with a "read when" trigger.
- **The owner coordinates the agents.** There is no lead or coordinator agent; each agent works independently in its own clone.
