// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A menu over a browser tab never leaves the page blank (#530 UAT 6, plan
 * slice 3).
 *
 * The bug: every shared context menu – the project tree's too – registered a
 * whole-window occluder, so the native-view guard took the browser page off
 * screen and nothing drew in its place: Erfana's empty background, under a
 * menu that never reached the page. Now a menu's occluder carries its rect,
 * so:
 *
 * - a menu that misses the page leaves it attached (live) the whole time;
 * - a menu that crosses the page area swaps the page for its still picture
 *   first – every time main takes the page view off the window, the picture
 *   is already in the page area;
 * - when no picture can be taken, the page still goes (fail-closed: the menu
 *   is never left under a live page).
 *
 * The page is a tab that a page opened: that one is a native view. The tab a user opens is a `<webview>`
 * inside the window, and a menu is simply drawn over it.
 *
 * Main-side facts come from the test hooks (`attached`) and from a recorder
 * on the window's `removeChildView` (as `browser-pick-send.bench.ts` does).
 * Condition-based waits only.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage, type BrowserPanelUi } from './pages/browser-tab-ui.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import { EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'

const WAIT_MS = 15_000

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * One page-view removal main made, and whether the still picture was in the
 * page area then: `null` until the read answers, `'unread'` when the bounded
 * read failed (a test failure: the answer is unknown).
 */
interface Detach {
  stillShown: boolean | null | 'unread'
}

/** Load `url` through the address bar and wait until the page takes input. */
async function loadPage(panel: BrowserPanelUi, url: string): Promise<void> {
  await panel.load(url)
  await panel.waitForState({ committedUrl: url, loading: false })
  const page = await panel.page()
  await page.waitForLoaded(url)
  await page.waitForInputReady()
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('element has no box')
  return box
}

/**
 * Record every child-view removal on every window from now on, each with
 * whether the browser still image was in the renderer's DOM at that moment
 * (read right after; the picture only goes once the page is back).
 */
async function recordDetaches(app: ElectronApplication): Promise<void> {
  await installBoundedExec(app)
  await app.evaluate(({ BrowserWindow }, { stillId, capMs }) => {
    const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test-only record on main's globalThis
    const g = globalThis as any
    const record: Array<{ stillShown: boolean | null | 'unread' }> = []
    g.__treeMenuDetaches = record
    for (const win of BrowserWindow.getAllWindows()) {
      const view = win.contentView
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- restored by restoreDetaches
      const own = view as any
      if (own.__treeMenuRemove === undefined) own.__treeMenuRemove = view.removeChildView.bind(view)
      view.removeChildView = (child: Parameters<typeof view.removeChildView>[0]) => {
        const entry: { stillShown: boolean | null | 'unread' } = { stillShown: null }
        record.push(entry)
        exec<boolean>(win.webContents, `document.querySelector('[data-testid="${stillId}"]') !== null`, capMs, 'still read').then(
          (shown) => {
            entry.stillShown = shown
          },
          () => {
            entry.stillShown = 'unread'
          }
        )
        return own.__treeMenuRemove(child)
      }
    }
  }, { stillId: BROWSER_TEST_IDS.STILL, capMs: EXEC_READ_CAP_MS })
}

async function detaches(app: ElectronApplication): Promise<Detach[]> {
  return app.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the record above
    return [...((globalThis as any).__treeMenuDetaches as Detach[])].map((d) => ({ ...d }))
  })
}

async function restoreDetaches(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the saved original
      const own = win.contentView as any
      if (own.__treeMenuRemove !== undefined) {
        win.contentView.removeChildView = own.__treeMenuRemove
        delete own.__treeMenuRemove
      }
    }
  })
}

/** Right-click the project root row at `x` px from its left edge; resolves the menu's box. */
async function openTreeMenu(tree: ProjectTreePage, x: (rowWidth: number) => number): Promise<Box> {
  const row = tree.rootFolderRow()
  await expect(row).toBeVisible()
  const rowBox = await boxOf(row)
  await row.click({ button: 'right', position: { x: x(rowBox.width), y: rowBox.height / 2 } })
  const menu = tree.contextMenu()
  await expect(menu).toBeVisible({ timeout: WAIT_MS })
  // Placed (it is drawn at opacity 0 until then).
  await expect(menu).toHaveCSS('opacity', '1')
  return boxOf(menu)
}

async function closeMenu(window: Page, tree: ProjectTreePage): Promise<void> {
  await window.keyboard.press('Escape')
  await expect(tree.contextMenu()).toHaveCount(0, { timeout: WAIT_MS })
}

