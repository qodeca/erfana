// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick-and-send driver for one built-in browser tab (spec 025 commits 14–15).
 *
 * There is no pick UI before commit 19, so the driver calls what the renderer
 * will call – `window.api.browserTab.pickMode`, `closePick`,
 * `writeCapture`, `discardCaptureFiles`, `targetStatus` – and reads main
 * through the `pick` test hook (`src/main/testHooks/browserPickHook.ts`):
 * the highlight Erfana asked for (S-1), the pick state and the faults.
 * `browser-tab:pick` events are recorded in the app window.
 *
 * Pointer and keys go through main-side `sendInputEvent` (S-27).
 * Condition-based waits only.
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { expect } from '../fixtures/browserHarness'
import { browserHook, type BrowserPagePage } from './browser-page.page'
import type { BrowserTabPage } from './browser-tab.page'

export const PICK_WAIT_MS = 15_000
/** How long one aim at an element waits for its label before the box is read and the pointer moved again. */
const HOVER_SETTLE_MS = 2_000

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface HookHighlight {
  label: string
  box: Box | null
  sessionKey: string
  backendNodeId: number
  frameId: string
}

export interface PickSummaryRecord {
  name: string
  ancestors: string[]
  atTop: boolean
  atStart: boolean
  gone: boolean
}

export interface PickEventRecord {
  tabId: string
  kind: string
  label?: string | null
  note?: string
  on?: boolean
  captureId?: string
  summary?: PickSummaryRecord
  reason?: string
  frozen?: boolean
}

export interface HookPickState {
  active: boolean
  frozen: boolean
  /** The page answers no script: held for its selection (owner decision D9), or a freeze has started. */
  held: boolean
  capture: {
    id: string
    index: number
    firstIndex: number
    summary: PickSummaryRecord
    afterNavigation: 'reload' | 'elsewhere' | null
    written: string[]
    pickPoint: { x: number; y: number }
  } | null
}

export type WriteCaptureAnswer =
  | { paths: { context: string; screenshot: string; crop: string } }
  | { guard: { kind: string; process: string | null } }
  | { error: string }

interface Recorder {
  __pickEvents?: PickEventRecord[]
  api: {
    browserTab: {
      onPick(cb: (e: PickEventRecord) => void): () => void
      pickMode(tabId: string, on: boolean): Promise<{ ok: boolean }>
      closePick(request: { tabId: string; captureId: string; reason: string }): Promise<{ ok: boolean }>
      writeCapture(request: { tabId: string; captureId: string; terminalId: string }): Promise<WriteCaptureAnswer>
      discardCaptureFiles(tabId: string, captureId: string): Promise<{ ok: boolean }>
      targetStatus(terminalId: string): Promise<{ kind: string; process: string | null; fresh: boolean }>
    }
  }
}

/** Call `<hook>.<name>(...args)` on the main-process test hooks. */
export async function mainHook<T>(app: ElectronApplication, hook: string, name: string, ...args: unknown[]): Promise<T> {
  return (await app.evaluate(
    async (_electron, [hookName, fnName, fnArgs]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the hooks live on main's globalThis, untyped there
      const hooks = (globalThis as any).__erfanaTestHooks
      if (!hooks?.[hookName as string]) throw new Error('Test hooks are not installed (build with npm run build:e2e)')
      return hooks[hookName as string][fnName as string](...(fnArgs as unknown[]))
    },
    [hook, name, args] as const
  )) as T
}

/**
 * The window-space top (DIP) of the page view's outermost view in main – the clip Erfana always puts it in, whose
 * top is the page area's – and the host window's zoom factor; null while the page is not in a window (a hidden
 * editor tab). A `<webview>` page has no native view: there it is the clip main last placed the page in, which is
 * what main arms the click guard by.
 */
