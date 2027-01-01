<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Code review in Erfana

One review per finished change, by someone who did not write it. A docs-only change needs none.

## Who does what

1. **The author** saves the diff to `.local/review.diff`, says what the change must do, and hands both over.
2. **The reviewer** reads the diff and the files around it. Every finding has a file, a line, what goes
   wrong and how to fix it. The reviewer only reads.
3. **The author fixes the findings.** Bugs first. Then each smell as its own `refactor:` commit: no change
   in behaviour, no changed assertion, green tests, same pull request.
4. **The author records the review in the pull request**: the reviewed commit, every finding, and what was done
   about each. A finding you reject gets one line with the reason. "Nothing found" is written down too.

A normal change gets no second round. For a risky one, the reviewer looks at the fixes only.

## Order of importance

1. The change does what was asked, also at its edges and in its failure paths.
2. No keystroke or file is lost, and no trust boundary gets weaker.
3. The tests would fail if the behaviour broke. No test was removed, skipped or loosened without a good reason.
4. The smells below.

Leave out taste and anything lint already reports. "Nothing found" is a good result.

## Smells to look for

Look in every file you read for the review, not only in the changed lines.

- An IPC handler that holds the use case instead of calling a service.
- A business rule inside a React component or hook instead of a plain function.
- A new global instance, or a service that reaches for one instead of receiving it.
- An import that points the wrong way (`.claude/rules/architecture.md`).
- A second version of an error, path, lock, redaction or atomic-write helper that exists.
- The same `if` or `switch` over a kind in several places.
- A function that does several jobs, a long parameter list, or a flag that selects between two behaviours.
- An abstraction, option or parameter that nothing uses yet.
- A file split only to get under the line limit, so that one change now needs both halves.
- A test that checks calls where a result is visible, or that only counts constants.
- A comment that explains what a clearer name would say, or that no longer matches the code.
- Anything else that made this change harder than it should have been.

## Every smell gets fixed

The author fixes every smell the review finds, in the same pull request, also when it is large or sits next to
the change. A large fix goes in small steps, each its own `refactor:` commit that can be reverted alone. If no test
covers the code, write that test first.

One exception: a fix that changes a public contract (IPC payload, stored format, settings, shortcut) changes
behaviour, so it is not a refactoring. List it under **Smells left** and ask the owner.

## What lint does not catch here

- A hardcoded `padding` or `font-size` in `src/`, or a departure from a design card without its marker and
  its row in the card (`.claude/rules/design-system.md`).
- Panel ids, path helpers, active-panel gates, error boundaries and autosave (`src/renderer/CLAUDE.md`).
- A user-supplied value in a log line, a payload without a schema, a sensitive channel without a sender
  check (`.claude/rules/ipc-and-security.md`).

## Trust boundaries

A change to one of these gets a security review by `security-auditor`:

- the preload bridge (`src/preload/`), the IPC registry and sender validation;
- the terminal: what may write to it and what environment it gets;
- the built-in browser, the HTML preview sandbox and the menu layer;
- path confinement, access outside the project, and stored keys;
- the Whisper and release trust chains, code signing, fuses and the engine lock;
- workflow permissions and triggers, the list of required checks, and code that decides whether a check may be skipped;
- agent permissions and procedures: `.claude/settings.json`, `.claude/agents/`, `.claude/skills/releasing-erfana/`,
  `.claude/skills/manual-test/`, `.mcp.json`, `scripts/run-ui-driver.mjs`, `scripts/lib/system-env.mjs`,
  `scripts/manual-test/lib/{hands,driver,app,report}.mjs`,
  `.codex/`, `.env.example`, `scripts/agent-guard/`.

An ordinary edit to a workflow or a check script is not on the list. The reviewer reads
[SECURITY.md](SECURITY.md) § Scope and `docs/security.md` for the area, and reviews what the project has promised.
