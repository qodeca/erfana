# E2E CI/CD

CI/CD integration for the Playwright E2E suites.

For debugging locally, use the standard Playwright tooling – `PWDEBUG=1` for the
Inspector, `npx playwright show-trace <trace.zip>` for a failed run's trace, and
`npm run test:e2e -- --show` (or its alias `npm run test:e2e:headed`) for a visible
window. A plain `npm run test:e2e` is headless – in Docker on Linux, in the Tart VM on
macOS – so the Inspector and a watched run both need `--show`
([e2e-testing.md § Headless by default](./e2e-testing.md#headless-by-default---show-to-watch)).
Apart from `--show`, none of it is customised here, so
the [Playwright debugging docs](https://playwright.dev/docs/debug) are the
better reference.

**Related documentation**:

- [E2E Testing Guide](./e2e-testing.md) - Main E2E documentation
- [E2E Helpers](./e2e-helpers.md) - Test utilities

---

## CI/CD integration

Full CI pipeline documentation is in [docs/ci.md](../ci.md). Quick E2E-specific summary:

- **`e2e.yml` is currently disabled** (2026-04-25, pre-migration commit `997ba65`, which does not resolve on `qodeca/erfana`) — see [docs/ci.md § E2E Tests (disabled)](../ci.md#e2e-tests-e2eyml-disabled) for the rationale (macos-latest instability) and re-enable command. Until it is restored, E2E on CI runs on Linux only: the `E2E (Linux, xvfb)` job (`e2e-linux.yml`), required on `develop`, plus an advisory own-engine lane and a nightly run ([ci.md § Linux e2e](../ci.md#linux-e2e-e2e-linuxyml)).
- **`checks.yml`** (separate workflow) runs lint / typecheck / unit tests / coverage / build / license compliance (plus the npm audit signatures and release-readiness jobs, which are not required) on every push to any branch – see [docs/ci.md § Quality Checks](../ci.md#quality-checks-checksyml). It is unaffected by the E2E disable.
- **Historical config** (applies if/when `e2e.yml` is re-enabled): runs on `push` to `develop` and `main` and on all PRs; pipeline = `npm ci` → `electron-vite build` → `playwright test --project=electron` → upload `test-results/` + `playwright-report/` (30-day retention on `develop` or `main`, 14-day on PRs); visual suite was scoped out via `--project=electron` due to the macos-latest `waitForLoadState('domcontentloaded')` hang — see [docs/ci.md § Visual regression on CI](../ci.md#visual-regression-on-ci) for root-cause notes.

### E2E-specific CI notes (apply when workflow is re-enabled)

- Traces kept for every failed test (`trace: 'retain-on-failure'` in `playwright.config.ts` – with no retries, a failure never gets a second attempt to trace); screenshots on failure only
- Playwright `retries: 0` everywhere, CI included (operating model M0): a test that passes only on a second try counts as a failure and goes in the [flake ledger](./flake-ledger.md); `visual` also pins `retries: 0` (visual diffs should be investigated, not retried — spec 019-FR-003)
- `forbidOnly` on CI (`playwright.config.ts`): a `test.only` or `describe.only` left in a spec fails the run with "item focused with '.only' is not allowed" instead of running that test alone and reporting green. A local run still allows `.only` for debugging
- Timeout budget: 30 min for the full job (set in `e2e.yml`)
- Video recording wraps `electron.launch()` only when `process.env.CI` is set – see `buildVisualLaunchOptions` in `e2e/fixtures/launch-helpers.ts`
