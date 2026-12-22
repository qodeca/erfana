// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Composed Playwright fixture export.
 *
 * Merges all fixture sets into a single `test` export that tests can import.
 * Chain order matters: app → project → POM → editor (each layer depends on layers above).
 *
 * Fixture dependency graph:
 * ```
 * Worker: userDataDir, homeDir
 * Test:   app → window → POM fixtures (keyboardHelper, terminalPage, monacoPage, ...)
 *         appWithProject → windowWithProject
 *         testProject → appWithTestProject → windowWithTestProject
 *                     → withSettings (side effect, must be destructured to activate)
 *                                            → withOpenFile (provides MonacoPage)
 * ```
 *
 * @example
 * ```typescript
 * import { test, expect } from './fixtures';
 *
 * test('terminal opens', async ({ terminalPage }) => {
 *   await terminalPage.open();
 * });
 * ```
 */

import {
  test as base,
  expect,
  _electron as electron,
  ElectronApplication,
  Page,
  TestInfo
} from '@playwright/test'
import { appWindow } from './appWindow'
import * as fs from 'fs'
import * as path from 'path'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { byTestId } from '../utils/locators'
import { waitForAppShell } from './appShell'
import { FailureLogs } from './failureLogs'
import { KeyboardHelper } from '../pages/keyboard.helper'
import { TerminalPage } from '../pages/terminal.page'
import { MonacoPage } from '../pages/monaco.page'
import { MermaidPage } from '../pages/mermaid.page'
import { ProjectTreePage } from '../pages/project-tree.page'
import { buildVisualLaunchOptions, forceCloseApp, resizeBrowserWindow } from './launch-helpers'
import {
  E2E_TEMP_DIR,
  buildAppEnv,
  closeAppAndWait,
  createWorkerHome,
  E2E_CHROMIUM_ARGS,
  projectEngineEnv,
  removeDirWithRetry
} from './isolation'
import { displayPerWorker } from './workerDisplay'
import {
  acquireOsFocusLock,
  focusAppWindow,
  movePointerOffWindow,
  OS_FOCUS_LOCK_FIXTURE_TIMEOUT_MS,
  OS_FOCUS_TAG
} from './osFocusLock'
import { acquireClipboardLock, CLIPBOARD_TAG } from './clipboardLock'

const PROJECT_ROOT = path.join(__dirname, '..', '..')
const DEFAULT_TEST_PROJECT = process.env.ERFANA_TEST_PROJECT || PROJECT_ROOT

/** Default seed files used when `testProjectFiles` is empty (`{}`). */
const DEFAULT_SEED_FILES: Record<string, string> = {
  'test.md': '# Test Document\n\nTest content.\n'
}

/**
 * Chromium's on-disk renderer storage directories, relative to `userDataDir`.
 *
 * `localStorage` lives in `Local Storage/leveldb`; `Session Storage` is wiped
 * alongside it so a spec cannot be reset "half way".
 */
const RENDERER_STORAGE_DIRS = ['Local Storage', 'Session Storage']

/**
 * Delete the renderer's persisted web storage before the app starts.
 *
 * MUST run pre-launch. Clearing `localStorage` from inside an already-running
 * renderer is too late for anything read at module scope: zustand's `persist`
 * with a synchronous storage backend hydrates AT STORE CREATION, so a store
 * behind a static import (CameraDialog ← TerminalPanel) has already taken its
 * copy by the time the first `page.evaluate` runs. Removing the key afterwards
 * leaves the in-memory map untouched.
 *
 * `userDataDir` is WORKER-scoped while the app fixtures are TEST-scoped, so
 * without this a preference written by one test is still on disk for the next
 * one — including the next pass of `--repeat-each`, and including a run that
 * crashed before any cleanup.
 *
 * Best-effort: a storage-reset problem must never masquerade as a behavioural
 * failure, so an unlink error is warned about, not thrown.
 *
 * @param userDataDir - The worker's isolated Electron user-data directory
 */
async function resetRendererStorageDirs(userDataDir: string): Promise<void> {
  for (const dir of RENDERER_STORAGE_DIRS) {
    try {
      await fs.promises.rm(path.join(userDataDir, dir), { recursive: true, force: true })
    } catch (error) {
      console.warn(`[fixture] could not reset ${dir} in ${userDataDir}:`, error)
    }
  }
}

