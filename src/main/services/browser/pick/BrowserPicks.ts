// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick and send for every browser tab of this process, main side (spec 025,
 * 025-FR-025 to 025-FR-039, 025-FR-046, 025-FR-053, 025-FR-061; solution
 * design § 6.2, § 9.4, § 13 commits 14–15).
 *
 * - {@link BrowserPicks.attachTab} gives a tab its pick controller
 *   (`BrowserTabPick.ts`) before its first page loads.
 * - {@link BrowserPicks.writeCapture} (`browser-tab:writeCapture`): the shell
 *   guard runs first, before any file is written, and refuses without a
 *   toast (025-FR-061); then the facts and hints are awaited, the files
 *   rendered (`capture/captureRender.ts`) and written all-or-nothing
 *   (`capture/CaptureStore.ts`). A failed write leaves no file and keeps the
 *   capture held for a retry (025-FR-046). A tab that lost its capture while
 *   the write ran (closed, navigated and closed) gets its files deleted.
 * - {@link BrowserPicks.discardCaptureFiles}: the terminal write failed after
 *   the files were written – they go, the capture stays.
 * - {@link BrowserPicks.targetStatus}: the toolbar's target status.
 * - Capture expiry follows the open project (`CaptureExpiry`).
 * - Teardown (ADR 0009 decision 14): {@link BrowserPicks.endPicks} and
 *   {@link BrowserPicks.abortCaptureWrites} are the `endPick` and
 *   `abortCaptureWrites` stages, registered by `pickAppSetup.ts`.
 */
import { randomBytes } from 'node:crypto'
import type { Clock } from '../../../../shared/clock'
import { fenceToken } from '../../../../shared/browser/captureFiles'
import { PAGE_CHANGED_NOTICE } from '../../../../shared/browser/routingState'
import { widthPreset as presetOf } from '../../../../shared/browser/widthPresets'
import type { PickEvent, TargetStatusResponse, WriteCaptureResponse } from '../../../../shared/ipc/browser-tab-schema'
import { logger } from '../../LoggingService'
import type { BrowserTab, TabHost } from '../BrowserTab'
import { tabInScope, type BrowserProjectTeardown } from '../browserProjectTeardown'
import { outlineColour } from '../capture/accentColour'
import { targetStatus, targetStatusAtSend, targetStatusResponse, type TargetTerminals } from '../capture/BrowserTargetStatus'
import { guardOf } from '../../terminal/promptGuard'
import type { Bitmap } from '../capture/captureImage'
import { captureWhere, renderCapture } from '../capture/captureRender'
import { tabSessionFetch } from '../capture/pageResourceFetch'
import { CaptureStore, CaptureWriteError } from '../capture/CaptureStore'
import { createGitignoreEvaluator } from '../../preview/GitignoreEvaluator'
import type { TabInputPick } from '../input/BrowserTabInput'
import { BrowserTabPick, type PickRouting } from './BrowserTabPick'
import type { BrowserComments } from '../comments/BrowserComments'
import { OutlineBand, type BandHostEvents, type BandPlacement, type BandState, type BandSurface } from './pickBand'
import type { PickCdp } from './pickCdp'
import { UNPINCHED, viewPerCss, type PageViewport } from './pageGeometry'
import type { Box } from './pickGeometry'
import { PickBench, PickFaults } from './pickSupport'

/** Longest a send waits for the facts and hints before writing what it has. */
export const SEND_READ_TIMEOUT_MS = 10_000

/**
 * Longest a teardown waits for a capture write before closing the views. A
 * write still running after it deletes its own files when it ends, as its
 * capture is gone; the wait only keeps a stuck disk from holding the teardown.
 */
export const TEARDOWN_WRITE_WAIT_MS = 2_000

