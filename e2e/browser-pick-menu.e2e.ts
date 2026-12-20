// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Select menu and its dialogs end to end (spec 025; #509): 025-AC-027
 * (refinement by key before a confirm; with the menu open Up and Down move
 * between its items and never refine, plan D34), 025-AC-030 (the menu – the
 * shared context menu – its header, keys, fresh-key rule, Esc, Tab, the inert
 * pick key and where it opens, plan D12), 025-AC-031 (which actions open a
 * dialog, submit, cancel, one send per confirmation; nothing visible after a
 * send, plan D24) and 025-AC-073 (the menu and dialog stay out of the page's
 * document).
 *
 * Erfana's controls through its DOM (`PickFlow`); the page through main-side
 * `sendInputEvent` (S-27). Sends go to the app's terminal running `cat`, a
 * stub agent that echoes what it is sent (`AgentTerminal`); what was sent is
 * read from the capture files under `.erfana/browser/captures/`. Notes are
 * timed by the status recorder; the double-click window by main's test
 * clock. Condition-based waits only.
 */
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BROWSER_CHROMIUM_ARGS } from './fixtures/browser/serve'
import { AgentTerminal, IS_MAC, near, PickFlow, PICK_WAIT_MS as WAIT_MS, selectLabel } from './pages/browser-pick-flow.page'
import { escapeRe, type Box } from './pages/browser-pick.page'
import { browserSelectLabel } from '../src/shared/selectMode/selectModeCopy'
import { ACTION_BUBBLE_SIZE_PX } from '../src/shared/comments/overlayCore/actionBubble'
import { TEST_IDS } from '../src/renderer/src/constants/testids'

// The status bar's Select label in each place (#508, browserSelectLabel).
const MENU_BANNER = browserSelectLabel('menu')
const SEND_KEY = IS_MAC ? 'Meta+Enter' : 'Control+Enter'
const PICK_SHORTCUT = IS_MAC ? 'Meta+E' : 'Control+E'

function expectNoteDuration(actual: number, ms: number): void {
  expect(actual, `note duration ${actual} ms`).toBeGreaterThanOrEqual(ms - 50)
  expect(actual, `note duration ${actual} ms`).toBeLessThan(ms + 1500)
}

/** The context files written so far in the project. */
async function contextFiles(projectRoot: string): Promise<string[]> {
  const dir = path.join(projectRoot, '.erfana', 'browser', 'captures')
  return (await fs.readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.md')).sort()
}

/** `box` (page CSS px) in the window's CSS px: the page area's placeholder origin plus the box (zoom 100%, page not scaled). */
async function inWindow(flow: PickFlow, box: Box): Promise<Box> {
  const origin = (await flow.panel.placeholder.boundingBox())!
  return { x: origin.x + box.x, y: origin.y + box.y, width: box.width, height: box.height }
}

/**
 * Where the Select menu opens for a selected element (owner decisions 2026-12-16; `pickSelected.ts` `anchor`): just
 * below its "…" bubble, at the bubble's left edge, 2 px under it – in the window's CSS px. `bubble` is the bubble's
 * centre in the page view's DIP, which are the page's CSS px at zoom 100%.
 */
async function bubbleAnchor(flow: PickFlow, bubble: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const half = ACTION_BUBBLE_SIZE_PX / 2
  const at = await inWindow(flow, { x: bubble.x - half, y: bubble.y + half + 2, width: 0, height: 0 })
  return { x: at.x, y: at.y }
}

/** The open menu's box in the window's CSS px once it is placed – in the menu layer or the window's DOM alike. */
function placedMenu(flow: PickFlow): Promise<{ x: number; y: number; width: number; height: number }> {
  return flow.ui.placedMenuInWindow()
}

/** The element's box in the page, inside its open shadow root. */
async function shadowRect(flow: PickFlow, host: string, inner: string): Promise<Box> {
  return flow.eval<Box>(
    `(() => { const r = document.getElementById(${JSON.stringify(host)}).shadowRoot.getElementById(${JSON.stringify(inner)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`
  )
}

/**
 * Select the outlined element with an arrow when nothing is selected yet (owner decision 2026-12-17: the first arrow
 * selects and moves nothing), waiting for its "…" bubble; a selection already there is kept.
 */
async function selectOutlined(flow: PickFlow, key: 'Up' | 'Down' = 'Up'): Promise<void> {
  const box = await flow.highlightBox()
  expect(box, 'an element is outlined').not.toBeNull()
  if ((await flow.ui.readBubble(box!)) === null) await flow.ui.selectByKey(box, () => flow.key(key))
}

/** Select the outlined element, then press Up until the selection's label starts with `prefix` (at most `max` presses). */
async function upUntil(flow: PickFlow, prefix: string, max = 10): Promise<void> {
  await selectOutlined(flow)
  for (let i = 0; i < max && !((await flow.highlightLabel()) ?? '').startsWith(prefix); i++) {
    const before = (await flow.highlightLabel()) ?? ''
    await flow.key('Up')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).not.toBe(before)
  }
  await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(new RegExp(`^${prefix}`))
}