/**
 * Launch an Electron app with consistent teardown.
 *
 * Shared by `app`, `appWithProject`, and `appWithTestProject` fixtures.
 *
 * @param args - Launch arguments, before `--user-data-dir`
 * @param userDataDir - Worker-scoped user-data directory
 * @param homeDir - Worker-scoped sandbox home (`~/.erfana`, `~/.claude`, ...)
 * @param use - Playwright's fixture consumer
 * @param testInfo - The test; when it fails, the app's logs from this launch are attached to it (`failureLogs.ts`)
 * @param resetRendererStorage - Wipe persisted web storage before launching
 */
async function launchApp(
  args: string[],
  userDataDir: string,
  homeDir: string,
  use: (app: ElectronApplication) => Promise<void>,
  testInfo: TestInfo,
  resetRendererStorage = false,
  appEnv: Record<string, string> = {}
): Promise<void> {
  if (resetRendererStorage) {
    await resetRendererStorageDirs(userDataDir)
  }

  const logs = await FailureLogs.mark(homeDir)
  const app = await electron.launch({
    args: [...args, `--user-data-dir=${userDataDir}`, ...E2E_CHROMIUM_ARGS],
    env: buildAppEnv({ homeDir, extra: { ...projectEngineEnv(testInfo.project), ...appEnv } })
  })

  await use(app)

  // KNOWN_WAIT: electron-log flush before close (teardown path, not assertion)
  await new Promise((resolve) => setTimeout(resolve, 100))
  try {
    await closeAppAndWait(app)
  } finally {
    await logs.attachIfFailed(testInfo)
  }
}

/**
 * Get the first window and wait for it to be ready.
 *
 * Shared by `window`, `windowWithProject`, and `windowWithTestProject` fixtures.
 */
async function getReadyWindow(
  app: ElectronApplication,
  options: { waitForProjectTree?: boolean; needsOsFocus?: boolean } = {}
): Promise<Page> {
  const window = await appWindow(app)
  await window.waitForLoadState('domcontentloaded')
  await waitForAppShell(window)
  if (options.waitForProjectTree) {
    await byTestId(window, TEST_IDS.PROJECT_TREE).waitFor({ state: 'visible', timeout: 15000 })
  }
  // Keep the real mouse pointer off the window (see movePointerOffWindow);
  // a test holding the exclusive OS-focus lease (osFocusLock.ts) also gets its
  // window made key now, so it starts from a known focus state.
  await movePointerOffWindow(app, options.needsOsFocus === true)
  if (options.needsOsFocus) await focusAppWindow(app)
  return window
}

type WorkerFixtures = {
  userDataDir: string
  /**
   * Sandbox home directory. Passed to the app as HOME / USERPROFILE (plus the
   * per-user config and cache folders), so `~/.erfana` and `~/.claude` resolve
   * inside it and never touch the developer's real home. Logs land in
   * `appLogsDir(homeDir)`.
   */
  homeDir: string
}

