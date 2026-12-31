@AGENTS.md
@SDLC.md

## Claude Code

- The path rules and nested `CLAUDE.md` files load when you read or edit a matching file, not when a shell
  command changes it. Read one file of an area before you change it with `sed` or a script.
- `Explore` and `Plan` subagents start without these rules. Put the ones that matter in their prompt.
- The hook and permission rules in `.claude/settings.json` refuse or ask about a few commands
  (`docs/claude-code/agent-guard.md`). A refusal is final: report it and go on with the rest.
- For the review step, save the diff to `.local/review.diff` and give the `reviewer` agent that path.
  Give `security-auditor` the same file when `CODE_REVIEW.md` asks for a security review. Both can only
  read, so you fix what they find.
- Ask the owner with `AskUserQuestion`, up to four independent questions together.
- Medium effort fits most work. For a risky change or a bug with no known cause, suggest `/effort high`.
- A release starts only when the owner types `/releasing-erfana`.
