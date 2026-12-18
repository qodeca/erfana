// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Raw input and real-screen reads for the #499 device specs: main-side
 * `sendInputEvent` in view DIP (S-27), the page's CSS px mapped to view DIP
 * through the fit, the zoom and the pinch (the page's own `visualViewport`,
 * as `pick/pageGeometry.ts` maps them), and – macOS only – the window as the
 * screen shows it (`screencapture -l`), to find page pixels drawn outside the
 * panel. Condition-based waits only.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { expect, type ElectronApplication } from '@playwright/test'
import { testHook, type BrowserPagePage } from './browser-page.page'
import { deviceState } from './browser-device.page'
import { contextFiles, newCapture, PICK_WAIT_MS, type PickFlow } from './browser-pick-flow.page'
import { parseContextFile } from '../fixtures/browser/contextFile.parse'

const execFileAsync = promisify(execFile)

export interface Point {
  x: number
  y: number
}
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

type MouseKind = 'mouseDown' | 'mouseUp' | 'mouseMove'

/** One mouse event at view DIP `at` on tab `tabId`'s page. */
export async function sendMouse(app: ElectronApplication, tabId: string, type: MouseKind, at: Point, button: 'left' | 'right' = 'left'): Promise<void> {
  await app.evaluate(
    async ({ webContents }, [id, point, kind, which]) => {
      const hooks = (globalThis as unknown as { __erfanaTestHooks?: { browser?: { tabs(): Promise<Array<{ tabId: string; webContentsId: number }>> } } }).__erfanaTestHooks
      const entry = (await hooks?.browser?.tabs())?.find((t) => t.tabId === id)
      const contents = entry === undefined ? undefined : webContents.fromId(entry.webContentsId)
      if (contents === undefined) throw new Error(`No browser tab ${id}`)
      const base = { x: Math.round(point.x), y: Math.round(point.y) }
      if (kind === 'mouseMove') contents.sendInputEvent({ type: 'mouseMove', ...base })
      else contents.sendInputEvent({ type: kind as 'mouseDown', ...base, button: which as 'left', clickCount: 1 })
    },
    [tabId, at, type, button] as const
  )
}

/**
 * A drag with the left button held, view DIP `from` to `to` in `steps` moves: under touch emulation the
 * press, the held moves and the release become a touch drag. The main side spaces the moves one frame apart,
 * as a hand moves – the input sequence's own timing (the gesture detector needs it), not a wait for a condition.
 */
export async function dragDip(app: ElectronApplication, tabId: string, from: Point, to: Point, steps = 8): Promise<void> {
  await app.evaluate(
    async ({ webContents }, [id, a, b, n]) => {
      const hooks = (globalThis as unknown as { __erfanaTestHooks?: { browser?: { tabs(): Promise<Array<{ tabId: string; webContentsId: number }>> } } }).__erfanaTestHooks
      const entry = (await hooks?.browser?.tabs())?.find((t) => t.tabId === id)
      const contents = entry === undefined ? undefined : webContents.fromId(entry.webContentsId)
      if (contents === undefined) throw new Error(`No browser tab ${id}`)
      const at = (k: number): { x: number; y: number } => ({ x: Math.round(a.x + ((b.x - a.x) * k) / n), y: Math.round(a.y + ((b.y - a.y) * k) / n) })
      const frame = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 16))
      contents.sendInputEvent({ type: 'mouseDown', ...at(0), button: 'left', clickCount: 1 })
      for (let k = 1; k <= n; k++) {
        await frame()
        contents.sendInputEvent({ type: 'mouseMove', ...at(k), button: 'left', modifiers: ['leftbuttondown'] })
      }
      await frame()
      contents.sendInputEvent({ type: 'mouseUp', ...at(n), button: 'left', clickCount: 1 })
    },
    [tabId, from, to, steps] as const
  )
}

/** A tap at view DIP `at`: the press and the release as two sends, as a hand makes them. */
export async function tapDip(app: ElectronApplication, tabId: string, at: Point): Promise<void> {
  await sendMouse(app, tabId, 'mouseDown', at)
  await sendMouse(app, tabId, 'mouseUp', at)
}