type TestFixtures = {
  /**
   * Extra Chromium/Electron command-line switches appended to the launch args
   * of `app`, `appWithProject` and `appWithTestProject`.
   *
   * Override per-spec with
   * `test.use({ extraLaunchArgs: ['--use-fake-device-for-media-stream'] })`.
   */
  extraLaunchArgs: string[]
  /**
   * Delete the renderer's persisted `localStorage` / `sessionStorage` before
   * `app`, `appWithProject` and `appWithTestProject` launch. Default `true`:
   * the storage folder lives as long as the worker, so without the wipe a test
   * inherits the previous test's panel widths and other saved layout (two
   * specs failed that way – flake ledger). A spec that checks state saved by an
   * earlier launch in the same worker opts out with
   * `test.use({ resetRendererStorage: false })`; clearing it from inside the page
   * is too late, see {@link resetRendererStorageDirs}.
   */
  resetRendererStorage: boolean
  /**
   * Extra environment variables for the launched app, applied last. The suite
   * runs with the menu layer off (`ERFANA_MENU_LAYER=0`, `buildAppEnv`); a
   * spec about the layer turns it on with
   * `test.use({ appEnv: { ERFANA_MENU_LAYER: '1' } })` (#530 slice 12).
   */
  appEnv: Record<string, string>
  /**
   * The test needs its window to be the OS key window: native focus, window
   * blur, focus moving into a page's `WebContentsView`. Default `false`.
   *
   * `true` takes the OS-focus lock EXCLUSIVE, so no other e2e app runs while
   * the test does, and the `window*` fixtures make the window key before the
   * test starts. Set per file or describe:
   * `test.use({ needsOsFocus: true })`; for one test, tag it
   * `{ tag: OS_FOCUS_TAG }` instead. See e2e/fixtures/osFocusLock.ts.
   */
  needsOsFocus: boolean
  /**
   * The test writes or reads the system clipboard. Default `false`.
   *
   * `true` takes the machine-wide clipboard lease, so no other clipboard test
   * – in any file, on any worker – runs while this one does. Set per file or
   * describe: `test.use({ needsClipboard: true })`; for one test, tag it
   * `{ tag: CLIPBOARD_TAG }` instead. See e2e/fixtures/clipboardLock.ts.
   */
  needsClipboard: boolean
  /**
   * Auto fixture: holds the clipboard lease for the whole test when
   * `needsClipboard` or the `@clipboard` tag asks for it (`true` says it does).
   * Taken before the OS-focus lock, so the two are always acquired in one order.
   */
  clipboardLock: boolean
  /**
   * Auto fixture: holds the OS-focus lock for the whole test – shared, or
   * exclusive with `needsOsFocus` or the `@os-focus` tag (`exclusive` says
   * which). Every launch fixture depends on it, so the lock is taken before
   * the app starts and released after it has closed.
   */
  osFocusLock: { exclusive: boolean }
  app: ElectronApplication
  window: Page
  appWithProject: ElectronApplication
  windowWithProject: Page
  // Test project fixtures
  /**
   * Seed files for testProject. Default: `{}` (uses DEFAULT_SEED_FILES with `test.md`).
   * Override with `test.use({ testProjectFiles: { 'file.md': 'content' } })`.
   */
  testProjectFiles: Record<string, string>
  testProject: { path: string }
  projectSettings: Record<string, unknown> | undefined
  /**
   * Side-effect fixture – writes `.erfana/settings.json` when `projectSettings` is set.
   * Returns `void`; must be destructured in the test signature to activate.
   */
  withSettings: void
  openFilePath: string | undefined
  appWithTestProject: ElectronApplication
  windowWithTestProject: Page
  /**
   * Opens a file in the editor and provides a ready MonacoPage.
   * Returns `undefined` when `openFilePath` is not set.
   * Typed as `MonacoPage | undefined` due to Playwright fixture limitations –
   * use `withOpenFile!` (non-null assertion) when `openFilePath` is configured.
   */
  withOpenFile: MonacoPage | undefined
  // POM fixtures
  keyboardHelper: KeyboardHelper
  terminalPage: TerminalPage
  monacoPage: MonacoPage
  mermaidPage: MermaidPage
  projectTreePage: ProjectTreePage
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  // Worker-scoped: isolated user data directory
  userDataDir: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })

      const userDataDir = await fs.promises.mkdtemp(
        path.join(E2E_TEMP_DIR, `worker-${workerInfo.workerIndex}-`)
      )

      await use(userDataDir)

      await removeDirWithRetry(userDataDir)
    },
    { scope: 'worker' }
  ],

  // Worker-scoped: isolated home directory
  homeDir: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      const homeDir = await createWorkerHome(`home-${workerInfo.workerIndex}-`)

      await use(homeDir)

      await removeDirWithRetry(homeDir)
    },
    { scope: 'worker' }
  ],

  // Option: extra launch switches (override with test.use())
  extraLaunchArgs: [[], { option: true }],

  // Option: pre-launch wipe of persisted renderer storage (override with test.use())
  resetRendererStorage: [true, { option: true }],

  // Option: extra app environment (override with test.use())
  appEnv: [{}, { option: true }],

  // Option: the test needs OS keyboard focus (override with test.use())
  needsOsFocus: [false, { option: true }],

  // Auto, test-scoped: the OS-focus lock (osFocusLock.ts). Auto so a spec that
  // launches its own app (`electron.launch` in the test) is covered too; its
  // own timeout so waiting for the other worker's test does not eat this one's.
  // Option: the test uses the system clipboard (override with test.use())
  needsClipboard: [false, { option: true }],

  // Auto, test-scoped: the clipboard lease (clipboardLock.ts). Auto for the
  // same reason as the OS-focus lock below, with its own timeout likewise.
  clipboardLock: [
    async ({ needsClipboard }, use, testInfo) => {
      if (!needsClipboard && !testInfo.tags.includes(CLIPBOARD_TAG)) {
        await use(false)
        return
      }
      const lease = await acquireClipboardLock()
      try {
        await use(true)
      } finally {
        lease.release()
      }
    },
    { auto: true, timeout: OS_FOCUS_LOCK_FIXTURE_TIMEOUT_MS }
  ],

  // Depends on `clipboardLock` only for the order: clipboard first, then focus.
  osFocusLock: [
    async ({ needsOsFocus, clipboardLock: _clipboard }, use, testInfo) => {
      const exclusive = needsOsFocus || testInfo.tags.includes(OS_FOCUS_TAG)
      // With an X display per worker (the Linux container) no other worker's app can take this one's focus: the lock
      // is held shared, and the test still gets its window focused (`exclusive` below).
      const lease = await acquireOsFocusLock(exclusive && !displayPerWorker() ? 'exclusive' : 'shared')
      try {
        await use({ exclusive })
      } finally {
        lease.release()
      }
    },
    { auto: true, timeout: OS_FOCUS_LOCK_FIXTURE_TIMEOUT_MS }
  ],

  // Test-scoped: app launch
  app: async ({ userDataDir, homeDir, extraLaunchArgs, resetRendererStorage, appEnv, osFocusLock: _lock }, use, testInfo) => {
    await launchApp(
      [PROJECT_ROOT, ...extraLaunchArgs],
      userDataDir,
      homeDir,
      use,
      testInfo,
      resetRendererStorage,
      appEnv
    )
  },

  // Test-scoped: main window
  window: async ({ app, osFocusLock }, use) => {
    await use(await getReadyWindow(app, { needsOsFocus: osFocusLock.exclusive }))
  },

  // Test-scoped: app with project loaded
  appWithProject: async (
    { userDataDir, homeDir, extraLaunchArgs, resetRendererStorage, appEnv, osFocusLock: _lock },
    use,
    testInfo
  ) => {
    await launchApp(
      [PROJECT_ROOT, DEFAULT_TEST_PROJECT, ...extraLaunchArgs],
      userDataDir,
      homeDir,
      use,
      testInfo,
      resetRendererStorage,
      appEnv
    )
  },

  // Test-scoped: window with project loaded
  windowWithProject: async ({ appWithProject, osFocusLock }, use) => {
    await use(
      await getReadyWindow(appWithProject, { waitForProjectTree: true, needsOsFocus: osFocusLock.exclusive })
    )
  },

  // --- Test project fixtures ---

  // Option: seed files for testProject (override with test.use())
  testProjectFiles: [{}, { option: true }],

  // Test-scoped: isolated project directory with seed files
  testProject: async ({ testProjectFiles }, use) => {
    await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })

    const projectPath = await fs.promises.mkdtemp(path.join(E2E_TEMP_DIR, 'test-'))
    const hasCustomFiles = Object.keys(testProjectFiles).length > 0
    const files = hasCustomFiles ? testProjectFiles : DEFAULT_SEED_FILES

    for (const [name, content] of Object.entries(files)) {
      const resolved = path.resolve(projectPath, name)
      const rel = path.relative(path.resolve(projectPath), resolved)
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`testProjectFiles key "${name}" escapes project directory`)
      }
      const filePath = path.join(projectPath, name)
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
      await fs.promises.writeFile(filePath, content, 'utf-8')
    }

    await use({ path: projectPath })

    // appWithTestProject depends on this fixture, so the app has already been
    // closed and awaited by now; the retry covers the short window Windows
    // keeps handles open.
    await removeDirWithRetry(projectPath)
  },

  // Option: project settings to write (override with test.use())
  projectSettings: [undefined, { option: true }],

  // Test-scoped: writes .erfana/settings.json to testProject before use.
  // No teardown needed – testProject owns directory cleanup.
  withSettings: async ({ testProject, projectSettings }, use) => {
    if (projectSettings !== undefined) {
      const settingsDir = path.join(testProject.path, '.erfana')
      await fs.promises.mkdir(settingsDir, { recursive: true })
      await fs.promises.writeFile(
        path.join(settingsDir, 'settings.json'),
        JSON.stringify(projectSettings, null, 2),
        'utf-8'
      )
    }

    await use()
  },

  // Option: file path to open in editor (override with test.use())
  openFilePath: [undefined, { option: true }],

  // Test-scoped: app launched, then the test project is opened via IPC.
  //
  // The main process doesn't parse a project path from CLI args — it strips
  // `--new-window` and ignores the rest (see src/main/index.ts). The legacy
  // pattern of passing `testProject.path` as argv silently fell back to
  // electron-store's last-opened-project memory, which made these fixtures
  // unreliable and forced the `test.fixme` blocks in fixture-smoke.e2e.ts.
  //
  // The canonical pattern lives in the old fixtures.ts visualWindowWithProject
  // (line ~414): launch with no project args, then call the existing
  // `file:openProjectByPath` IPC handler from the renderer to open the path.
  // That handler is already production-tested and respects the project
  // safeguards (path validation, lockfile, watchers).
  // `extraLaunchArgs` is threaded in here as well as into `app` — REQUIRED, not
  // optional: specs that need switches (e.g. the fake camera in
  // camera-mirror.e2e.ts) run on `windowWithTestProject`, which is fed by this
  // fixture. Wiring only `app` would silently drop the switches.
  // `testProject` is a dependency only for teardown order: Playwright tears a
  // fixture down before the fixtures it depends on, so the app is closed BEFORE
  // its project folder is removed. Without it the folder went first and, on
  // Windows, stayed locked by the still-running app (EBUSY, #134).
  appWithTestProject: async (
    {
      userDataDir,
      homeDir,
      extraLaunchArgs,
      resetRendererStorage,
      appEnv,
      testProject: _testProject,
      osFocusLock: _lock
    },
    use,
    testInfo
  ) => {
    await launchApp(
      [PROJECT_ROOT, ...extraLaunchArgs],
      userDataDir,
      homeDir,
      use,
      testInfo,
      resetRendererStorage,
      appEnv
    )
  },

  // Test-scoped: window from appWithTestProject with the project opened.
  windowWithTestProject: async ({ appWithTestProject, testProject, osFocusLock }, use) => {
    const window = await getReadyWindow(appWithTestProject, { needsOsFocus: osFocusLock.exclusive })
    await window.evaluate(async (projectPath) => {
      // window.api is the preload-bridge contextBridge surface; cast for
      // ergonomics — same shape as fixtures.ts:414-418 uses.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (window as any).api.file.openProjectByPath({ projectPath })
    }, testProject.path)
    await byTestId(window, TEST_IDS.PROJECT_TREE).waitFor({
      state: 'visible',
      timeout: 15000
    })
    if (osFocusLock.exclusive) await focusAppWindow(appWithTestProject)
    await use(window)
  },

  // Test-scoped: opens a file in the editor and provides MonacoPage.
  // Uses clickFileByName (basename match) – works for flat projects with unique filenames.
  // For nested projects with duplicate basenames, use ProjectTreePage.clickFileInTree() directly.
  withOpenFile: async (
    { windowWithTestProject, openFilePath, testProjectFiles },
    use
  ) => {
    if (openFilePath === undefined) {
      await use(undefined)
      return
    }

    const effectiveFiles = Object.keys(testProjectFiles).length > 0
      ? testProjectFiles
      : DEFAULT_SEED_FILES
    if (!(openFilePath in effectiveFiles)) {
      throw new Error(
        `openFilePath "${openFilePath}" not found in testProjectFiles. ` +
          `Available: ${Object.keys(effectiveFiles).join(', ')}`
      )
    }

    const keyboard = new KeyboardHelper(windowWithTestProject)
    const projectTree = new ProjectTreePage(windowWithTestProject)
    const monaco = new MonacoPage(windowWithTestProject, keyboard)

    await projectTree.clickFileByName(path.basename(openFilePath))
    await monaco.waitForReady()

    await use(monaco)
  },

  // --- POM fixtures ---

  // POM fixtures – bound to `window` (no-project window).
  // Tests using `windowWithProject` should instantiate POMs directly:
  //   const terminal = new TerminalPage(windowWithProject)
  keyboardHelper: async ({ window }, use) => {
    await use(new KeyboardHelper(window))
  },

  terminalPage: async ({ window }, use) => {
    await use(new TerminalPage(window))
  },

  monacoPage: async ({ window, keyboardHelper }, use) => {
    await use(new MonacoPage(window, keyboardHelper))
  },

  mermaidPage: async ({ window }, use) => {
    await use(new MermaidPage(window))
  },

  projectTreePage: async ({ window }, use) => {
    await use(new ProjectTreePage(window))
  }
})

