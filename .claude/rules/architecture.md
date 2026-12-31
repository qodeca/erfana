---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
---

# Architecture, test-first and smells in `src/`

## Where code goes

- `main`, `preload` and `renderer` share code only through `src/shared`. Lint enforces it.
- A file in `src/main/ipc/` checks the sender and the payload, calls one service and returns the result.
  The steps of the use case live in the service. Do not copy `transcription-handlers.ts`: it predates this rule.
- In main, imports point one way: `ipc` → `services` → `utils`. In the renderer: components → hooks →
  stores and services → `utils`. A lower layer never imports a higher one.
- Wiring files are exempt: `src/main/index.ts`, `src/main/ipc/preview-handlers.ts`,
  `src/main/ipc/preview/buildPreviewGraph.ts`, `src/main/services/browser/browserAppSetup.ts`.
- A new main service gets what it needs through its constructor and is created in one wiring file. Many
  older services export a global instance (`export const fileService = …`); do not add another.
- The renderer reaches the preload bridge only through a gateway in `src/renderer/src/services/`.
- A rule that can be a plain function goes into a `*.logic.ts` file next to its component, with its own test.
- Reuse before you write: atomic writes, locks, path comparison, redaction and time-outs are in
  `src/main/utils/`, path confinement in `src/main/ipc/confinement/`, renderer paths in `utils/fileUtils.ts`.

## Change the design in small steps

- When a change is hard to make, first refactor until it is easy, in its own `refactor:` commit.
- Add an abstraction at the second real use, not for a need you expect.
- Before you replace a mechanism that works, list what depends on it and what its default path guarantees.
  Compare the default path before and after. A replacement that ships switched off replaces nothing.

## Test-first

See the test fail for the right reason before you write the code, for: a bug fix; logic with clear rules
(parsers, reducers, schemas, path and permission checks); a message contract between app parts; and saving,
locking or anything that could lose data.

Not needed for layout and styling, for connecting existing parts, for a refactoring that existing tests
cover, or for an experiment. Throw an experiment away, or test it before the merge.

## Size

A file on the too-long list may shrink, never grow. Split it by responsibility, so that a typical change
touches one part, then run `npm run lint:max-lines -- --update`. Never add a lint override or raise a limit.

Lint also refuses a function over 100 lines, code nested deeper than 4 blocks, and an import that points the wrong
way. Older code that breaks these limits is counted per file in `eslint-suppressions.json`. The list may only
shrink: after a repair, run `npx eslint . --prune-suppressions` and lower the totals in
`scripts/eslint-code-limits.test.mjs`.
