<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

## What and why

<!-- What changes for the user or the developer, and why. Link the issue: "Closes #123". -->

## How it was verified

<!-- The commands and what they showed. For a bug fix: the test that failed before the fix. For a feature: each acceptance criterion by ID, with its evidence. -->

- [ ] `npm run check` passes on the final code.
- Review: reviewed commit `<id>`; bugs and smells found; what was fixed (commits) and what was not. Write "docs only" if none was needed.

## Risk

<!-- Docs, normal or risky (SDLC.md § Risk levels). Name the trust boundary if the change touches one (CODE_REVIEW.md § Trust boundaries). -->

## Only when it applies

<!-- Delete the lines you do not need. -->

- **Tests removed or weakened:** which assertion, and why.
- **Design:** the cards this follows, and each departure from one.
- **Smells left:** file, line and why it is not fixed here.
- **Rollback:** the steps, when one `git revert` is not enough.

> This pull request targets `develop`, or `graph` for graph-engine work, never `main`.
> By opening it you agree to the [Contributor License Agreement](../CLA.md); your Git author identity is your signature of record.
