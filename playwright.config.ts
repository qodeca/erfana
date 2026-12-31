// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { defineConfig, type ReporterDescription } from '@playwright/test'
import dotenv from 'dotenv'
import { adoptWorkerDisplay } from './e2e/fixtures/workerDisplay'
import { parkedPattern } from './e2e/fixtures/parkedTests'

// Load .env file so E2E tests can access API keys (e.g., OPENAI_API_KEY)
dotenv.config()

// The OpenAI key is for the env-gated `transcription` project only (real, paid
// calls). Drop it from the runner's environment otherwise, so no other spec -
// including the ones that still launch the app with `...process.env` - can pass
// it on. The fixtures also build the app's environment from an allowlist
// (e2e/fixtures/isolation.ts), which never includes it.
if (process.env.ERFANA_E2E_TRANSCRIPTION !== '1') {
  delete process.env.OPENAI_API_KEY
}

// The Linux container gives every worker its own X display (e2e/docker/run-under-xvfb.sh): this config is loaded
// in each worker first, so the worker's DISPLAY – and every app it launches – is its own (e2e/fixtures/workerDisplay.ts).
adoptWorkerDisplay()

// A sharded run (ERFANA_E2E_SHARD=i/n, set by e2e-linux.yml through
// scripts/e2e-linux.sh) also writes a blob report: the workflow's merge job
// turns the shards' blobs into one HTML report with `playwright merge-reports`.
// run-suite.sh points it at .local/e2e-linux/blob-report/ (PLAYWRIGHT_BLOB_OUTPUT_DIR).
const shardBlobReporter: ReporterDescription[] = process.env.ERFANA_E2E_SHARD ? [['blob']] : []