export { expect }
export { OS_FOCUS_TAG } from './osFocusLock'
export { CLIPBOARD_TAG } from './clipboardLock'

export function getTestProjectPath(): string {
  return DEFAULT_TEST_PROJECT
}

// ---------------------------------------------------------------------------
// Visual regression fixtures
// ---------------------------------------------------------------------------
//
// `visualTest` is a separate fixture set tuned for screenshot-based tests:
// a pinned window content size at 1× DPR, CI-only video recording, and a
// dedicated worker-scoped userDataDir prefix so visual workers don't share
// state with functional workers. Imported by e2e/visual-regression.e2e.ts.
//
// Moved here from the legacy e2e/fixtures.ts in Phase E.2 of the test-infra
// plan. fixtures.ts now re-exports `visualTest` from this module to keep the
// `from './fixtures'` import working until Phase E.4 deletes the file and
// switches visual-regression.e2e.ts to `from './fixtures/index'`.

/**
 * Worker-scoped userDataDir factory with a configurable prefix. Lets the
 * visual fixture set own its own pool of temp dirs so a functional run and
 * a visual run sharing the same worker index don't collide.
 */
function createUserDataDirFixture(prefix: string) {
  return [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use: (value: string) => Promise<void>, workerInfo: { workerIndex: number }) => {
      await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })
      const userDataDir = await fs.promises.mkdtemp(
        path.join(E2E_TEMP_DIR, `${prefix}${workerInfo.workerIndex}-`)
      )
      await use(userDataDir)
      await removeDirWithRetry(userDataDir)
    },
    { scope: 'worker' as const }
  ]
}

