---
paths:
  - ".github/**"
  - "scripts/**"
  - "contract/**"
---

# CI, scripts and gate files

Pipeline map: [docs/ci.md](../../docs/ci.md).

## Required checks

- GitHub matches them by check name, not by job id: `Lint`, `Typecheck`, `Unit tests`, `Build`, `Coverage`,
  `License compliance` and `Secret scan` on `develop` and `main`, plus `E2E (Linux, xvfb)` on `develop`.
- A required check must report on every pull request, also when its work is skipped. Do not put a `paths`
  filter on its workflow.
- Add a new check as a step in the `Lint` job. A new job blocks nothing until the owner makes it required.
- `Secret scan` reads every branch. A new entry in `.gitleaksignore` must exist on every branch that has to pass.
- `main` accepts a commit only after its checks passed for that same commit, so it goes to `develop` first.

## Workflows

- The default token is read-only. A job asks for each write permission it needs.
- Pin third-party actions to a full commit id.
- Never check out pull request code under `pull_request_target`.
- Pass event text (titles, bodies, branch names) through an environment variable, never inside a script line.
- The step that decides whether a check may be skipped runs everything on any doubt. A pull request can change that
  step itself, so a reviewer reads each change to it.
- Workflow `name:` fields use Title Case, unlike all other text. File names are lowercase with hyphens.

## Scripts

- Run on macOS, Linux and Windows. Take Node.js built-ins before a new package.
- Write temporary files to `.local/`. Stop only processes the script started.
- A change to a check comes with its test, and with the documents that name the check.
- Gate files (`.github/`, `contract/`, check scripts, test-runner settings) always get a full CI run.