export interface BrowserPicksDeps {
  readonly clock: Clock
  /** PNG encoding of a BGRA bitmap (Electron's `nativeImage` in the app). */
  readonly encodePng: (bitmap: Bitmap) => Uint8Array
  /** PNG decoding to a BGRA bitmap, for the device-size screenshot (#499); without it the view-size image is kept. */
  readonly decodePng?: (png: Uint8Array) => Bitmap | null
  /** The terminal service's guard surface; without it every target reads as no terminal. */
  readonly terminals?: () => TargetTerminals | null
  readonly store?: CaptureStore
  /** The tab-kind CDP session of a page `webContents` (`pickAppSetup.registerPickSession`). */
  readonly sessionOf?: (contents: object) => PickCdp | null
  /**
   * Opens the live outline's surface over window `hostId` (`pickBandWindow.ts`);
   * absent, or answering null, where one cannot be placed – the engine then
   * draws the outline.
   */
  readonly openBand?: ((hostId: number, events: BandHostEvents) => BandSurface | null) | null
  /**
   * The layer surfaces over window `hostId` (its content area, DIP) – the open menu (UAT U12), the find bar
   * (UAT U15) – which the band keeps off because its child window floats above the layers; absent: none.
   */
  readonly covers?: {
    readonly bounds: (hostId: number) => readonly Box[]
    readonly watch: (hostId: number, listener: () => void) => () => void
  }
  /** Whether window `hostId`'s menu layer draws a menu opened now, above a native page that stays live under it; absent: never. */
  readonly menuInLayer?: (hostId: number) => boolean
  /** The system highlight colour while forced colours are on, else null (`pickAppSetup.forcedHighlight`); absent: never forced. */
  readonly forcedHighlight?: () => string | null
  /** Add comment's target per confirm (#530 slice 13); absent: no capture has a comment item. */
  readonly comments?: Pick<BrowserComments, 'target'>
}

/** The tab's routing as the pick pipeline attaches to it (`BrowserTabInput`). */
export type TabPickInput = PickRouting & { attachPick(pick: TabInputPick): void }

export type WriteCaptureInput = {
  readonly captureId: string
  readonly terminalId: string
}

/**
 * Whether the held capture's page went to another address (plan D32). A function, not an inline
 * test, because the field changes under an await and TypeScript would keep a narrowed reading.
 */
function wentElsewhere(capture: { readonly afterNavigation: string | null }): boolean {
  return capture.afterNavigation === 'elsewhere'
}

export class BrowserPicks {
  readonly faults = new PickFaults()
  readonly bench = new PickBench()
  /**
   * Told right after a tab's band placed its strips: the tab, the box
   * outlined (top-level viewport, CSS px) and what is drawn. Null in
   * production; only the pick test hook sets it, to time the 025-AC-049
   * bench's end mark.
   */
  bandDrawn: ((tabId: string, box: Box, state: BandState) => void) | null = null
  /**
   * Told of every CDP command a tab's pick pipeline sent, in send order
   * (`PickReader.onSent`). Null in production; only the pick test hook sets
   * it, for the send-order log of the busy-page proof (plan D10).
   */
  cdpSent: ((tabId: string, method: string, sessionKey: string) => void) | null = null
  readonly store: CaptureStore
  private readonly byTab = new Map<string, { tab: BrowserTab; pick: BrowserTabPick }>()
  private readonly gitIgnore = createGitignoreEvaluator()
  /** Capture writes in flight, for {@link abortCaptureWrites}. */
  private readonly writes = new Set<{ readonly tab: BrowserTab; readonly done: Promise<unknown> }>()

  constructor(private readonly deps: BrowserPicksDeps) {
    this.store = deps.store ?? new CaptureStore(() => () => this.faults.writeFault())
  }