async function pageViewTop(app: ElectronApplication, tabId: string, webContentsId: number): Promise<{ top: number; zoom: number } | null> {
  return app.evaluate(async ({ BrowserWindow, webContents }, [id, tab]) => {
    if (webContents.fromId(id)?.getType() === 'webview') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the hooks live on main's globalThis, untyped there
      const { page, browser } = (globalThis as any).__erfanaTestHooks
      const placed = (await page.placement(tab)) as { clip: { y: number } } | null
      const windowId = ((await browser.tabs()) as Array<{ tabId: string; windowId: number }>).find((t) => t.tabId === tab)?.windowId
      const host = windowId === undefined ? null : BrowserWindow.fromId(windowId)
      return placed === null || host === null ? null : { top: placed.clip.y, zoom: host.webContents.getZoomFactor() }
    }
    type AnyView = { getBounds(): { y: number }; children?: AnyView[]; webContents?: { id: number } }
    const holds = (view: AnyView): boolean => view.webContents?.id === id || (view.children ?? []).some(holds)
    for (const win of BrowserWindow.getAllWindows()) {
      const outer = (win.contentView.children as unknown as AnyView[]).find(holds)
      if (outer !== undefined) return { top: outer.getBounds().y, zoom: win.webContents.getZoomFactor() }
    }
    return null
  }, [webContentsId, tabId] as const)
}

/** The browser tab whose page {@link settleSelectMode} waits for. */
export interface BrowserSettleTarget {
  readonly app: ElectronApplication
  readonly tabId: string
  readonly webContentsId: number
  /** The tab's violet label row (`BROWSER_TEST_IDS.SELECT_LABEL_ROW`). */
  readonly labelRow: Locator
  /** The tab's page area (`BROWSER_TEST_IDS.PAGE_PLACEHOLDER`). */
  readonly pageArea: Locator
}

/**
 * Wait until turning Select mode on (`on` true) or off has finished moving the page, then pass the click guard
 * that move armed.
 *
 * Main reports Select mode on or off before the renderer draws or removes the violet label's row above the page
 * (#530 slice 9, plan M5) – where the label is drawn over the page instead (slice 12), the row has no height and
 * nothing moves; otherwise the row moves the page view, and with the pointer over the page main arms the click
 * guard (025-FR-047) – a confirm inside it says "The page moved – click again" and opens nothing, a plain click
 * inside it is dropped. So: the row shows (or goes), main's page view sits at the page area's new top, then main's
 * test clock moves past the guard (as `PickFlow.passClickWindows` does). Condition-based; a page that is not in
 * the window has nothing to move.
 */
export async function settleSelectMode(tab: BrowserSettleTarget, on: boolean): Promise<void> {
  if (on) {
    // Over the page (#530 slice 12, D14 – macOS and Linux): the row stays only to fit the words, with no height and
    // hidden, and main draws the label in a child window, so nothing moves; the DOM row is the fallback elsewhere.
    await expect(tab.labelRow).toBeAttached({ timeout: PICK_WAIT_MS })
    if ((await tab.labelRow.getAttribute('data-over-page')) === null) await expect(tab.labelRow).toBeVisible({ timeout: PICK_WAIT_MS })
  } else await expect(tab.labelRow).toHaveCount(0, { timeout: PICK_WAIT_MS })
  await expect
    .poll(
      async () => {
        const [view, area] = await Promise.all([pageViewTop(tab.app, tab.tabId, tab.webContentsId), tab.pageArea.boundingBox()])
        return view === null || area === null || Math.abs(view.top - Math.round(area.y * view.zoom)) <= 1
      },
      { timeout: PICK_WAIT_MS, message: 'the page view sits at the top of the page area' }
    )
    .toBe(true)
  const routing = await mainHook<{ clickGuardUntil: number; ignoreClicksUntil: number }>(tab.app, 'browserInput', 'routingState', tab.tabId)
  const now = await mainHook<number>(tab.app, 'clock', 'now')
  const until = Math.max(routing.clickGuardUntil, routing.ignoreClicksUntil)
  if (until >= now) await mainHook(tab.app, 'clock', 'advance', until - now + 1)
}

async function installRecorder(appWindow: Page): Promise<void> {
  await appWindow.evaluate(() => {
    const w = window as unknown as Recorder
    if (w.__pickEvents) return
    const events: PickEventRecord[] = []
    w.__pickEvents = events
    // The still is large and not asserted here.
    w.api.browserTab.onPick((e) => events.push({ ...e, ...(e.kind === 'captured' ? { still: undefined } : {}) }))
  })
}

