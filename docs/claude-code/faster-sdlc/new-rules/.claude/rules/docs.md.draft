---
paths:
  - "docs/**/*.md"
  - "specs/**"
  - "/*.md"
---

# Documents and specs

- The index is [docs/README.md](../../docs/README.md). A document goes under `docs/` by subject: a decision
  in `docs/adrs/`, a design in `docs/designs/<functionality>/`, a known weakness in `docs/technical-debt.md`.
- A page describes the app as it is now. History belongs in Git and the changelog.
- `docs/CHANGELOG.md` is written from the Git history in the release commit. Do not touch it otherwise.
- `docs/user-guide/claims.json` ties sentences to the code that proves them. When `npm run check:claims`
  fails, the code moved (run it with `-- --update`) or the sentence is no longer true (correct the page).
- Never write that Erfana has built-in AI. `npm run check:links` also checks that wording.
- A spec in `specs/` is a start plan and goes out of date. Look in `specs/registry.json` for a plan before a
  big feature. Do not update an old spec, and do not check code against it. Acceptance criteria go in the issue.
- For Windows work, read [docs/windows/README.md](../../docs/windows/README.md) and its implementation plan.
