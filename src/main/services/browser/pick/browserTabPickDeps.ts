// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What one tab's pick controller (`BrowserTabPick.ts`) is given: the page
 * `webContents` surface, the tab's routing, and the tab-side reads – the
 * view's place and scale, device mode's touch and capture facts (#499).
 * Kept apart so the controller stays one reviewable file.
 */
import type { Clock } from '../../../../shared/clock'
import type { CaptureDevice } from '../../../../shared/browser/contextFile'
import type { RoutingEffect, RoutingEvent, RoutingState } from '../../../../shared/browser/routingState'
import type { WidthPresetRecord } from '../../../../shared/browser/widthPresets'
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { Bitmap } from '../capture/captureImage'
import type { BrowserCommentTarget, BrowserCommentTargetInput } from '../comments/BrowserComments'
import type { PageFetch } from '../capture/pageResourceFetch'
import type { IsGitIgnored } from '../capture/sourceHints'
import type { OutlineBand } from './pickBand'
import type { PickCdp } from './pickCdp'
import type { FreezeAudio } from './pickFreeze'
import type { Point } from './pickGeometry'
import type { PaintContents } from './pickPainted'
import type { PickBench, PickFaults } from './pickSupport'
import type { TabDocumentAddress } from '../page/tabDocumentAddress'

export type Listener = (...args: unknown[]) => void

/** The page `webContents` surface pick mode needs. */
export interface PickContents extends FreezeAudio, PaintContents {
  on(event: string, listener: Listener): unknown
  removeListener(event: string, listener: Listener): unknown
  capturePage(): Promise<{ toBitmap(): Buffer; getSize(): { width: number; height: number }; getScaleFactors?(): number[] }>
  getZoomFactor(): number
  getURL(): string
  getTitle(): string
  insertCSS(css: string, options?: { cssOrigin?: 'user' | 'author' }): Promise<string>
  removeInsertedCSS(key: string): Promise<void>
}

/** The tab's routing, as pick mode drives it (`BrowserTabInput`). */
export interface PickRouting {
  state(): RoutingState
  dispatch(event: RoutingEvent): readonly RoutingEffect[]
}

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

export interface BrowserTabPickDeps {
  readonly tabId: string
  readonly contents: PickContents
  readonly cdp: PickCdp
  readonly routing: PickRouting
  /** The page view's top-left on the screen (DIP), or null while hidden. */
  readonly viewOrigin: () => Point | null
  readonly widthPreset: () => WidthPresetRecord
  /** The open project's root, for the resolved source; null when unknown. */
  readonly projectRoot: () => string | null
  readonly clock: Clock
  /**
   * View DIP per page CSS px before the pinch, as drawn now: the page's zoom times the scale it is drawn at
   * (below 1 while a width preset is shrunk to fit, #497, #499) – `PageDeviceMode.viewPerCssPx`. Without it, the zoom.
   */
  readonly viewPerCssPx?: () => number
  /** The page view's size in window DIP, as placed now; null when it is not placed. */
  readonly viewSize?: () => { readonly width: number; readonly height: number } | null
  /** Subscribe to the page view being placed again (resized, rescaled); the viewport cache drops its reads. Returns the unsubscribe. */
  readonly watchPlacement?: (listener: () => void) => () => void
  /** Subscribe to the page getting another zoom: what is selected is somewhere else then. Returns the unsubscribe. */
  readonly watchZoom?: (listener: () => void) => () => void
  /** The page froze (true) or unfroze (false) for a pick: device mode queues its scale meanwhile (#499, 025-FR-028). */
  readonly deviceFrozen?: (frozen: boolean) => void
  /**
   * Pick mode started (true) or ended (false): device mode turns touch emulation off meanwhile, as Chrome's
   * element picker does (#499 plan § 1.9). Never rejects.
   */
  readonly suspendTouch?: (suspended: boolean) => Promise<void>
  /**
   * The capture's device, the page's own `devicePixelRatio` and, when the facts decide it, the preset record
   * (#499, 025-FR-013), read with the capture before any freeze (ADR 0008). Never rejects. Without it: no
   * emulation, ratio unknown, the record of {@link widthPreset}.
   */
  readonly captureDevice?: () => Promise<{
    readonly device: CaptureDevice
    readonly pageDevicePixelRatio: number | null
    readonly record?: WidthPresetRecord
  }>
  /** Pick mode ended: device mode sets the preset again when the capture's facts did not show it (#499 plan § 1.5). */
  readonly pickEnded?: () => void
  /**
   * The page at its device size and pixel ratio (#499 plan § 3), taken once the menu's still image covers the
   * page area, or `null` (not under device mode, the still never covered, or the capture failed): the files
   * then use the view-size image, and its image scale says so. `menuClosed` aborts when the held capture is
   * released (the menu closed). Never rejects.
   */
  readonly deviceImage?: (menuClosed: AbortSignal) => Promise<Bitmap | null>
  readonly events: { pick(event: PickEvent): void }
  readonly faults?: PickFaults
  readonly bench?: PickBench
  /** The tab session's `fetch`, for the React 19 source map (`PickCaptureReads`). */
  readonly fetchFromPage?: PageFetch
  /** The git-ignored check of a resolved source (S-13, `PickCaptureReads`). */
  readonly isGitIgnored?: IsGitIgnored
  /** Erfana's live outline (ADR 0007 decision 6, amended 2026-11-05); without it the engine draws one. */
  readonly band?: OutlineBand | null
  /**
   * Whether the page stays live in the window under a Select menu opened now (a `<webview>`, or a native view with the
   * window's menu layer above it): the engine keeps the held element's line. Absent: never.
   */
  readonly heldInPage?: () => boolean
  /** The system highlight colour while forced colours are on, else null; the outline then takes it, with no fill (issue #507). */
  readonly forcedHighlight?: () => string | null
  /**
   * Add comment's target for a confirm (#530 slice 13, `BrowserComments.target`): null when the page is no project
   * HTML file. Without it no capture has a comment item. Never rejects.
   */
  readonly commentTarget?: (input: BrowserCommentTargetInput) => Promise<BrowserCommentTarget | null>
  /**
   * The main frame's document address – its last cross-document navigation, never a `pushState` one
   * (`BrowserTab.documentAddress`, #530 QG-7 S4): what Add comment's target is keyed on. Without it, or while
   * it reads null, no capture has a comment item.
   */
  readonly documentAddress?: Pick<TabDocumentAddress, 'current'>
}