export function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function expectBoxNear(actual: Box | null, expected: Box, tolerance = 1): void {
  expect(actual).not.toBeNull()
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(actual![key] - expected[key]), `${key}: ${actual![key]} vs ${expected[key]}`).toBeLessThanOrEqual(tolerance)
  }
}

/** The pick driver for one tab: the bridge calls, the hook reads and the pointer. */
export class PickDriver {
  constructor(
    readonly app: ElectronApplication,
    readonly window: Page,
    readonly page: BrowserPagePage
  ) {}

  get tabId(): string {
    return this.page.tabId
  }

  mode(on: boolean): Promise<{ ok: boolean }> {
    return this.window.evaluate(([id, flag]) => (window as unknown as Recorder).api.browserTab.pickMode(id, flag), [this.tabId, on] as const)
  }

  /** Whether the preload bridge still offers a `refine` verb (it does not since #509, plan M25). */
  hasRefine(): Promise<boolean> {
    return this.window.evaluate(() => typeof (window as unknown as { api: { browserTab: Record<string, unknown> } }).api.browserTab.refine === 'function')
  }

  close(captureId: string, reason: string): Promise<{ ok: boolean }> {
    return this.window.evaluate(
      ([id, cid, r]) => (window as unknown as Recorder).api.browserTab.closePick({ tabId: id, captureId: cid, reason: r }),
      [this.tabId, captureId, reason] as const
    )
  }

  write(captureId: string, terminalId: string): Promise<WriteCaptureAnswer> {
    return this.window.evaluate(
      ([id, cid, tid]) => (window as unknown as Recorder).api.browserTab.writeCapture({ tabId: id, captureId: cid, terminalId: tid }),
      [this.tabId, captureId, terminalId] as const
    )
  }

  discard(captureId: string): Promise<{ ok: boolean }> {
    return this.window.evaluate(
      ([id, cid]) => (window as unknown as Recorder).api.browserTab.discardCaptureFiles(id, cid),
      [this.tabId, captureId] as const
    )
  }

  targetStatus(terminalId: string): Promise<{ kind: string; process: string | null; fresh: boolean }> {
    return this.window.evaluate((tid) => (window as unknown as Recorder).api.browserTab.targetStatus(tid), terminalId)
  }

  highlight(): Promise<HookHighlight | null> {
    return mainHook(this.app, 'pick', 'highlight', this.tabId)
  }

  state(): Promise<HookPickState> {
    return mainHook(this.app, 'pick', 'state', this.tabId)
  }

  hook<T>(name: string, ...args: unknown[]): Promise<T> {
    return mainHook(this.app, 'pick', name, ...args)
  }

  /** Record this window's pick events from now on (idempotent), for {@link events} and {@link waitForEvent}. */
  recordEvents(): Promise<void> {
    return installRecorder(this.window)
  }

  events(): Promise<PickEventRecord[]> {
    return this.window.evaluate((id) => ((window as unknown as Recorder).__pickEvents ?? []).filter((e) => e.tabId === id), this.tabId)
  }

  async waitForEvent(match: (e: PickEventRecord) => boolean, after = 0): Promise<PickEventRecord> {
    await expect.poll(async () => (await this.events()).slice(after).some(match), { timeout: PICK_WAIT_MS }).toBe(true)
    return (await this.events()).slice(after).find(match)!
  }

  /**
   * The CSS-px box of `selector` in the top document (or in the same-origin frame `frame`). On a page held for its
   * selection (owner decision D9) no script answers, so the top document's box is read from the protocol's DOM.
   */
  async rect(selector: string, frame?: string): Promise<Box> {
    if (frame === undefined && (await this.state()).held) {
      const box = await this.hook<Box | null>('elementBox', this.tabId, selector)
      expect(box, `${selector} has a box in the held page`).not.toBeNull()
      return box!
    }
    const doc = frame === undefined ? 'document' : `document.getElementById(${JSON.stringify(frame)}).contentDocument`
    return this.page.eval<Box>(
      `(() => { const r = ${doc}.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`
    )
  }