  /** The tab's pick controller, before its first page loads; null without a CDP session. */
  attachTab(tab: BrowserTab, host: TabHost, cdp: PickCdp | null, routing: PickRouting, events: { pick(event: PickEvent): void }): BrowserTabPick | null {
    if (cdp === null) return null
    // The band places itself synchronously, with the pan and pinch the pick read last (none before the pick exists).
    const read = { latest: (): PageViewport => UNPINCHED }
    const comments = this.deps.comments
    const heldInPage = (): boolean => tab.surface.engine === 'webview' || (!host.isDestroyed() && this.deps.menuInLayer?.(host.id) === true)
    const pick = new BrowserTabPick({
      tabId: tab.id,
      contents: tab.contents,
      cdp,
      routing,
      viewOrigin: () => {
        const placed = tab.surface.placement()
        if (placed === null || host.isDestroyed()) return null
        const content = host.getContentBounds()
        return { x: content.x + placed.view.x, y: content.y + placed.view.y }
      },
      viewSize: () => tab.surface.placement()?.view ?? null,
      watchPlacement: (listener) => tab.surface.watchPlacement(listener),
      watchZoom: (listener) => tab.zoomSignal.watch(listener),
      viewPerCssPx: () => tab.deviceMode.viewPerCssPx(),
      deviceFrozen: (frozen) => tab.deviceMode.setFrozen(frozen),
      suspendTouch: (suspended) => tab.deviceMode.setTouchSuspended(suspended),
      captureDevice: () => tab.deviceMode.captureDevice(tab.surface.placement()?.view.width ?? 0),
      pickEnded: () => tab.deviceMode.pickEnded(),
      deviceImage: this.deps.decodePng === undefined ? undefined : deviceSizeImage(tab, this.deps.decodePng, this.deps.clock, heldInPage),
      // Without facts to decide it (025-FR-013): the applied preset.
      widthPreset: () => ({ kind: 'preset', name: presetOf(tab.deviceMode.applied).recordName }),
      projectRoot: () => tab.projectRoot,
      // The tab's own session: the React 19 source map read meets the page's request rules.
      fetchFromPage: tabSessionFetch(tab.contents),
      // One hardened `git check-ignore` for every tab (S-13); it fails open on a project without git.
      isGitIgnored: (root, rel) => this.gitIgnore.isIgnored(root, rel),
      band: this.bandFor(tab, host, () => read.latest()),
      heldInPage,
      forcedHighlight: this.deps.forcedHighlight,
      commentTarget: comments === undefined ? undefined : (input) => comments.target(input),
      documentAddress: tab.documentAddress,
      clock: this.deps.clock,
      events,
      faults: this.faults,
      bench: this.bench
    })
    read.latest = () => pick.viewport.latest()
    pick.reader.onSent = (method, sessionKey) => this.cdpSent?.(tab.id, method, sessionKey)
    return pick
  }

  /** The tab's live outline band, or null without a surface to open. */
  private bandFor(tab: BrowserTab, host: TabHost, viewport: () => PageViewport): OutlineBand | null {
    const openBand = this.deps.openBand
    if (openBand === undefined || openBand === null) return null
    return new OutlineBand({
      open: (events) => (host.isDestroyed() ? null : openBand(host.id, events)),
      placement: () => bandPlacement(tab, host, viewport()),
      watchPlacement: (listener) => tab.surface.watchPlacement(listener),
      onError: (error) => logger.warn('Browser pick: the live outline could not be drawn; the engine draws it', { error: String(error) }),
      onDrawn: (box, state) => this.bandDrawn?.(tab.id, box, state),
      covered: () => coversOnScreen(this.deps.covers, host),
      watchCovered: (listener) => this.deps.covers?.watch(host.id, listener) ?? (() => undefined)
    })
  }

  detachTab(pick: BrowserTabPick): void {
    pick.dispose()
  }

