// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick and send's process-wide wiring (spec 025, solution design § 13
 * commits 14–15), kept out of `browserAppSetup.ts`.
 *
 * - The tab-kind CDP session of each page is recorded as it attaches
 *   ({@link registerPickSession}), so a tab's pick pipeline can drive it.
 * - Each tab gets its pick pipeline right after its page features, before
 *   its first page loads ({@link BrowserPicksSetup.withPicks} wraps the page
 *   features' `attachTab`): the routers exist by then, and pick events go to
 *   the owning window only, checked against `PickEventSchema`.
 * - The `browser-tab:` pick channels are registered, and capture expiry
 *   follows the open project (025-FR-039).
 * - Pick mode ends and capture writes finish in the teardown's `endPick` and
 *   `abortCaptureWrites` stages, before the views close (ADR 0009 decision 14).
 */
import { app, BrowserWindow, nativeImage, nativeTheme, systemPreferences, type WebContents } from 'electron'
import type { Clock } from '../../../../shared/clock'
import { BROWSER_TAB_EVENTS } from '../../../../shared/ipc/browser-tab-channels'
import { PickEventSchema, type PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import { registerBrowserTabPickHandlers } from '../../../ipc/browserTab/pick-handlers'
import { logger } from '../../LoggingService'
import type { ProjectSession } from '../../session/ProjectSession'
import type { BrowserTab } from '../BrowserTab'
import type { BrowserProjectTeardown } from '../browserProjectTeardown'
import type { BrowserTabService } from '../BrowserTabService'
import type { TargetTerminals } from '../capture/BrowserTargetStatus'
import type { Bitmap } from '../capture/captureImage'
import { CaptureExpiry } from '../capture/CaptureStore'
import type { PickCdp } from './pickCdp'
import { BrowserPicks } from './BrowserPicks'
import type { BandHostEvents, BandSurface } from './pickBand'
import { canPlaceBandWindow, openBandWindow } from './pickBandWindow'
import { registerSelectLabelHandler } from '../../../ipc/browserTab/label-handlers'
import { findLayerOfWindow, labelOverPageSupported, menuLayerOfWindow } from '../../menuLayer/menuLayerWindows'
import type { Box } from './pickGeometry'
import { mainClock } from '../../../utils/mainClock'
import { openLabelWindow } from './pickLabelWindow'
import { SelectLabels } from './selectLabels'
import { BrowserComments, type BrowserCommentAccess } from '../comments/BrowserComments'
import type { DisplayAddress } from '../comments/browserCommentFile'
import { registerBrowserTabCommentHandler } from '../../../ipc/browserTab/comment-handlers'
import { sharedHtmlCommentParseClient } from '../../preview/comments/htmlCommentParseClient'

const sessions = new WeakMap<object, PickCdp>()

/** Record the tab-kind CDP session attached to a page `webContents`. */
export function registerPickSession(contents: object, cdp: PickCdp): void {
  sessions.set(contents, cdp)
}

/** A BGRA bitmap as PNG, through Electron's image codec. */
export function encodePng(bitmap: Bitmap): Uint8Array {
  const buffer = Buffer.from(bitmap.data.buffer, bitmap.data.byteOffset, bitmap.data.byteLength)
  return new Uint8Array(nativeImage.createFromBitmap(buffer, { width: bitmap.width, height: bitmap.height }).toPNG())
}

/** PNG bytes as a BGRA bitmap, through Electron's image codec; `null` for bytes that do not decode (#499). */
export function decodePng(png: Uint8Array): Bitmap | null {
  const image = nativeImage.createFromBuffer(Buffer.from(png.buffer, png.byteOffset, png.byteLength))
  const { width, height } = image.getSize()
  if (image.isEmpty() || width <= 0 || height <= 0) return null
  const data = image.toBitmap()
  if (data.length !== width * height * 4) return null
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.length), width, height }
}

/**
 * Opens the live outline's window over the browser window `hostId`; null
 * when that window is gone. Absent where a child window cannot be placed
 * (Wayland), so the engine draws the outline there.
 */
