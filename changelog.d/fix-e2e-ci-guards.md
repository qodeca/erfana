### Internal

- **A stray `test.only` now fails the CI e2e run instead of shrinking it.** `playwright.config.ts`
  sets `forbidOnly` on CI, so a focused test can no longer turn a full run into a green run of one
  test.
- **A change to a `.md` file under `src/` or `e2e/` now runs the Linux e2e suite.** The docs-only
  skip in `e2e-linux.yml` treated the bundled prompt templates and the e2e golden files as
  documentation, so a change to them passed the required check with no tests run.
