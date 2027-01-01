# ADR 0017: Manual tests reach the screen driver through a guard of our own

- **Status**: accepted
- **Date**: 2027-01-01
- **Deciders**: the owner chose `ui-driver` for all three systems; an architecture review asked for this record
- **Related**: [Test the screen with ui-driver](../testing/ui-driver.md) · [The hands](../testing/manual/README.md#the-hands) · [What only the text protects](../claude-code/agent-guard.md#what-only-the-text-protects) · [#754](https://github.com/qodeca/erfana/issues/754) · [#755](https://github.com/qodeca/erfana/issues/755)

## Context

An agent tests Erfana by hand with the real mouse and keyboard, on a computer where a person also works. The driver (Cua Driver, MCP server `ui-driver`) sends a press where it is told to. It does not know that the window of another program came to the front, that a name fits two buttons, or that the person wants the mouse back.

## Decision

1. **A manual test uses `npm run manual -- do`, not the input tools of the server.** `scripts/manual-test/lib/hands.mjs` checks the window in front and the place of each press. It stops at the first doubt and writes each action down.
2. **The server stays in `.mcp.json`** for the [ten short scenarios](../testing/test-scenarios.md) and for a look at the screen. `driver.mjs` starts that same entry, so there is one driver and one version.
3. **The version is pinned in `scripts/run-ui-driver.mjs`**, because the installer puts the program in a different place on each system. The script compares the version that the program reports. It does not check a hash or a signature. The installer of the maker does that once, and its signature check needs `cosign` ([setup](../testing/manual/machine-setup.md#a3-programs)).
4. **The driver gets a short environment**, without the keys and tokens of the person, and its usage events are off. It sees the whole screen, so it gets nothing more.

## Consequences

- An agent can still call the server directly and so go round the guard. The owner accepted this on 2027-01-01 and wants no permission rule that asks each time ([agent-guard.md](../claude-code/agent-guard.md#what-only-the-text-protects)).
- A program with the right version text in the right folder is trusted. Who can write there can already run programs as this user.
- A change to the guard, the start script or the skill counts as risky (`contract/risk-paths.yml`) and gets a security review (`CODE_REVIEW.md`).
- When the driver does not say which window lies on top, nothing is pressed. On a system where that is always so, an agent cannot do the cases.

## Alternatives considered

- **Direct calls only.** Shorter, but each rule about the person's windows would be only a sentence that an agent can forget.
- **No server in `.mcp.json`.** Closes the way round the guard, but also takes the driver from the short scenarios and from a single look.
- **A driver for each system.** Three tools to learn, pin and review.

## References

- `scripts/run-ui-driver.mjs`, `scripts/manual-test/lib/hands.mjs`, `scripts/manual-test/lib/driver.mjs`
- `.claude/skills/manual-test/SKILL.md`