/** Open a browser tab with pick mode on over `url`. */
async function picking(app: Parameters<typeof PickFlow.open>[0], window: Page, url: string): Promise<PickFlow> {
  const flow = await PickFlow.open(app, window)
  await flow.load(url)
  await flow.pickButton.click()
  await flow.waitForActive(true)
  return flow
}

/** Start a page timer that logs the wall-clock time (`Date.now()`) every 50 ms in `window.__ticks`. */
async function startTicker(flow: PickFlow): Promise<void> {
  await flow.eval('(() => { window.__ticks = []; setInterval(() => window.__ticks.push(Date.now()), 50); return 0 })()')
}

/**
 * Once the page runs again: no tick of its timer fell in [`from`, `to`) – the page was frozen all that time – and it
 * ticks again after `to`. The page and the test share the machine's wall clock.
 */
async function expectTimerHeldThenResumed(flow: PickFlow, from: number, to: number): Promise<void> {
  const ticks = await flow.eval<number[]>('window.__ticks')
  expect(ticks.filter((t) => t >= from && t < to), 'no page timer ran while frozen').toEqual([])
  await expect
    .poll(async () => (await flow.eval<number[]>('window.__ticks')).filter((t) => t >= to).length, { timeout: WAIT_MS, message: 'the page timer runs again' })
    .toBeGreaterThan(0)
}

/** Under the open menu or dialog the frozen page has not asked: the strip is as it was and no request is held. */
async function expectFrozenAsks(flow: PickFlow, rows: Locator, before: number, request: { ran: () => boolean }): Promise<void> {
  expect((await flow.state()).frozen, 'the page stays frozen under the menu and the dialog').toBe(true)
  await expect(rows).toHaveCount(before)
  await expect(flow.panel.stripRow('permission')).toHaveCount(0)
  // Nothing held: the polite region does not say a request is waiting (#530 T10 – it says so only while one is held).
  await expect(flow.announcer).not.toContainText('site request waiting')
  expect(request.ran(), 'the frozen page has not run the request').toBe(false)
}

/** Once the menu or dialog closed: the page runs again, asks, and the request goes straight to the strip, not held. */
async function expectAskedAfterClose(flow: PickFlow, frozenFrom: number, closedAt: number): Promise<void> {
  await flow.waitForFrozen(false)
  await expect(flow.panel.stripRow('permission')).toBeVisible({ timeout: WAIT_MS })
  // The request is still waiting for the strip's answer: the page clicked only now.
  expect(await flow.eval<string>("document.getElementById('result-camera').textContent")).toBe('pending')
  await expect(flow.announcer).not.toContainText('site request waiting')
  await flow.expectNoStatusText('site request waiting')
  await expectTimerHeldThenResumed(flow, frozenFrom, closedAt)
}

// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('025-AC-027 Up and Down refinement', () => {
  test('before a confirm the first arrow selects; Up and Down then move the selection span › button › div › … › html, Down to the first child, the ends show their notes for 4 s, and one Enter opens the menu for the selection', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    await flow.recordLabel()
    await flow.hover('#save-label', 'span#save-label ')

    // Owner decision 2026-12-17: with nothing selected the first arrow selects the outlined element – its "…" bubble
    // shows – and moves nothing; no note says so, and no menu opens.
    let from = (await flow.labelLog()).length
    await flow.ui.selectByKey(await flow.highlightBox(), () => flow.key('Down'))
    expect(await flow.highlightLabel()).toMatch(/^span#save-label /)
    await expect(flow.actions).toHaveCount(0)
    expect((await flow.labelLog()).slice(from).filter((l) => l.text === selectLabel({ note: 'backAtStart' })), 'no way back to remember').toEqual([])

    // Each later arrow moves the selection; Down is always the first drawn child.
    const walk = async (moves: ReadonlyArray<readonly ['Up' | 'Down', string]>): Promise<void> => {
      for (const [key, prefix] of moves) {
        await flow.key(key)
        await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(new RegExp(`^${prefix}`))
      }
    }
    await walk([
      ['Up', 'button#save-button '],
      ['Up', 'div#outer '],
      ['Down', 'button#save-button '],
      ['Down', 'span#save-label ']
    ])
    // #530: every note shows for 4 s, in the violet label. The label has nothing inside to select.
    from = (await flow.labelLog()).length
    await flow.key('Down')
    expectNoteDuration(await flow.shownFor(selectLabel({ note: 'noChild' }), from), 4000)
    expect(await flow.highlightLabel()).toMatch(/^span#save-label /)

    await walk([
      ['Up', 'button#save-button '],
      ['Up', 'div#outer '],
      ['Up', 'body '],
      ['Up', 'html ']
    ])
    from = (await flow.labelLog()).length
    await flow.key('Up')
    expectNoteDuration(await flow.shownFor(selectLabel({ note: 'topOfPage' }), from), 4000)
    expect(await flow.highlightLabel()).toMatch(/^html /)

    // Down from html is its first drawn child, body; from body its first, the h1.
    await walk([
      ['Down', 'body '],
      ['Down', 'h1 ']
    ])
    // Enter after a move opens the menu for the selection with one press.
    await flow.key('Return')
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^h1, /)
  })

  test('Up crosses from a frame\'s root to its <iframe> and from an open shadow root to its host; hover never moves the selection, so the walk goes on from it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/frames.html'))
    const frame = await flow.rect('#same-origin')
    await flow.move(frame.x + 30, frame.y + 14)
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^(span|button#frame-button)/)
    await upUntil(flow, 'html ')
    // Up out of the frame selects the <iframe> that holds it.
    await flow.key('Up')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^iframe#same-origin /)
    await flow.ui.waitForBubble((await flow.highlightBox())!)

    await flow.load(browserServers.sites.static.url('/shadow.html'))
    await flow.pickButton.click()
    await flow.waitForActive(true)
    const label = await shadowRect(flow, 'open-host', 'open-label')
    await flow.move(label.x + label.width / 2, label.y + label.height / 2)
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^span#open-label /)
    await upUntil(flow, 'div#open-host ', 4)

    // Select the label and go Up to its button; a hover over another element moves the outline but not the selection,
    // so the next Up goes on from the button, to its div, and Down comes back to the button.
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.pickButton.click()
    await flow.waitForActive(true)
    // Read before the select: the page is frozen for its selection from then on (owner decision D9) and answers no script.
    const other = await flow.rect('[id=":r1:"]')
    await flow.hover('#save-label', 'span#save-label ')
    await selectOutlined(flow)
    await flow.key('Up')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^button#save-button /)
    await flow.hoverBox(other, 'div#:r1: ')
    await flow.key('Up')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^div#outer /)
    await flow.key('Down')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^button#save-button /)
  })

  test('plan D34: with the menu open Up, Down, Home, End and a letter move between its items – the capture is never refined', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    await flow.pickByClick('#save-label', 'span#save-label ')
    const captureId = await flow.captureId()
    await expect(flow.actions).toHaveAccessibleName(/^span#save-label, /)
    await expect(flow.action('Explain')).toBeFocused()
    for (const [key, item] of [
      ['ArrowDown', 'Ask'],
      ['End', 'Prompt'],
      ['Home', 'Explain'],
      ['ArrowUp', 'Prompt'],
      ['c', 'Change']
    ] as const) {
      await flow.pressInMenu(key)
      await expect(flow.action(item), key).toBeFocused()
    }
    await expect(flow.actions).toHaveAccessibleName(/^span#save-label, /)
    expect((await flow.state()).capture?.id).toBe(captureId)
    await expect(flow.dialog).toHaveCount(0)
  })

  test('a removal the page is sent under the open menu waits: the page is frozen, so the menu, its header and its capture stay and Up moves between items saying nothing is gone; once the menu closes the page runs again and the removal lands', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/changing.html'))
    await flow.recordLabel()
    await startTicker(flow)
    await flow.pickByClick('#changing', 'div#changing ')
    await expect(flow.actions).toHaveAccessibleName(/^div#changing, /)
    await flow.waitForFrozen(true)
    const frozenFrom = Date.now()
    const captureId = await flow.captureId()
    const removal = flow.sendWhileFrozen('window.__removedAt = Date.now(), window.__fixture.remove()')
    const from = (await flow.labelLog()).length
    await flow.pressInMenu('ArrowUp')
    await expect(flow.action('Prompt')).toBeFocused()
    await expect(flow.actions).toHaveAccessibleName(/^div#changing, /)
    await expect(flow.actions).toBeVisible()
    // The page area under the menu: the frozen page itself in the menu layer, its still picture without it.
    await flow.ui.expectPageAreaUnderMenu()
    const held = await flow.state()
    expect(held.capture?.id).toBe(captureId)
    expect(held.frozen, 'the page stays frozen under the menu').toBe(true)
    expect(removal.ran(), 'the frozen page has not run the removal').toBe(false)
    // The menu's label stays the one label: no "gone" note takes its place.
    expect((await flow.labelLog()).slice(from).map((c) => c.text)).toEqual([])
    await expect(flow.label).toHaveText(MENU_BANNER ?? '')

    const closedAt = Date.now()
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    // The page runs again: the removal it was sent lands only now, and its own timer, held all along, ticks again.
    await expect.poll(() => flow.eval<boolean>("document.getElementById('changing') === null"), { timeout: WAIT_MS }).toBe(true)
    expect(await flow.eval<number>('window.__removedAt')).toBeGreaterThanOrEqual(closedAt)
    await expectTimerHeldThenResumed(flow, frozenFrom, closedAt)
  })
})