  /**
   * Give `tab` its pick pipeline, wired to its routing (`BrowserTabInput`):
   * pick mode, Up and Down and the capture effects. Pick events go to `send`
   * (the owning window). Does nothing without routing or a CDP session.
   */
  attach(tab: BrowserTab, host: TabHost, input: TabPickInput | null, send: (event: PickEvent) => void): BrowserTabPick | null {
    if (input === null || this.byTab.has(tab.id)) return null
    const pick = this.attachTab(tab, host, this.deps.sessionOf?.(tab.contents) ?? null, input, { pick: send })
    if (pick === null) return null
    input.attachPick({ mode: (on) => pick.setMode(on), refine: (move) => pick.refine(move), walking: () => pick.walking(), onEffect: (effect) => pick.onEffect(effect), selection: pick.selection, clickPoint: pick.pointers, selected: pick.selected })
    this.byTab.set(tab.id, { tab, pick })
    tab.contents.once('destroyed', () => this.forgetTab(tab.id))
    return pick
  }

  /** The pick pipeline of `tab`, or null. */
  forTab(tab: BrowserTab): BrowserTabPick | null {
    const entry = this.byTab.get(tab.id)
    return entry?.tab === tab ? entry.pick : null
  }

  /** **Select this element** from the context menu of tab `tabId` at `at` (page view px). Never rejects. */
  pickAt(tabId: string, at: { x: number; y: number }): void {
    const pick = this.byTab.get(tabId)?.pick
    if (pick === undefined) return
    pick.pickAt(at).catch((error: unknown) => logger.warn('Browser pick: Pick this element failed', { error: String(error) }))
  }

  /** Dispose the pick pipeline of a closed tab. */
  forgetTab(tabId: string): void {
    const entry = this.byTab.get(tabId)
    if (entry === undefined) return
    this.byTab.delete(tabId)
    entry.pick.dispose()
  }

  /** Register {@link endPicks} and {@link abortCaptureWrites} as their teardown stages; returns the unregister function. */
  registerTeardown(teardown: Pick<BrowserProjectTeardown, 'onStage'>): () => void {
    const offs = [
      teardown.onStage('endPick', (scope) => this.endPicks((tab) => tabInScope(scope, tab))),
      teardown.onStage('abortCaptureWrites', (scope) => this.abortCaptureWrites((tab) => tabInScope(scope, tab)))
    ]
    return () => offs.forEach((off) => off())
  }

  /** Teardown stage `endPick`: end pick mode without sending on every tab `within` selects. Never rejects. */
  async endPicks(within: (tab: BrowserTab) => boolean): Promise<void> {
    const ends = [...this.byTab.values()]
      .filter((entry) => within(entry.tab))
      .map((entry) => entry.pick.end().catch((error: unknown) => logger.warn('Browser teardown: pick mode did not end cleanly', { error: String(error) })))
    await Promise.all(ends)
  }

  /**
   * Teardown stage `abortCaptureWrites`: wait, at most
   * {@link TEARDOWN_WRITE_WAIT_MS}, for the capture writes of the tabs
   * `within` selects. `endPicks` dropped their captures, so each write
   * deletes the files it wrote as it ends (025-FR-053). Never rejects.
   */
  async abortCaptureWrites(within: (tab: BrowserTab) => boolean): Promise<void> {
    const writes = [...this.writes].filter((write) => within(write.tab)).map((write) => write.done)
    if (writes.length === 0) return
    await withTimeout(this.deps.clock, Promise.allSettled(writes), TEARDOWN_WRITE_WAIT_MS).catch(() =>
      logger.warn('Browser teardown: a capture write is still running; it deletes its files when it ends')
    )
  }

  /** The toolbar's status of `terminalId` for the window whose renderer is `ownerWebContentsId`. */
  targetStatus(ownerWebContentsId: number, terminalId: string): TargetStatusResponse {
    const terminals = this.deps.terminals?.() ?? null
    if (terminals === null) return { kind: 'unknown', process: null, fresh: false }
    return targetStatusResponse(targetStatus(terminals, ownerWebContentsId, terminalId))
  }