/**
 * A double tap at view DIP `at` under touch emulation. The gesture detector takes two taps between its
 * minimum and maximum double-tap time only (probe P7: 80 ms apart zooms, back-to-back does not), so the main
 * side spaces the taps – the input sequence's own timing, not a wait for a condition.
 */
export async function doubleTapDip(app: ElectronApplication, tabId: string, at: Point): Promise<void> {
  await app.evaluate(
    async ({ webContents }, [id, point]) => {
      const hooks = (globalThis as unknown as { __erfanaTestHooks?: { browser?: { tabs(): Promise<Array<{ tabId: string; webContentsId: number }>> } } }).__erfanaTestHooks
      const entry = (await hooks?.browser?.tabs())?.find((t) => t.tabId === id)
      const contents = entry === undefined ? undefined : webContents.fromId(entry.webContentsId)
      if (contents === undefined) throw new Error(`No browser tab ${id}`)
      const base = { x: Math.round(point.x), y: Math.round(point.y), button: 'left' as const }
      const gap = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
      for (const clickCount of [1, 2]) {
        contents.sendInputEvent({ type: 'mouseDown', ...base, clickCount })
        await gap(30)
        contents.sendInputEvent({ type: 'mouseUp', ...base, clickCount })
        await gap(80)
      }
    },
    [tabId, at] as const
  )
}

/** View DIP per page CSS px before the pinch: the scale the page answered times the zoom. */
export async function drawnScale(app: ElectronApplication, tabId: string): Promise<number> {
  const state = await deviceState(app, tabId)
  return (state.answeredScale ?? 1) * (await testHook<number>(app, 'page', 'zoomFactor', tabId))
}

/** The page's pinch: its visual viewport's pan in the layout viewport and its scale. */
export function pinch(page: BrowserPagePage): Promise<{ x: number; y: number; scale: number }> {
  return page.eval('({ x: visualViewport.offsetLeft, y: visualViewport.offsetTop, scale: visualViewport.scale })')
}

/** Layout-viewport CSS px (what `getBoundingClientRect` gives) as view DIP, through the fit, the zoom and the pinch. */
export async function cssToDip(app: ElectronApplication, page: BrowserPagePage, p: Point): Promise<Point> {
  const [drawn, vv] = await Promise.all([drawnScale(app, page.tabId), pinch(page)])
  const k = drawn * vv.scale
  return { x: (p.x - vv.x) * k, y: (p.y - vv.y) * k }
}