test.describe('025-AC-030 the Select menu', () => {
  test('the menu is named by the element\'s tag and size, has no header, lists exactly the four actions with no "…", Explain has focus; Tab closes it without sending', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    const box = await flow.pickByClick('#save-label', 'span#save-label ')
    const label = `span#save-label, ${Math.round(box.width)} × ${Math.round(box.height)}`
    // The name says the size as speech does ("by", QG-8 UX-07). #530: the menu has no header – only its items show.
    await expect(flow.ui.menuNamed(label.replace(' × ', ' by '))).toBeVisible()
    await expect(flow.actions.locator('.context-menu-header')).toHaveCount(0)
    const items = await flow.actions.getByRole('menuitem').allTextContents()
    expect(items).toEqual(['Explain', 'Ask', 'Change', 'Prompt'])
    // #530 D8: no item asks for more with "…".
    expect(items.filter(item => item.endsWith('…'))).toEqual([])
    await expect(flow.action('Explain')).toBeFocused()
    // No warning in the menu: the pre-warning for a shell is the dialog's context box (#509, #530 slice 6).
    await expect(flow.actions).not.toContainText('not an agent')
    await flow.pressInMenu('Tab')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect((await flow.state()).active).toBe(true)
    expect(await contextFiles(testProject.path)).toEqual([])
  })

  test('the pre-warning shows in the Ask dialog\'s context box toward a shell, and not toward an agent', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.open()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.pickButton.click()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Ask')
    await expect(flow.dialogContext).toContainText('not an agent')
    await flow.dialogCancel.click()
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })

    await agent.start({ focus: false })
    await flow.passClickWindows()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    await expect(flow.dialogContext).toContainText(/Sends to Terminal · /)
    await expect(flow.dialogContext).not.toContainText('not an agent')
  })

  test('the Enter that opened the menu and its auto-repeat run nothing; a fresh Space or Enter runs the focused item', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    await flow.hover('#save-label', 'span#save-label ')
    // A first Enter selects the label (owner decisions 2026-12-16). Then Enter held down: the press opens the menu;
    // its auto-repeats reach the menu once it has focus – the menu layer's view where the menu is drawn there, else
    // Erfana's window.
    await flow.ui.selectByKey(await flow.highlightBox(), () => flow.key('Return'))
    await flow.passClickWindows()
    await flow.input([{ type: 'keyDown', keyCode: 'Return' }])
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.action('Explain')).toBeFocused()
    await flow.ui.menuInput([
      ...Array.from({ length: 5 }, () => ({ type: 'keyDown', keyCode: 'Return', modifiers: ['isautorepeat'] })),
      { type: 'keyUp', keyCode: 'Return' }
    ])
    await flow.input([{ type: 'keyUp', keyCode: 'Return' }])
    // Sentinel: Down is handled by the same menu after the repeats; nothing ran before it.
    await flow.pressInMenu('ArrowDown')
    await expect(flow.action('Ask')).toBeFocused()
    await expect(flow.action('Explain')).not.toHaveAttribute('aria-disabled', 'true')
    await expect(flow.dialog).toHaveCount(0)

    // A fresh Space runs Ask; Cancel; a fresh Enter on Explain (no agent: the "Prompt not sent" toast answers and no
    // dialog opens – #530 slices 4 and 6, T1 a bare shell, T2 no terminal).
    await flow.pressInMenu('Space')
    await expect(flow.dialog).toBeVisible()
    await flow.dialogCancel.click()
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    await flow.passClickWindows()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await expect(flow.action('Explain')).toBeFocused()
    await flow.pressInMenu('Enter')
    await expect(windowWithTestProject.getByTestId(`${TEST_IDS.TOAST}-error`).filter({ hasText: 'Prompt not sent' })).toContainText(
      /Terminal shows a shell with nothing running|No terminal is open/,
      { timeout: WAIT_MS }
    )
    await expect(flow.dialog).toHaveCount(0)
  })
  test('Esc closes the menu with pick mode still on; after a second-Ctrl/Cmd+E pick it also unfreezes the page', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    expect((await flow.state()).active).toBe(true)
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'true')

    await flow.waitForPageFocus()
    await flow.pickByShortcut('#save-label', 'span#save-label ')
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect((await flow.state()).active).toBe(true)
  })

  test('while the menu or a dialog is open Ctrl/Cmd+E does nothing', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    await flow.pickByClick('#save-label', 'span#save-label ')
    const captureId = await flow.captureId()
    const pressPick = async (open: 'menu' | 'dialog'): Promise<void> => {
      // On the page's input path and where focus is: the menu (in the menu layer where it is drawn there) or
      // the dialog in Erfana's window.
      await flow.pickKey()
      if (open === 'menu') await flow.pressInMenu(PICK_SHORTCUT)
      else await windowWithTestProject.keyboard.press(PICK_SHORTCUT)
    }
    // Every confirm freezes the page while the menu or dialog is open (ADR 0008, amended 2026-12-13).
    await flow.waitForFrozen(true)
    await pressPick('menu')
    // Sentinel: a key the menu handles, sent after; the menu got it and nothing else changed.
    await flow.pressInMenu('ArrowDown')
    await expect(flow.action('Ask')).toBeFocused()
    expect(await flow.state()).toMatchObject({ active: true, frozen: true, capture: { id: captureId } })
    await expect(flow.actions).toBeVisible()

    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    await pressPick('dialog')
    await flow.dialogField.fill('sentinel')
    await expect(flow.dialogField).toHaveValue('sentinel')
    expect(await flow.state()).toMatchObject({ active: true, frozen: true, capture: { id: captureId } })
    await expect(flow.dialog).toBeVisible()
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'true')
  })

  test('plan D12: the bubble a click shows opens the menu just below it, kept inside the window, also for an element touching the tab\'s right and bottom edges', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/elements.html'))
    // A test-owned element pinned to the bottom-right corner of the viewport.
    await flow.eval(
      `(() => { const d = document.createElement('div'); d.id = 'corner'; d.textContent = 'corner'; d.style.cssText = 'position:fixed;right:0;bottom:0;width:140px;height:48px;background:#ffcc80'; document.body.appendChild(d); return 0 })()`
    )
    await flow.pickButton.click()
    // Erfana's window: an Electron window has no Playwright viewport size.
    const viewport = await windowWithTestProject.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    for (const [selector, prefix] of [
      ['#corner', 'div#corner '],
      ['#save-label', 'span#save-label ']
    ] as const) {
      const { selected, bubble } = await flow.selectByClick(selector, prefix)
      const point = await bubbleAnchor(flow, bubble!)
      const menu = await placedMenu(flow)
      expect(menu.x + menu.width).toBeLessThanOrEqual(viewport.width + 0.5)
      expect(menu.y + menu.height).toBeLessThanOrEqual(viewport.height + 0.5)
      // Under the bubble, unless the window's edge pushed it back.
      const room = { x: viewport.width - point.x >= menu.width, y: viewport.height - point.y >= menu.height }
      if (room.x) expect(Math.abs(menu.x - point.x), `${selector}: x under the bubble`).toBeLessThanOrEqual(2)
      if (room.y) expect(Math.abs(menu.y - point.y), `${selector}: y under the bubble`).toBeLessThanOrEqual(2)
      await flow.pressInMenu('Escape')
      await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
      // Esc again clears the selection: the next element's bubble is then the only one on the band, never this one's.
      await flow.waitForPageFocus()
      await flow.waitForFrozen(false)
      await flow.key('Escape')
      await flow.ui.waitForNoBubble(selected)
      await flow.passClickWindows()
    }
  })

  test('plan D12: a key confirm opens the menu under the selected element\'s bubble, as a click on the bubble does', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    // The label fills the button's middle, so the pointer outlines the label and Up the button (its parent).
    await flow.hover('#save-label', 'span#save-label ')
    await upUntil(flow, 'button#save-button ')
    // The arrow walk selected the button – its bubble shows (owner decision 2026-12-17) – so one Return opens the
    // menu, anchored to the bubble (`pickSelected.ts` `anchor`).
    const bubble = await flow.ui.waitForBubble((await flow.highlightBox())!)
    await flow.passClickWindows()
    await flow.key('Return')
    await flow.ui.waitForMenu()
    const point = await bubbleAnchor(flow, bubble)
    const menu = await placedMenu(flow)
    expect(Math.abs(menu.x - point.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(menu.y - point.y)).toBeLessThanOrEqual(2)
  })
})
test.describe('025-AC-031 dialog rules per action', () => {
  test('Explain opens no dialog and sends at once; a double Explain sends once', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/elements.html'))

    // Select mode stays on after a send (plan D24): turned on once.

    await flow.pickButton.click()

    for (const press of ['pointer', 'keys'] as const) {
      const before = await contextFiles(testProject.path)
      await flow.pickByClick('#save-label', 'span#save-label ')
      if (press === 'pointer') await flow.ui.doubleChooseAction('Explain')
      else {
        await expect(flow.action('Explain')).toBeFocused()
        // The second Enter goes where the keys are by then: still the menu, or the window it handed them back to.
        await flow.pressInMenu('Enter')
        await flow.ui.pressWhereKeysAre('Enter')
      }
      await expect(flow.dialog).toHaveCount(0)
      await expect(flow.announcer).toHaveText('Sent Explain to Terminal.', { timeout: WAIT_MS })
      await expect.poll(async () => (await contextFiles(testProject.path)).length, { timeout: WAIT_MS }).toBe(before.length + 1)
      // Nothing visible after a send, and Select mode stays on (plan D24).
      await flow.expectNoStatusText('Sent')
      await expect(flow.actions).toHaveCount(0)
      await flow.waitForActive(true)
      await flow.passClickWindows()
      // The one prompt reached the agent.
      const written = (await contextFiles(testProject.path)).filter((f) => !before.includes(f))
      await expect.poll(() => agent.count(written[0]), { timeout: WAIT_MS }).toBeGreaterThan(0)
      expect((await contextFiles(testProject.path)).length, `${press}: one send`).toBe(before.length + 1)
    }
  })

  for (const [action, label] of [
    ['Ask', 'Your question'],
    ['Change', 'What should change'],
    ['Prompt', 'Your prompt']
  ] as const) {
    test(`${action} opens a dialog; empty or blank shows an inline error; Ctrl/Cmd+Enter with text sends, and separately Send does`, async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
      await new AgentTerminal(windowWithTestProject, flow).start()
      await flow.load(browserServers.sites.static.url('/elements.html'))
      // Select mode stays on after a send (plan D24): turned on once.
      await flow.pickButton.click()
      for (const submit of ['keys', 'Send'] as const) {
        const before = (await contextFiles(testProject.path)).length
        await flow.pickByClick('#save-label', 'span#save-label ')
        await flow.chooseAction(action)
        await expect(flow.dialog).toBeVisible()
        const field = flow.dialog.getByRole('textbox', { name: label })
        await expect(field).toBeFocused()
        // A blank submit's error sits under the field and is its description, not an alert (#530 slice 6, #dialog-error).
        await flow.dialogSend.click()
        await expect(flow.ui.dialogFieldError).toBeVisible()
        await expect(field).toHaveAccessibleDescription(new RegExp(`^${escapeRe((await flow.ui.dialogFieldError.textContent()) ?? '')}`))
        await field.fill('   ')
        await windowWithTestProject.keyboard.press(SEND_KEY)
        await expect(flow.ui.dialogFieldError).toBeVisible()
        await expect(field).toHaveAttribute('aria-invalid', 'true')
        expect((await contextFiles(testProject.path)).length).toBe(before)

        const text = `${action} via ${submit} ${Date.now()}`
        await field.fill(text)
        if (submit === 'keys') await windowWithTestProject.keyboard.press(SEND_KEY)
        else await flow.dialogSend.click()
        await expect(flow.announcer).toHaveText(`Sent ${action} to Terminal.`, { timeout: WAIT_MS })
        await expect(flow.dialog).toHaveCount(0)
        await expect.poll(async () => (await contextFiles(testProject.path)).length, { timeout: WAIT_MS }).toBe(before + 1)
        await flow.expectNoStatusText('Sent')
        await flow.waitForActive(true)
        await flow.passClickWindows()
      }
    })
  }

  test('Esc and, separately, Cancel close each dialog with nothing sent, the page unfrozen after a Ctrl/Cmd+E pick, and pick mode on', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    for (const action of ['Ask', 'Change', 'Prompt'] as const) {
      for (const close of ['Escape', 'Cancel'] as const) {
        await flow.waitForPageFocus()
        await flow.pickByShortcut('#save-label', 'span#save-label ')
        await flow.chooseAction(action)
        await expect(flow.dialog).toBeVisible()
        await flow.dialogField.fill(`not sent ${action}`)
        if (close === 'Escape') await windowWithTestProject.keyboard.press('Escape')
        else await flow.dialogCancel.click()
        await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
        await flow.waitForFrozen(false)
        expect((await flow.state()).active, `${action} ${close}`).toBe(true)
        await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'true')
      }
    }
    expect(await contextFiles(testProject.path)).toEqual([])
  })

  test('a double Ctrl/Cmd+Enter and, separately, a double click on Send each send once', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    // Select mode stays on after a send (plan D24): turned on once.
    await flow.pickButton.click()
    for (const submit of ['keys', 'pointer'] as const) {
      const before = (await contextFiles(testProject.path)).length
      await flow.pickByClick('#save-label', 'span#save-label ')
      await flow.chooseAction('Change')
      await flow.dialogField.fill(`twice by ${submit}`)
      if (submit === 'keys') {
        await windowWithTestProject.keyboard.down(IS_MAC ? 'Meta' : 'Control')
        await windowWithTestProject.keyboard.press('Enter')
        await windowWithTestProject.keyboard.press('Enter')
        await windowWithTestProject.keyboard.up(IS_MAC ? 'Meta' : 'Control')
      } else await flow.dialogSend.dblclick()
      await expect(flow.announcer).toHaveText('Sent Change to Terminal.', { timeout: WAIT_MS })
      await flow.waitForActive(true)
      await flow.passClickWindows()
      await expect.poll(async () => (await contextFiles(testProject.path)).length, { timeout: WAIT_MS }).toBe(before + 1)
      expect((await contextFiles(testProject.path)).length, `${submit}: one send`).toBe(before + 1)
    }
  })
})

