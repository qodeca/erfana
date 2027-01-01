---
paths:
  - "AGENTS.md"
  - "SDLC.md"
  - "CODE_REVIEW.md"
  - "**/CLAUDE.md"
  - ".claude/**"
  - ".mcp.json"
  - "docs/claude-code/**"
---

# Changing the rules

- Write down only what an agent cannot find in the code, or would not look for.
- One rule, one place. Link to it from elsewhere. Rules for all work: `AGENTS.md`. One area: `.claude/rules/`
  or the `CLAUDE.md` of the folder. A procedure: a skill.
- A rule without exceptions needs a mechanism: a hook, a permission rule, a CI check or a branch rule. When
  there is none, say so in `docs/claude-code/agent-guard.md` § What only the text protects.
- Plain words, no capitals for emphasis, no names of people. Say "the owner".
- `CLAUDE.md` imports `AGENTS.md` and `SDLC.md`, so all three load in each session and again after each
  compacting. Together they stay under 260 lines and 2,700 words, and each file under 200 lines.
- `AGENTS.md` serves other tools as well. Claude-only facts go in `CLAUDE.md`.
- After an accident or a near miss, add a mechanism, or record that the owner accepts the risk. A new
  sentence alone is not a fix. Write a short note with the commands and the missing guard in the pull request.
- No invisible or bidirectional Unicode characters in these files.
- A new or changed MCP server or agent tool needs the owner, an architecture review and a security review.
  `.mcp.json` is the only list of servers. Pin the version there, or in the start script that it names.
- `qodeca/erfana-engine` has its own copy of the shared rules. When you change one here, tell the owner.