/**
 * Content size of the visual window. The committed baselines were captured at
 * the content area of the app's default 1400×900 window, because the old
 * resize to 1280×800 ran before the window existed and did nothing (#267).
 * Pinning that size keeps every baseline valid and makes the capture
 * independent of the host's window chrome. A new size means new baselines on
 * every platform.
 */
export const VISUAL_CONTENT_SIZE =
  process.platform === 'darwin' ? { width: 1400, height: 868 } : { width: 1384, height: 861 }

type VisualTestFixtures = {
  /** Electron app with a pinned content size (`VISUAL_CONTENT_SIZE`), 1× DPR, and CI video recording. */
  visualApp: ElectronApplication
  /** Window from visual app, ready for screenshot capture. */
  visualWindow: Page
  /** Isolated test project directory with seed markdown files. */
  visualTestProject: string
  /** Visual app with a project loaded. */
  visualAppWithProject: ElectronApplication
  /** Window from visual app with project, ready for screenshot capture. */
  visualWindowWithProject: Page
  /**
   * Extra Chromium switches for both visual apps, appended after the defaults.
   * Empty by default, so the existing baselines launch exactly as before; the
   * built-in browser visuals pass the sealed-network switches
   * (`BROWSER_CHROMIUM_ARGS`) through it.
   */
  visualExtraLaunchArgs: string[]
  /**
   * Wipe the renderer's persisted web storage before the visual app with a
   * project launches (see `resetRendererStorageDirs`). Off by default, so the
   * existing baselines launch exactly as before. `userDataDir` is worker-scoped,
   * so without it a panel size or divider one test persisted shapes the next
   * test's layout, and an element shot's size depends on test order.
   */
  visualResetRendererStorage: boolean
}