/** `selector`'s border box in layout-viewport CSS px. */
export function rectOf(page: BrowserPagePage, selector: string): Promise<Rect> {
  return page.eval(
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`
  )
}

/** A whole window as the screen shows it, with the map from window content DIP to its pixels. macOS only. */
export interface WindowShot {
  readonly data: Buffer
  readonly width: number
  readonly height: number
  readonly channels: number
  /** Pixel of window content DIP `p`. */
  at(p: Point): { r: number; g: number; b: number } | null
}

/** `screencapture -l` of the window holding tab `tabId` – unlike `capturePage`, it includes the native page view. */
export async function windowShot(app: ElectronApplication, tabId: string): Promise<WindowShot> {
  const geometry = await app.evaluate(async ({ BrowserWindow }, id) => {
    const hooks = (globalThis as unknown as { __erfanaTestHooks?: { browser?: { tabs(): Promise<Array<{ tabId: string; windowId: number }>> } } }).__erfanaTestHooks
    const entry = (await hooks?.browser?.tabs())?.find((t) => t.tabId === id)
    const win = entry === undefined ? null : BrowserWindow.fromId(entry.windowId)
    if (win === null) throw new Error(`No window for browser tab ${id}`)
    return { source: win.getMediaSourceId(), frame: win.getBounds(), content: win.getContentBounds() }
  }, tabId)
  const file = path.join(os.tmpdir(), `erfana-e2e-shot-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`)
  try {
    await execFileAsync('screencapture', ['-x', '-o', '-l', geometry.source.split(':')[1]!, file])
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const k = info.width / geometry.frame.width
    return {
      data,
      width: info.width,
      height: info.height,
      channels: info.channels,
      at: (p) => {
        // The pixel that covers the point: half-DIP points sit inside one, never on its edge.
        const x = Math.floor((geometry.content.x - geometry.frame.x + p.x) * k)
        const y = Math.floor((geometry.content.y - geometry.frame.y + p.y) * k)
        if (x < 0 || y < 0 || x >= info.width || y >= info.height) return null
        const i = (y * info.width + x) * info.channels
        return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! }
      }
    }
  } finally {
    await fs.promises.rm(file, { force: true })
  }
}

/** `solid.html`'s magenta, give or take colour management. */
export function isMagenta(p: { r: number; g: number; b: number } | null): boolean {
  return p !== null && p.r > 200 && p.g < 80 && p.b > 200
}

/** Points (window content DIP) of a `band`-DIP-wide frame just outside each edge of `panel`, one per DIP. */
export function bandPoints(panel: Rect, band = 4): Point[] {
  const out: Point[] = []
  for (let d = 1; d <= band; d++) {
    for (let x = panel.x - band; x < panel.x + panel.width + band; x++) {
      out.push({ x: x + 0.5, y: panel.y - d + 0.5 }, { x: x + 0.5, y: panel.y + panel.height + d - 1 + 0.5 })
    }
    for (let y = panel.y; y < panel.y + panel.height; y++) {
      out.push({ x: panel.x - d + 0.5, y: y + 0.5 }, { x: panel.x + panel.width + d - 1 + 0.5, y: y + 0.5 })
    }
  }
  return out
}

/** How many page-coloured pixels a shot has in the 4 DIP band around `panel`. */
export function spill(shot: WindowShot, panel: Rect): number {
  return bandPoints(panel).filter((p) => isMagenta(shot.at(p))).length
}

/** Whether the process may read the screen: without Screen Recording permission screencapture makes no image. */
export async function canReadScreen(app: ElectronApplication, tabId: string): Promise<boolean> {
  return windowShot(app, tabId).then(
    () => true,
    (error: unknown) => !/could not create image/.test(String(error))
  )
}

/** A capture sent from the pick panel: the context file, its facts, and the screenshot's path. */
export interface SentCapture {
  readonly text: string
  readonly facts: Record<string, string>
  readonly screenshot: string
}

/**
 * In pick mode (turned on when it is off), move over `selector` – its CSS px mapped through the fit, the zoom
 * and the pinch – until the highlight label matches `label`, confirm with Enter and send Explain to the
 * app's terminal (an {@link AgentTerminal} must run there). Waits until pick mode ended.
 */
export async function pickAndExplain(flow: PickFlow, page: BrowserPagePage, projectRoot: string, selector: string, label: RegExp): Promise<SentCapture> {
  await confirmPick(flow, page, selector, label)
  return explainFromPanel(flow, projectRoot)
}

/** In pick mode (turned on when it is off), move over `selector` until the highlight label matches `label`, select it with Enter, open the Select menu with Enter again, and wait for the menu. */
export async function confirmPick(flow: PickFlow, page: BrowserPagePage, selector: string, label: RegExp): Promise<void> {
  if (!(await flow.state()).active) {
    await flow.pickKey()
    await flow.waitForActive(true)
  }
  await expect
    .poll(async () => {
      const box = await rectOf(page, selector)
      const at = await cssToDip(flow.app, page, { x: box.x + Math.min(box.width / 2, 20), y: box.y + Math.min(box.height / 2, 10) })
      await flow.move(at.x, at.y)
      return flow.highlightLabel()
    }, { timeout: PICK_WAIT_MS, message: `the highlight on ${selector}` })
    .toMatch(label)
  // Owner decisions 2026-12-16: Enter selects the outlined element (its "…" bubble shows), and Enter again on it opens the menu.
  await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
  await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
}

/** Send Explain from the open Select menu; the new context file once it is written and the menu has gone (Select mode stays on, plan D24). */
export async function explainFromPanel(flow: PickFlow, projectRoot: string): Promise<SentCapture> {
  const before = await contextFiles(projectRoot)
  await flow.chooseAction('Explain')
  await expect(flow.announcer).toHaveText('Sent Explain to Terminal.', { timeout: PICK_WAIT_MS })
  const capture = await newCapture(projectRoot, before)
  await expect(flow.actions).toHaveCount(0)
  await flow.waitForActive(true)
  return { text: capture.text, facts: parseContextFile(capture.text).facts, screenshot: capture.screenshot }
}