export function bandOpener(): ((hostId: number, events: BandHostEvents) => BandSurface | null) | null {
  if (!canPlaceBandWindow(process.platform, process.env, app.commandLine.getSwitchValue('ozone-platform'))) return null
  return (hostId, events) => {
    const host = BrowserWindow.fromId(hostId)
    return host === null || host.isDestroyed() ? null : openBandWindow(host, events)
  }
}

/**
 * The layer surfaces drawn over a window's pages – the open menu (UAT U12) and the find bar (UAT U15) – in the
 * window's content area (DIP). The Select outline, its bubble and the Select label float above the whole window
 * in child windows, so they keep off these instead.
 */
const windowCovers = {
  bounds: (hostId: number): Box[] => {
    const window = BrowserWindow.fromId(hostId)
    const covers = [menuLayerOfWindow(window)?.menuBounds() ?? null, findLayerOfWindow(window)?.findBounds() ?? null]
    return covers.filter((cover) => cover !== null)
  },
  watch: (hostId: number, listener: () => void): (() => void) => {
    const window = BrowserWindow.fromId(hostId)
    const offs = [menuLayerOfWindow(window)?.watchMenuBounds(listener), findLayerOfWindow(window)?.watchFindBounds(listener)]
    return () => {
      for (const off of offs) off?.()
    }
  }
}

/** `hostId`'s covers ({@link windowCovers}) in screen DIP. */
function screenCovers(hostId: number): Box[] {
  const host = BrowserWindow.fromId(hostId)
  if (host === null || host.isDestroyed()) return []
  const content = host.getContentBounds()
  return windowCovers.bounds(hostId).map((cover) => ({ ...cover, x: content.x + cover.x, y: content.y + cover.y }))
}

/**
 * The system highlight colour (`#rrggbbaa`) while Windows forced colours
 * (high contrast) are on, else null: the live outline then takes it, with no
 * fill (issue #507, D4). `nativeTheme.inForcedColorsMode` is Windows-only, and
 * a failed read draws the product colours.
 */
export function forcedHighlight(): string | null {
  if (process.platform !== 'win32' || !nativeTheme.inForcedColorsMode) return null
  try {
    return systemPreferences.getColor('highlight')
  } catch {
    return null
  }
}

/** What the page features' `attachTab` and `detachTab` look like, as far as the wrapper needs. */
interface TabFeatures<P, E, H> {
  attachTab(tab: BrowserTab, events: E, hang: H): P
  detachTab(page: P): void
}

export interface BrowserPicksSetup {
  readonly picks: BrowserPicks
  readonly expiry: CaptureExpiry
  /** The page features with each tab's pick pipeline attached after them. */
  withPicks<P, E, H>(features: TabFeatures<P, E, H>): TabFeatures<P, E, H>
}

export interface BrowserPicksSetupDeps {
  readonly clock: Clock
  readonly tabs: () => Pick<BrowserTabService, 'inputFor' | 'tabOf'>
  readonly projectSession: Pick<ProjectSession, 'onChange' | 'current'>
  readonly terminals: () => TargetTerminals | null
  /** The project-switch and window-close teardown; the pick stages register on it. */
  readonly teardown: Pick<BrowserProjectTeardown, 'onStage'>
  /** A test seam. */
  readonly registerHandlers?: typeof registerBrowserTabPickHandlers
  /** `LocalFileServers.displayAddress`: which project file a tab shows (#530 slice 13); absent – Add comment never shows. */
  readonly displayAddress?: DisplayAddress
  /** What Add comment writes with; null – its item greys out on every project page. */
  readonly commentAccess?: BrowserCommentAccess | null
}

/** Send `event` to the window that owns `tab`, checked against its schema. */
function sendToOwner(tab: BrowserTab, event: PickEvent): void {
  const window = BrowserWindow.fromId(tab.windowId)
  const target: WebContents | undefined = window === null || window.isDestroyed() ? undefined : window.webContents
  if (target === undefined || target.isDestroyed()) return
  if (!PickEventSchema.safeParse(event).success) {
    logger.error('Dropped a browser pick event that does not match its schema', undefined, { kind: event.kind })
    return
  }
  target.send(BROWSER_TAB_EVENTS.pick, event)
}