  /** `browser-tab:writeCapture`: guard, then write the held capture's files (design § 6.2). Never rejects. */
  async writeCapture(tab: BrowserTab, pick: BrowserTabPick, ownerWebContentsId: number, input: WriteCaptureInput): Promise<WriteCaptureResponse> {
    const capture = pick.capture
    if (capture === null || capture.id !== input.captureId) return { error: 'The capture is no longer held – select the element again' }
    // The page went to another address under the dialog: the capture shows a page that is gone (plan D32).
    if (wentElsewhere(capture)) return { error: PAGE_CHANGED_NOTICE }
    const terminals = this.deps.terminals?.() ?? null
    const verdict = terminals === null ? ({ kind: 'noTerminal' } as const) : await targetStatusAtSend(terminals, ownerWebContentsId, input.terminalId)
    // The read may wait for a Windows process snapshot: the capture may have gone, or the page moved on, meanwhile.
    if (pick.capture !== capture) return { error: 'The capture is no longer held – select the element again' }
    if (wentElsewhere(capture)) return { error: PAGE_CHANGED_NOTICE }
    const guard = guardOf(verdict)
    if (guard !== null) return { guard }
    if (capture.writing !== null) return (await capture.writing) as WriteCaptureResponse
    const startedAt = this.deps.clock.now()
    const writing = this.write(tab, pick, input.captureId)
    const tracked = { tab, done: writing }
    capture.writing = writing
    this.writes.add(tracked)
    try {
      return await writing
    } finally {
      capture.writing = null
      this.writes.delete(tracked)
      this.bench.record('send', this.deps.clock.now() - startedAt)
    }
  }

  /** `browser-tab:discardCaptureFiles`: delete the files of the capture's last send; the capture stays held. */
  async discardCaptureFiles(tab: BrowserTab, pick: BrowserTabPick, captureId: string): Promise<boolean> {
    const capture = pick.capture
    if (capture === null || capture.id !== captureId) return false
    const names = capture.written
    capture.written = []
    await this.store.remove(tab.projectRoot, names)
    return true
  }

  private async write(tab: BrowserTab, pick: BrowserTabPick, captureId: string): Promise<WriteCaptureResponse> {
    const capture = pick.capture
    if (capture === null) return { error: 'The capture is no longer held – select the element again' }
    let names: string[] = []
    try {
      const element = await withTimeout(this.deps.clock, capture.element(), SEND_READ_TIMEOUT_MS)
      const moment = await withTimeout(this.deps.clock, capture.renderMoment(), SEND_READ_TIMEOUT_MS)
      const rendered = renderCapture(moment, element, {
        randomId: randomBytes(4).toString('hex'),
        token: fenceToken(new Uint8Array(randomBytes(16))),
        outline: outlineColour(),
        encodePng: this.deps.encodePng
      })
      names = [rendered.context.name, rendered.screenshot.name, rendered.crop.name]
      const [context, screenshot, crop] = await this.store.write(tab.projectRoot, [
        { name: rendered.context.name, data: rendered.context.text },
        { name: rendered.screenshot.name, data: rendered.screenshot.png },
        { name: rendered.crop.name, data: rendered.crop.png }
      ])
      if (pick.capture?.id !== captureId) {
        // The tab, the project or the pick went while the files were written (025-FR-053).
        await this.store.remove(tab.projectRoot, names)
        return { error: 'The pick ended before the capture was saved' }
      }
      capture.written = names
      return { paths: { context, screenshot, crop }, where: captureWhere(moment, element) }
    } catch (error) {
      if (error instanceof CaptureWriteError) return { error: `The capture could not be saved: ${error.message}` }
      logger.warn('Browser capture could not be rendered', { error: error instanceof Error ? error.name : 'other' })
      await this.store.remove(tab.projectRoot, names)
      return { error: 'The capture could not be saved' }
    }
  }
}

/** Longest the device-size capture waits for the menu's still image to take the page view out of the window. */
export const STILL_COVER_WAIT_MS = 1_000