const VISUAL_TEST_SEED_FILES: Record<string, string> = {
  'README.md': `# Visual test project

This is a test document used for visual regression testing.

## Features

- Markdown rendering
- Code blocks
- Lists and headings

\`\`\`typescript
const greeting = 'Hello, world!'
console.log(greeting)
\`\`\`

> A blockquote for visual variety.
`
}

export const visualTest = base.extend<VisualTestFixtures, WorkerFixtures>({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  userDataDir: createUserDataDirFixture('worker-visual-') as any,

  homeDir: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, workerInfo) => {
      const homeDir = await createWorkerHome(`home-visual-${workerInfo.workerIndex}-`)
      await use(homeDir)
      await removeDirWithRetry(homeDir)
    },
    { scope: 'worker' }
  ],

  visualExtraLaunchArgs: [[], { option: true }],
  visualResetRendererStorage: [false, { option: true }],

  visualApp: async ({ userDataDir, homeDir, visualExtraLaunchArgs }, use) => {
    const opts = buildVisualLaunchOptions(userDataDir, undefined, homeDir)
    opts.args.push(...visualExtraLaunchArgs)
    const app = await electron.launch(opts)
    await resizeBrowserWindow(app, VISUAL_CONTENT_SIZE.width, VISUAL_CONTENT_SIZE.height)
    await use(app)
    await forceCloseApp(app)
  },

  visualWindow: async ({ visualApp }, use) => {
    const window = await appWindow(visualApp)
    await window.waitForLoadState('domcontentloaded')
    await waitForAppShell(window)
    await use(window)
  },

  // eslint-disable-next-line no-empty-pattern
  visualTestProject: async ({}, use) => {
    await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })
    const stat = await fs.promises.lstat(E2E_TEMP_DIR)
    if (stat.isSymbolicLink()) {
      throw new Error(
        `.e2e-temp is a symlink – refusing to create fixture project. Remove or replace with a real directory to continue.`
      )
    }
    const tmpParent = await fs.promises.mkdtemp(path.join(E2E_TEMP_DIR, 'visual-'))
    try {
      const projectPath = path.join(tmpParent, 'visual-project')
      await fs.promises.mkdir(projectPath)
      for (const [name, content] of Object.entries(VISUAL_TEST_SEED_FILES)) {
        await fs.promises.writeFile(path.join(projectPath, name), content, 'utf-8')
      }
      await use(projectPath)
    } finally {
      await removeDirWithRetry(tmpParent)
    }
  },

  // `visualTestProject` is a dependency only for teardown order: the app closes
  // before its project folder is removed (see appWithTestProject).
  visualAppWithProject: async (
    { userDataDir, homeDir, visualExtraLaunchArgs, visualResetRendererStorage, visualTestProject: _visualTestProject },
    use
  ) => {
    if (visualResetRendererStorage) await resetRendererStorageDirs(userDataDir)
    const opts = buildVisualLaunchOptions(userDataDir, undefined, homeDir)
    opts.args.push(...visualExtraLaunchArgs)
    const app = await electron.launch(opts)
    await resizeBrowserWindow(app, VISUAL_CONTENT_SIZE.width, VISUAL_CONTENT_SIZE.height)
    await use(app)
    await forceCloseApp(app)
  },

  visualWindowWithProject: async ({ visualAppWithProject, visualTestProject }, use) => {
    const window = await appWindow(visualAppWithProject)
    await window.waitForLoadState('domcontentloaded')
    await waitForAppShell(window)

    // Open the project via IPC – Erfana's main process does not parse project
    // paths from process.argv; the CLI arg in appWithProject only works because
    // electron-store restores the last project. With isolated userDataDir (no
    // persisted state), IPC openProjectByPath is the only reliable way to load
    // a specific project. Same pattern as windowWithTestProject above (Phase E.1).
    await window.evaluate(async (projectPath: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (window as any).api.file.openProjectByPath({ projectPath })
    }, visualTestProject)

    const fileNodes = window.locator(`[data-testid^="project-tree-node-file-"]`)
    await expect(fileNodes.first()).toBeVisible({ timeout: 15000 })

    await use(window)
  }
})