/**
 * The Select-mode labels over browser pages (#530 slice 12 step 10): a label window per tab where the layer runs
 * and a child window can be placed; elsewhere nothing opens (the renderer keeps its row above the page).
 */
let installedLabels: SelectLabels<BrowserTab> | null = null

/** The labels over the pages, for the test hook; `null` before the picks are installed. */
export function selectLabelsForTests(): SelectLabels<BrowserTab> | null {
  return installedLabels
}

function selectLabels(): SelectLabels<BrowserTab> {
  const supported = labelOverPageSupported()
  installedLabels = new SelectLabels<BrowserTab>({
    open: (tab, closed) => {
      const host = supported ? BrowserWindow.fromId(tab.windowId) : null
      return host === null || host.isDestroyed() ? null : openLabelWindow(host, { clock: mainClock, closed })
    },
    pageArea: (tab) => {
      const placed = tab.surface.placement()
      const host = BrowserWindow.fromId(tab.windowId)
      if (placed === null || host === null || host.isDestroyed()) return null
      const content = host.getContentBounds()
      return { x: content.x + placed.clip.x, y: content.y + placed.clip.y, width: placed.clip.width, height: placed.clip.height }
    },
    watch: (tab, moved) => tab.surface.watchPlacement(moved),
    covered: (tab) => screenCovers(tab.windowId),
    watchCovered: (tab, moved) => windowCovers.watch(tab.windowId, moved)
  })
  return installedLabels
}

/** Build the pick service, register its channels and start capture expiry. Run once, after ready. */
export function installBrowserPicks(deps: BrowserPicksSetupDeps): BrowserPicksSetup {
  const displayAddress = deps.displayAddress
  const comments =
    displayAddress === undefined ? undefined : new BrowserComments({ displayAddress, jobs: sharedHtmlCommentParseClient(), access: deps.commentAccess ?? null })
  const picks = new BrowserPicks({
    clock: deps.clock,
    encodePng,
    decodePng,
    terminals: deps.terminals,
    sessionOf: (contents) => sessions.get(contents) ?? null,
    openBand: bandOpener(),
    covers: windowCovers,
    menuInLayer: (hostId) => menuLayerOfWindow(BrowserWindow.fromId(hostId))?.status().menu ?? false,
    forcedHighlight,
    ...(comments === undefined ? {} : { comments })
  })
  // The tab service is built after this (it takes `withPicks`), so it is reached lazily.
  const tabs: Pick<BrowserTabService, 'inputFor' | 'tabOf'> = {
    tabOf: (windowId, tabId) => deps.tabs().tabOf(windowId, tabId),
    inputFor: (tab) => deps.tabs().inputFor(tab)
  }
  ;(deps.registerHandlers ?? registerBrowserTabPickHandlers)({ tabs, picks })
  if (deps.registerHandlers === undefined) registerSelectLabelHandler({ tabOf: tabs.tabOf, labels: selectLabels() })
  if (deps.registerHandlers === undefined && comments !== undefined) registerBrowserTabCommentHandler({ tabOf: tabs.tabOf, picks, comments })
  picks.registerTeardown(deps.teardown)
  const expiry = new CaptureExpiry(picks.store, deps.clock)
  expiry.attach(deps.projectSession)
  return {
    picks,
    expiry,
    withPicks: (features) => ({
      attachTab: (tab, events, hang) => {
        const page = features.attachTab(tab, events, hang)
        const window = BrowserWindow.fromId(tab.windowId)
        if (window !== null && !window.isDestroyed()) {
          picks.attach(tab, window, tabs.inputFor(tab), (event) => sendToOwner(tab, event))
        }
        return page
      },
      detachTab: (page) => features.detachTab(page)
    })
  }
}