/**
 * The device-size image of `tab`'s page (#499 plan § 3): `Page.captureScreenshot` draws the page at its full
 * device size for a moment (probe P3), so it runs only once the menu's still image has taken the page view out of
 * the window, and the view is held out until it ends – or until the menu closes (`menuClosed`), so the page comes
 * back with the menu even while the screenshot is still out. `null` – keep the view-size image – when the view
 * stays in for {@link STILL_COVER_WAIT_MS}, outside device mode, when the menu closed first, or when the capture fails.
 * At once where the page stays in the window under the menu (`heldInPage`): a `<webview>` element cannot be taken out
 * of it, and the screenshot draws it at the device size, cropped, while it runs (measured on Linux; engine plan A5,
 * T5.2); a native view under the menu layer has the outline and the bubble painted on it, which the image must not show.
 */
function deviceSizeImage(tab: BrowserTab, decodePng: (png: Uint8Array) => Bitmap | null, clock: Clock, heldInPage: () => boolean): (menuClosed: AbortSignal) => Promise<Bitmap | null> {
  return async (menuClosed) => {
    if (tab.deviceMode.mechanism !== 'device' || menuClosed.aborted || heldInPage()) return null
    if (!(await viewOutOfWindow(tab, clock)) || menuClosed.aborted) return null
    const release = tab.surface.holdOut()
    menuClosed.addEventListener('abort', release, { once: true })
    try {
      const png = await tab.deviceMode.deviceScreenshot()
      return png === null || menuClosed.aborted ? null : decodePng(png)
    } finally {
      menuClosed.removeEventListener('abort', release)
      release()
    }
  }
}

/** Whether `tab`'s page view is out of its window, waiting up to {@link STILL_COVER_WAIT_MS} for it to go. */
function viewOutOfWindow(tab: BrowserTab, clock: Clock): Promise<boolean> {
  if (!tab.surface.isAttached()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const finish = (out: boolean): void => {
      off()
      clock.clearTimeout(timer)
      resolve(out)
    }
    const off = tab.surface.watchPlacement(() => {
      if (!tab.surface.isAttached()) finish(true)
    })
    const timer = clock.setTimeout(() => finish(false), STILL_COVER_WAIT_MS)
  })
}

/**
 * Where `tab`'s page is on the screen now (DIP), for the live outline – the zoom includes the shrink-to-fit scale
 * (#497) and the pinch, the offset is the pinch pan (`pageGeometry.ts`); null while hidden or closed.
 */
function bandPlacement(tab: BrowserTab, host: TabHost, viewport: PageViewport): BandPlacement | null {
  const placed = tab.surface.placement()
  if (placed === null || host.isDestroyed() || tab.contents.isDestroyed()) return null
  const content = host.getContentBounds()
  const onScreen = (r: { x: number; y: number; width: number; height: number }) => ({ x: content.x + r.x, y: content.y + r.y, width: r.width, height: r.height })
  const zoom = viewPerCss(tab.deviceMode.viewPerCssPx(), viewport)
  return { clip: onScreen(placed.clip), view: onScreen(placed.view), zoom, offset: { x: viewport.offsetX, y: viewport.offsetY } }
}

/** The layer surfaces over `host` in screen DIP. */
function coversOnScreen(covers: BrowserPicksDeps['covers'], host: TabHost): Box[] {
  const bounds = covers?.bounds(host.id) ?? []
  if (bounds.length === 0 || host.isDestroyed()) return []
  const content = host.getContentBounds()
  return bounds.map((cover) => ({ x: content.x + cover.x, y: content.y + cover.y, width: cover.width, height: cover.height }))
}

function withTimeout<T>(clock: Clock, work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = clock.setTimeout(() => reject(new Error('timed out')), ms)
    work.then(
      (value) => {
        clock.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clock.clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })
}