export default defineConfig({
  testDir: './e2e', globalSetup: './e2e/global-setup.ts', // global setup: the run's ENGINE: line; stops a run whose engine set-up differs (engine plan T2)
  timeout: 60000,
  // Retries policy: 0 everywhere, CI included (operating model decision 10,
  // docs/testing/ai-agent-operating-model.md M0). A test that passes only on a
  // retry is a failure: retries hid the #493 freshness break as "flaky". A
  // test that fails at random goes in the flake ledger
  // (docs/testing/flake-ledger.md) and gets fixed; it is never retried green.
  retries: 0,
  // A test.only or describe.only left in a spec would make CI run just that
  // test and report green; on CI that fails the run instead.
  forbidOnly: !!process.env.CI,
  // Per-spec parallelism. Capped at 2 workers because most fixtures launch a
  // full Electron process plus a node-pty PTY plus chokidar watchers; on a
  // 10-core dev machine an unlimited cap saturates RAM and PTY handles, and
  // multiple windows pointed at the same shared PROJECT_ROOT collide on the
  // file-based ProjectLockService lock. Two workers gives near-2× speedup on
  // independent specs (testProject-based) and keeps the lock contention
  // window small enough to ignore. Raise only after auditing each spec's
  // PROJECT_ROOT usage and adding `describe.configure({ mode: 'serial' })`
  // to any that share state with a sibling worker.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 2,
  // Traces: `retain-on-failure`, because with no retries (above) a failure
  // never gets a second run, so `on-first-retry` would never write a trace.
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    // Emits a `[capability-summary] SKIPPED CAPABILITIES: …` line at end-of-run
    // so env-gated suites (e.g. transcription) are loudly auditable instead
    // of silently green. See e2e/reporters/capability-summary.ts.
    ['./e2e/reporters/capability-summary.ts'],
    // With --shard, deals tests out round-robin instead of Playwright's
    // equal-count slices, so the heavy browser-* and OS-focus tests spread
    // over every shard (e2e-linux.yml). Does nothing without --shard.
    ['./e2e/reporters/balanced-shards.ts'],
    ...shardBlobReporter
  ],
  // Never auto-write actuals as baselines. The explicit
  // `test:e2e:update-screenshots` script passes `--update-snapshots` which
  // overrides this config, so the baseline-generation path stays intact;
  // only the accidental "first run on a new platform writes whatever it
  // rendered as canonical" path is closed.
  updateSnapshots: 'none',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'electron',
      testMatch: '**/*.e2e.ts',
      testIgnore: ['**/visual-regression*', '**/audio-transcription*', '**/*.timing.e2e.ts', '**/*.perf.e2e.ts'],
      // Tests the owner parked because they fail at random (e2e/parked-tests.json). After its end date a test runs here again.
      grepInvert: parkedPattern(),
    },
    {
      // The parked tests, run each night (e2e-nightly.yml) so that their failures are still seen.
      name: 'parked',
      testMatch: '**/*.e2e.ts',
      testIgnore: ['**/visual-regression*', '**/audio-transcription*', '**/*.timing.e2e.ts', '**/*.perf.e2e.ts'],
      grep: parkedPattern(),
    },
    {
      // Timing gates (`*.timing.e2e.ts`): they assert a P95
      // budget, so they run alone, after the functional suite, with no second
      // Electron app sharing the CPU (owner decision 2026-11-04: in the full
      // run the save P95 missed 1000 ms by 1 ms, while it is ~780 ms alone).
      // The budgets are unchanged. A dependency failure in `electron` skips
      // them; run them alone with `--project=timing --no-deps`.
      name: 'timing',
      testMatch: '**/*.timing.e2e.ts',
      dependencies: ['electron'],
      fullyParallel: false,
      workers: 1,
    },
    {
      // Heavy performance tests (`*.perf.e2e.ts`, e.g. F-002's 25 MB page,
      // up to 30 min): last, alone, one worker. Beside the functional suite
      // they held a shared OS-focus lease for 6.5 min, longer than an
      // exclusive waiter's 170 s (e2e/fixtures/osFocusLock.ts), so an
      // @os-focus test in the other worker timed out (2026-11-08), and they
      // load the CPU the other worker's tests share. After `timing`, so the
      // timing gates also never share the machine with them. A failure
      // upstream skips them; run them alone with `--project=perf --no-deps`.
      name: 'perf',
      testMatch: '**/*.perf.e2e.ts',
      dependencies: ['timing'],
      fullyParallel: false,
      workers: 1,
    },
    {
      // The built-in browser's hostile-page suite: what the `Browser isolation`
      // CI job runs (browser-isolation.yml). A subset of the `electron` project,
      // so a bare `playwright test` runs these twice – every script names its
      // project. The `@hostile-page` tag picks the suite, never a title, so a
      // reworded title cannot drop a test: it sits on every describe of the first
      // three files and on the hostile local folder test of the fourth.
      // Retries 0, also on CI: a hostile page that gets through once and not
      // on the retry is an attack that worked, not a flake.
      // Run: npm run test:e2e:browser-isolation
      name: 'browser-isolation',
      testMatch: [
        '**/browser-tab-isolation.e2e.ts',
        '**/browser-hostile-pages.e2e.ts',
        '**/browser-hostile-terminal.e2e.ts',
        '**/browser-local-files.e2e.ts'
      ],
      grep: /@hostile-page/,
      retries: 0,
    },
    {
      // Env-gated project for capabilities that make real (paid) external
      // API calls. Audio transcription uses the OpenAI API; running it
      // unconditionally would charge on every PR. Gate on a project-level
      // env so the gating is visible in the project list (a missing
      // OPENAI_API_KEY inside a test that decided to run via `test.skip`
      // produces a silent green tick — see #36969 in microsoft/playwright).
      //
      // Enable with: ERFANA_E2E_TRANSCRIPTION=1 (and OPENAI_API_KEY set).
      // The capability-summary reporter logs whether this project ran.
      name: 'transcription',
      testMatch: '**/audio-transcription*.e2e.ts',
      grepInvert: process.env.ERFANA_E2E_TRANSCRIPTION === '1' ? undefined : /./,
    },
    {
      // Env-gated performance benchmarks (`*.bench.ts`). They record numbers
      // rather than assert behaviour, take minutes, and are only meaningful on
      // an otherwise idle machine, so they never run with the suite.
      // Enable with: ERFANA_E2E_BENCH=1 npx playwright test --project=bench
      // Records: docs/performance/.
      name: 'bench',
      testMatch: '**/*.bench.ts',
      fullyParallel: false,
      retries: 0,
      grepInvert: process.env.ERFANA_E2E_BENCH === '1' ? undefined : /./,
    },
    {
      // Guide task runs (`e2e/guide-tasks/*.guide.ts`). Each spec follows one
      // docs/user-guide how-to page step by step, finding controls by the
      // labels the page names, to prove the page still gets a reader to the
      // result. Run: npx playwright test --project=guide
      name: 'guide',
      testMatch: '**/guide-tasks/*.guide.ts',
      fullyParallel: false,
      retries: 0,
    },
    {
      // Every visual spec: visual-regression.e2e.ts (the app's core states) and
      // visual-regression.browser.e2e.ts (the built-in browser's surfaces). The
      // electron project ignores the same files (`**/visual-regression*`).
      name: 'visual',
      testMatch: '**/visual-regression*.e2e.ts',
      retries: 0, // Visual diffs must be investigated, not retried
      snapshotDir: './e2e/screenshots',
      snapshotPathTemplate: '{snapshotDir}/{arg}-{platform}{ext}',
      expect: {
        toHaveScreenshot: {
          maxDiffPixelRatio: 0.01,
          animations: 'disabled',
        },
      },
    },
  ],
})