  async move(x: number, y: number): Promise<void> {
    await browserHook(this.app, 'move', this.tabId, x, y)
  }

  async key(keyCode: string, modifiers: string[] = []): Promise<void> {
    await browserHook(this.app, 'key', this.tabId, keyCode, modifiers)
  }

  /**
   * Open the Select menu for the outlined element from the keyboard: Return selects it (its "…" bubble shows, owner
   * decisions 2026-12-16), then Shift+F10 – the menu key – opens the menu for what is selected and takes the capture.
   * Main selects asynchronously and this driver has no view of the bubble, so Shift+F10 is pressed again until a
   * capture is reported: a press before the selection landed opens nothing, and one while a capture is being taken or
   * the menu is open is ignored, so a repeat never takes a second capture. (`BrowserPickUi.selectAndOpenByKey` waits
   * for the bubble instead.)
   */
  async confirmByKeys(select: () => Promise<void> = () => this.key('Return')): Promise<void> {
    const before = (await this.events()).length
    await select()
    await expect(async () => {
      if (!(await this.events()).slice(before).some((e) => e.kind === 'captured' || e.kind === 'captureFailed')) await this.key('F10', ['shift'])
      await expect.poll(async () => (await this.events()).slice(before).some((e) => e.kind === 'captured' || e.kind === 'captureFailed'), { timeout: 2_000 }).toBe(true)
    }).toPass({ timeout: PICK_WAIT_MS })
  }

  /** Hover the centre of `box` and wait until the highlight shows a label starting with `prefix`. */
  async hover(box: Box, prefix: string): Promise<HookHighlight> {
    await this.move(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
    return this.waitForLabel(prefix)
  }

  /**
   * Hover the centre of `selector` and wait until the highlight shows a label
   * starting with `prefix`. The box is read again and the pointer moved again
   * on every try: a layout shift between a read and the move (a late reflow,
   * a strip row) would otherwise leave the pointer on a neighbour – seen as
   * `div#:r1: 144 × 40` where `span#save-label` was meant. The label must
   * still match; only the aim is retried. An element of the top document that
   * is not wholly in view is scrolled into it first: a point outside the view
   * hits nothing, so the highlight would stay empty – seen when a strip row or
   * narrower panels left the element below the fold.
   */
  async hoverSelector(selector: string, prefix: string, frame?: string): Promise<HookHighlight> {
    const wanted = new RegExp(`^${escapeRe(prefix)}`)
    let shown: HookHighlight | null = null
    await expect(async () => {
      if (frame === undefined) await this.reveal(selector)
      const box = await this.rect(selector, frame)
      await this.move(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
      await expect.poll(async () => (shown = await this.highlight())?.label ?? '', { timeout: HOVER_SETTLE_MS }).toMatch(wanted)
    }, `the highlight on ${selector} reads ${prefix}`).toPass({ timeout: PICK_WAIT_MS })
    return shown!
  }

  /** Scroll the top document's `selector` into view when any of it lies outside the viewport; nothing otherwise. */
  async reveal(selector: string): Promise<void> {
    await this.page.eval(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); const r = el.getBoundingClientRect();
        const view = document.documentElement;
        if (r.top < 0 || r.left < 0 || r.bottom > view.clientHeight || r.right > view.clientWidth) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return 0 })()`
    )
  }

  async waitForLabel(prefix: string): Promise<HookHighlight> {
    await expect.poll(async () => (await this.highlight())?.label ?? '', { timeout: PICK_WAIT_MS }).toMatch(new RegExp(`^${escapeRe(prefix)}`))
    return (await this.highlight())!
  }
}

/** Open a tab on `url`, wait for it to load and record its pick events. */
export async function openPicker(browserTabs: BrowserTabPage, url: string): Promise<PickDriver> {
  const page = await browserTabs.open()
  await browserTabs.navigate(page.tabId, url)
  await page.waitForLoaded(url)
  await installRecorder(browserTabs.window)
  return new PickDriver(browserTabs.app, browserTabs.window, page)
}