test.describe('025-AC-073 menu and dialog stay out of the page\'s document', () => {
  // The camera request below needs a camera: a fake one, so a host without one (the Linux container) still asks.
  test.use({ extraLaunchArgs: [...BROWSER_CHROMIUM_ARGS, '--use-fake-device-for-media-stream'] })
  test('with the menu and then the Change dialog open the page finds no Erfana element, records no mutation and gets none of the typed keys', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    // Expected to fail until the browser tab moves to Surface Embed with the Chromium outline patch: the owner keeps
    // the in-page selection mark (U19) in the native-view engine until then (#530 D5 interim, 2026-12-17). Playwright
    // reports this test if it starts to pass, so the mark's removal cannot go unnoticed.
    test.fail(true, '#530 D5 interim: the in-page selection mark (U19) mutates the page until the Surface Embed outline patch ships')
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/elements.html'))
    await flow.eval(`window.__keys = []; document.addEventListener('keydown', (e) => window.__keys.push(e.key), true); window.__fixture.resetCounters(); 0`)
    const erfanaInPage = `[...document.body.querySelectorAll('*')].filter((el) => /erf-|browser-/.test(el.className + ' ' + (el.getAttribute('data-testid') || ''))).length`
    await flow.pickByClick('#save-label', 'span#save-label ')
    // The page is frozen under the menu and the dialog (ADR 0008, amended 2026-12-13): it runs no script until
    // both close, so what it found, recorded and received is read after Cancel. Mutations and keys sent to it
    // meanwhile are queued, not lost, so they still show then.
    await flow.waitForFrozen(true)
    await flow.chooseAction('Change')
    await expect(flow.dialog).toBeVisible()
    await flow.ui.waitForKeysInWindow()
    await flow.dialogField.pressSequentially('make it bigger')
    await expect(flow.dialogField).toHaveValue('make it bigger')
    expect((await flow.state()).frozen).toBe(true)
    await flow.dialogCancel.click()
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.eval<number>(erfanaInPage)).toBe(0)
    expect(await flow.eval<number>('window.__fixture.mutations()')).toBe(0)
    expect(await flow.eval<string[]>('window.__keys')).toEqual([])
  })

  test('over a running CSS animation the open menu leaves the page frozen: without the menu layer the still image shows and nothing on screen moves; in the layer the real page shows and its CSS animation runs on', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const MOVER_RED: [number, number, number] = [198, 40, 40] // #c62828, the fixture's moving square
    const TRAVEL_PX = 400 // the fixture's translateX range
    const flow = await picking(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/animation.html'))
    const mover = await flow.rect('#mover')
    // Read while the page runs: the frozen page answers no script.
    const pageWidth = await flow.eval<number>('innerWidth')
    // The animation runs before the pick (the positive control for what is checked under the menu).
    const runs = async (): Promise<void> => {
      const t0 = await flow.eval<number>('document.getAnimations()[0].currentTime')
      await (await flow.panel.page()).waitFor(`document.getAnimations()[0].currentTime > ${t0} + 500`, 'the animation moved on')
    }
    await runs()
    // The button's label, under the square, confirmed by key: the menu opens at the outline's lower-left corner
    // (plan D12), below the button, so the square's band stays in view beside it.
    await flow.hover('#target-button span', 'span ')
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await flow.ui.expectPageAreaUnderMenu()
    const area = (await flow.panel.placeholder.boundingBox())!
    const band = { x: area.x, y: area.y + mover.y, width: Math.min(area.width, mover.x + mover.width + TRAVEL_PX), height: mover.height }
    const panel = await placedMenu(flow)
    // The menu's shadow may reach into the band: it is drawn over the page and does not move.
    const apart = panel.y >= band.y + band.height || panel.y + panel.height <= band.y
    expect(apart, 'the menu leaves the moving square\'s band in view').toBe(true)
    // The page is frozen under the menu on both paths (ADR 0008, amended 2026-12-13): it runs no script, so its
    // animation clock cannot be read now.
    expect((await flow.state()).frozen, 'the page is frozen under the menu').toBe(true)
    if (flow.ui.menuInLayer) {
      // The menu layer (#530 D14, ADR 0011 amended 2026-12-14): the page is not swapped for a picture, and a
      // frozen page's CSS animations keep running (ADR 0008 consequences) – the square is on the live page and moves.
      const row = mover.y + mover.height / 2
      const squareAt = async (): Promise<number | null> => {
        const paint = await flow.livePaint(pageWidth)
        const xs = Array.from({ length: Math.floor(band.width / 4) }, (_, i) => i * 4)
        return xs.find((x) => near(paint(x, row), MOVER_RED, 16)) ?? null
      }
      const first = await squareAt()
      expect(first, 'the square is on the live page').not.toBeNull()
      await expect
        .poll(squareAt, { timeout: WAIT_MS, message: 'the square moves on the live page under the menu' })
        .not.toBe(first)
    } else {
      // The still shows the square somewhere along its band.
      const paint = await flow.windowPaint()
      const row = band.y + band.height / 2
      const xs = Array.from({ length: Math.floor(band.width / 4) }, (_, i) => band.x + i * 4)
      expect(xs.some((x) => near(paint(x, row), MOVER_RED, 16)), 'the square is on the still').toBe(true)
      // The band is sampled again and again, for as long as the square takes to cross 200 px (500 ms of its 2 s,
      // 400 px slide): every sample is the first one.
      const first = await windowWithTestProject.screenshot({ clip: band })
      const started = Date.now()
      let samples = 0
      while (Date.now() - started < 500 || samples < 3) {
        const again = await windowWithTestProject.screenshot({ clip: band })
        expect(again.equals(first), 'the tab shows the same still image where the square moves').toBe(true)
        samples++
      }
    }
    // The positive control again: the menu closed, the page runs and its animation moves on.
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    await runs()
  })

  test('control: with no menu open the same camera request enters the strip', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.trustTestCa(browserServers.tls.caPem)
    await flow.load(browserServers.sites.static.url('/permissions.html', { host: 'geo.test', secure: true }))
    await flow.eval(`document.getElementById('request-camera').click(); 0`)
    await expect(flow.panel.stripRow('permission')).toBeVisible({ timeout: WAIT_MS })
  })

  test('a permission request the page is sent while the menu is open waits: the page is frozen and cannot ask, so the strip does not change and nothing is held; once the menu closes the page asks and the request enters the strip', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const url = browserServers.sites.static.url('/permissions.html', { host: 'geo.test', secure: true })
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.trustTestCa(browserServers.tls.caPem)
    await flow.load(url)
    await flow.pickButton.click()
    const rows = flow.panel.root.locator('[data-strip-kind]')
    // The strip's rows before the request: none, or a host's own (Linux without a keyring shows "No keyring").
    await expect(flow.panel.stripRow('permission')).toHaveCount(0)
    const before = await rows.count()
    await startTicker(flow)
    await flow.pickByClick('h1', 'h1 ')
    await flow.waitForFrozen(true)
    const frozenFrom = Date.now()
    const request = flow.sendWhileFrozen(`document.getElementById('request-camera').click(); 0`)
    await expectFrozenAsks(flow, rows, before, request)

    const closedAt = Date.now()
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await expectAskedAfterClose(flow, frozenFrom, closedAt)
  })

  test('a permission request the page is sent while the Change dialog is open waits the same way and enters the strip after Cancel', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const url = browserServers.sites.static.url('/permissions.html', { host: 'geo.test', secure: true })
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.trustTestCa(browserServers.tls.caPem)
    await flow.load(url)
    await flow.pickButton.click()
    const rows = flow.panel.root.locator('[data-strip-kind]')
    // The strip's rows before the request: none, or a host's own (Linux without a keyring shows "No keyring").
    await expect(flow.panel.stripRow('permission')).toHaveCount(0)
    const before = await rows.count()
    await startTicker(flow)
    await flow.pickByClick('h1', 'h1 ')
    await flow.waitForFrozen(true)
    const frozenFrom = Date.now()
    await flow.chooseAction('Change')
    await expect(flow.dialog).toBeVisible()
    const request = flow.sendWhileFrozen(`document.getElementById('request-camera').click(); 0`)
    await expectFrozenAsks(flow, rows, before, request)
    await expect(flow.dialog).toBeVisible()

    const closedAt = Date.now()
    await flow.dialogCancel.click()
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    await expectAskedAfterClose(flow, frozenFrom, closedAt)
  })
})