test.describe('a menu over a browser tab (#530 UAT 6)', () => {
  // The still-picture path (no menu layer – Windows, `ERFANA_MENU_LAYER=0`): a menu crossing the page shows the page's
  // still, and fails closed without one. Where the layer runs the same menu is drawn in the layer over the live page,
  // which `menu-layer.e2e.ts` covers ("a project-tree menu that crosses the page is drawn in the layer").
  test.use({ appEnv: { ERFANA_MENU_LAYER: '0' } })
  test('the project-tree menu leaves the page live; a menu crossing the page shows its still, never a blank area', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const tree = new ProjectTreePage(windowWithTestProject)
    const panel = await ui.openFromPage(browserServers.sites.static.url('/popups.html'))
    await loadPage(panel, browserServers.sites.static.url('/elements.html'))
    await panel.waitForAttached(true)
    const page = await boxOf(panel.placeholder)

    await recordDetaches(appWithTestProject)
    try {
      // The tree menu, opened near the row's left edge: it stays inside the tree.
      const treeMenu = await openTreeMenu(tree, () => 10)
      expect(overlaps(treeMenu, page), 'precondition: the tree menu misses the page area').toBe(false)
      // The guard decides on the published rect; the page must still be attached once the menu is settled.
      await expect(panel.placeholder).toBeVisible()
      await panel.waitForAttached(true)
      await expect(panel.root.getByTestId(BROWSER_TEST_IDS.STILL)).toHaveCount(0)
      await closeMenu(windowWithTestProject, tree)
      await panel.waitForAttached(true)
      expect(await detaches(appWithTestProject), 'the page view never left the window').toEqual([])

      // The same menu opened at the row's right edge reaches over the page area.
      const crossing = await openTreeMenu(tree, (width) => width - 4)
      expect(overlaps(crossing, page), 'precondition: this menu crosses the page area').toBe(true)
      await panel.waitForAttached(false)
      const still = panel.root.getByTestId(BROWSER_TEST_IDS.STILL)
      await expect(still).toBeVisible()
      const stillBox = await boxOf(still)
      expect(stillBox.width).toBeGreaterThan(0)
      expect(stillBox.height).toBeGreaterThan(0)
      await expect
        .poll(async () => (await detaches(appWithTestProject)).every((d) => d.stillShown !== null), { timeout: WAIT_MS })
        .toBe(true)
      const crossingDetaches = await detaches(appWithTestProject)
      expect(crossingDetaches.length).toBeGreaterThan(0)
      expect(crossingDetaches, 'every time the page left, its still was already in the page area').toEqual(
        crossingDetaches.map(() => ({ stillShown: true }))
      )

      await closeMenu(windowWithTestProject, tree)
      await panel.waitForAttached(true)
      await expect(still).toHaveCount(0, { timeout: WAIT_MS })
    } finally {
      await restoreDetaches(appWithTestProject)
    }
  })

  test('when the still picture cannot be taken, a menu crossing the page still hides it (fail-closed)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const tree = new ProjectTreePage(windowWithTestProject)
    const panel = await ui.openFromPage(browserServers.sites.static.url('/popups.html'))
    await loadPage(panel, browserServers.sites.static.url('/elements.html'))
    await panel.waitForAttached(true)
    const page = await boxOf(panel.placeholder)
    const { webContentsId } = await panel.hookTab()

    // Every capture of this page fails from now on.
    await appWithTestProject.evaluate(({ webContents }, id) => {
      const contents = webContents.fromId(id)
      if (contents === undefined) throw new Error(`no webContents ${id}`)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test-only override, removed below
      ;(contents as any).capturePage = () => Promise.reject(new Error('capture refused by the test'))
    }, webContentsId)
    try {
      const crossing = await openTreeMenu(tree, (width) => width - 4)
      expect(overlaps(crossing, page), 'precondition: this menu crosses the page area').toBe(true)
      await panel.waitForAttached(false)
      await expect(panel.root.getByTestId(BROWSER_TEST_IDS.STILL)).toHaveCount(0)
      await expect(tree.contextMenu()).toBeVisible()

      await closeMenu(windowWithTestProject, tree)
      await panel.waitForAttached(true)
    } finally {
      await appWithTestProject.evaluate(({ webContents }, id) => {
        const contents = webContents.fromId(id)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the override above
        if (contents !== undefined) delete (contents as any).capturePage
      }, webContentsId)
    }
  })
})
