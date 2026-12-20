// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Built-in browser Select mode at device sizes (#509 "Device mode"; plan D12,
 * D27; ac-map 509-8): at Phone the page is drawn scaled inside the page area,
 * so every place Select mode draws must map through the view's real bounds.
 *
 * - A click at Phone selects (owner decisions 2026-12-16): the element's "…"
 *   bubble is drawn beside it at Phone scale, and a press on the bubble opens
 *   the Select menu just under it – the bubble's place in view DIP plus the
 *   page view's real origin (D12), never the unscaled CSS point.
 * - The menu's header names the element; Explain from it sends, Select mode
 *   stays on and the page runs again (D24).
 * - A keyboard confirm at Phone – Enter selects, Enter again opens – puts the
 *   menu under the same bubble, beside the element as drawn at Phone.
 *
 * Input is main-side `sendInputEvent` in view DIP; CSS px go through the fit
 * scale (`cssToDip`). Condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabPage } from './pages/browser-tab.page'
import { applyPreset } from './pages/browser-device.page'
import { AgentTerminal, contextFiles, PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { cssToDip, rectOf } from './pages/browser-device-input.page'
import { selectModeTab } from './pages/select-mode.page'
import type { BrowserPickUi } from './pages/browser-pick-ui.page'
import { ACTION_BUBBLE_GAP_PX, ACTION_BUBBLE_SIZE_PX } from '../src/shared/comments/overlayCore/actionBubble'

const IS_POSIX = process.platform !== 'win32'
/** How far the menu's corner may sit from its anchor (rounding of the fit scale). */
const ANCHOR_TOLERANCE_PX = 3

interface Point {
  x: number
  y: number
}

/**
 * The page view's origin in the window (DIP = the renderer's CSS px at zoom 100 %), found by its web contents id:
 * its bounds plus those of the page area parent it sits in (ADR 0011 decision 6). Read while the page is shown – under
 * the open Select menu the view is out of its window and the still image covers the page area (ADR 0011).
 */
async function pageViewOrigin(app: ElectronApplication, webContentsId: number): Promise<Point> {
  const origin = await app.evaluate(({ BrowserWindow }, id) => {
    type AnyView = { webContents?: { id: number }; children?: AnyView[]; getBounds(): { x: number; y: number } }
    const find = (views: AnyView[], at: { x: number; y: number }): { x: number; y: number } | null => {
      for (const view of views) {
        const bounds = view.getBounds()
        const here = { x: at.x + bounds.x, y: at.y + bounds.y }
        if (view.webContents?.id === id) return here
        const inner = find(view.children ?? [], here)
        if (inner !== null) return inner
      }
      return null
    }
    for (const window of BrowserWindow.getAllWindows()) {
      const found = find(window.contentView.children as unknown as AnyView[], { x: 0, y: 0 })
      if (found !== null) return found
    }
    return null
  }, webContentsId)
  if (origin === null) throw new Error('The page view is not in any window')
  return { x: origin.x, y: origin.y }
}

/** Whether one of the menu's corners sits on `anchor` (the menu opens at it, or flips to keep on screen). */
async function menuAt(pick: BrowserPickUi, anchor: Point): Promise<{ x: boolean; y: boolean }> {
  // In the window's CSS px on both paths: in the menu layer the layer view's place is added (#530 D14).
  const box = await pick.menuBoxInWindow()
  if (box === null) return { x: false, y: false }
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= ANCHOR_TOLERANCE_PX
  return { x: near(box.x, anchor.x) || near(box.x + box.width, anchor.x), y: near(box.y, anchor.y) || near(box.y + box.height, anchor.y) }
}

/**
 * Where the Select menu opens for a selected element (owner decisions 2026-12-16; `pickSelected.ts` `anchor`): at the
 * left edge of its "…" bubble, 2 px under it. `bubble` is the bubble's centre in the page view's DIP; `origin` the
 * page view's real origin in the window.
 */
function bubbleAnchor(origin: Point, bubble: Point): Point {
  const half = ACTION_BUBBLE_SIZE_PX / 2
  return { x: origin.x + bubble.x - half, y: origin.y + bubble.y + half + 2 }
}

/** Whether the bubble (centre `bubble`, view DIP) sits beside the element drawn from `topLeft` to `bottomRight` (view DIP): outside one of its corners, or kept inside the page next to it. */
function besideElement(bubble: Point, topLeft: Point, bottomRight: Point): boolean {
  const reach = ACTION_BUBBLE_SIZE_PX + ACTION_BUBBLE_GAP_PX + ANCHOR_TOLERANCE_PX
  return bubble.x >= topLeft.x - reach && bubble.x <= bottomRight.x + reach && bubble.y >= topLeft.y - reach && bubble.y <= bottomRight.y + reach
}

/** A browser tab on the static site's touch page, at Phone, with Select mode on. */
async function phoneSelect(app: ElectronApplication, window: Parameters<typeof PickFlow.open>[1], url: string) {
  const flow = await PickFlow.open(app, window)
  await flow.load(url)
  const page = await flow.panel.page()
  const tabs = new BrowserTabPage(app, window)
  await tabs.installRecorder()
  await applyPreset(tabs, page, 'phone')
  await selectModeTab.browser(flow).on()
  return { flow, page }
}

test.describe('#509 Select mode at device sizes', () => {
  test.use({ needsOsFocus: true })

  test('at Phone a click selects and its "…" bubble opens the Select menu under the bubble, mapped through the view\'s real bounds (D12)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const { flow, page } = await phoneSelect(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/device/touch-log.html'))
    const box = await rectOf(page, '#target')
    const at = await cssToDip(appWithTestProject, page, { x: box.x + 20, y: box.y + box.height / 2 })
    await expect
      .poll(async () => {
        await flow.move(at.x, at.y)
        return flow.highlightLabel()
      }, { timeout: PICK_WAIT_MS })
      .toMatch(/#target/)
    const origin = await pageViewOrigin(appWithTestProject, (await flow.panel.hookTab()).webContentsId)
    // The element as drawn at Phone (view DIP), read while the page runs: the select holds it (owner decision D9).
    const topLeft = await cssToDip(appWithTestProject, page, { x: box.x, y: box.y })
    const bottomRight = await cssToDip(appWithTestProject, page, { x: box.x + box.width, y: box.y + box.height })
    const selected = await flow.highlightBox()
    expect(selected, '#target is outlined').not.toBeNull()
    await flow.ui.pageView()
    await flow.passClickWindows()
    // Owner decisions 2026-12-16: the click only selects – the bubble shows and no menu opens.
    await flow.click(at.x, at.y)
    const bubble = await flow.ui.waitForBubble(selected!)
    await expect(flow.actions).toHaveCount(0)
    expect(besideElement(bubble, topLeft, bottomRight), 'the bubble is beside the element as drawn at Phone').toBe(true)

    // A press on the bubble opens the menu, just under the bubble.
    await flow.ui.openBubble(selected!)
    await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^div#target, /)
    await expect.poll(() => menuAt(flow.ui, bubbleAnchor(origin, bubble)), { timeout: PICK_WAIT_MS }).toEqual({ x: true, y: true })
  })

  test('at Phone a keyboard confirm opens the menu under the bubble of the outlined element, inside the drawn page', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const { flow, page } = await phoneSelect(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/device/touch-log.html'))
    const box = await rectOf(page, '#target')
    const centre = await cssToDip(appWithTestProject, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    await expect
      .poll(async () => {
        await flow.move(centre.x, centre.y)
        return flow.highlightLabel()
      }, { timeout: PICK_WAIT_MS })
      .toMatch(/#target/)
    const origin = await pageViewOrigin(appWithTestProject, (await flow.panel.hookTab()).webContentsId)
    // The element's box on the screen at Phone scale: the menu opens at its edge, not at the unscaled CSS box. Read
    // before the confirm: every confirm freezes the page (025-FR-028), and a page script on a paused page never settles.
    const topLeft = await cssToDip(appWithTestProject, page, { x: box.x, y: box.y })
    const bottomRight = await cssToDip(appWithTestProject, page, { x: box.x + box.width, y: box.y + box.height })
    // Owner decisions 2026-12-16: the key selects the outlined element – its bubble shows beside it as drawn at
    // Phone – and the key again on it opens the menu, just under the bubble.
    const selected = await flow.highlightBox()
    await flow.ui.selectByKey(selected, () => flow.key('Enter'))
    const bubble = await flow.ui.waitForBubble(selected!)
    await expect(flow.actions).toHaveCount(0)
    expect(besideElement(bubble, topLeft, bottomRight), 'the bubble is beside the element as drawn at Phone').toBe(true)
    await flow.key('Enter')
    await flow.ui.waitForMenu()
    await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect.poll(() => menuAt(flow.ui, bubbleAnchor(origin, bubble)), { timeout: PICK_WAIT_MS }).toEqual({ x: true, y: true })
  })

  test('at Phone Explain from the Select menu sends; Select mode stays on and the page runs again', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/device/touch-log.html'))
    const page = await flow.panel.page()
    const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
    await tabs.installRecorder()
    await applyPreset(tabs, page, 'phone')
    const tab = selectModeTab.browser(flow)
    await tab.on()
    const box = await rectOf(page, '#target')
    const at = await cssToDip(appWithTestProject, page, { x: box.x + 20, y: box.y + box.height / 2 })
    await expect
      .poll(async () => {
        await flow.move(at.x, at.y)
        return flow.highlightLabel()
      }, { timeout: PICK_WAIT_MS })
      .toMatch(/#target/)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Enter'))
    await expect(tab.menu()).toBeVisible({ timeout: PICK_WAIT_MS })
    const before = await contextFiles(testProject.path)
    await flow.chooseAction('Explain')
    await agent.waitForSend(testProject.path, before)
    await expect(tab.menu()).toHaveCount(0)
    await flow.waitForFrozen(false)
    await flow.waitForActive(true)
    await expect(tab.toggle()).toHaveAttribute('aria-pressed', 'true')
  })
})
