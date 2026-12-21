// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Taking the capture of one confirm (spec 025, 025-FR-033, 025-FR-034,
 * 025-FR-053; #499), moved out of `BrowserTabPick.ts`, which decides when:
 * the logs, address and title as confirmed; the outline hidden and the
 * selected mark out of the page (`pickPageMark.ts`), then the screenshot; then the viewport, the element's chain and the device facts
 * together. The capture's later facts reads fall back to the snapshot when
 * cut off before a freeze (plan D10). With them, the element's anchor facts
 * (`pickAnchorFacts.ts`), from which Add comment's target is decided before
 * the menu opens and held with the capture (#530 slice 13, QG SEC-8), keyed on
 * the main frame's document address, not on the `pushState`-movable
 * `getURL()` (QG-7 S4).
 */
import { randomBytes } from 'node:crypto'
import type { CaptureDevice } from '../../../../shared/browser/contextFile'
import type { WidthPresetRecord } from '../../../../shared/browser/widthPresets'
import { BrowserCapture } from '../capture/BrowserCapture'
import { readAnchorSteps } from './pickAnchorFacts'
import type { BrowserTabPickDeps } from './browserTabPickDeps'
import type { PickNode, PickReader } from './pickCdp'
import { fallbackFacts, PickCaptureReads } from './pickCaptureReads'
import { readChain, type ElementChain } from './pickElement'
import type { PickFrames } from './pickFrames'
import type { Point } from './pickGeometry'
import type { PickHighlight } from './pickHighlight'
import { layoutBoxToView, type PageViewport, type PageViewportCache } from './pageGeometry'
import { pagePainted } from './pickPainted'

/** What taking a capture reads: the tab's pick parts. */
export interface CaptureTakeContext {
  readonly deps: BrowserTabPickDeps
  readonly reads: PickCaptureReads
  readonly reader: PickReader
  readonly frames: PickFrames
  readonly viewport: PageViewportCache
  readonly highlight: Pick<PickHighlight, 'hideForCapture' | 'showHeld'>
  /** What Select mode drew inside the page (`pickPageMark.ts`): it leaves the page before the picture is taken. */
  readonly mark?: { conceal(): Promise<void> }
  /** View DIP per page CSS px before the pinch. */
  readonly pageScale: () => number
  readonly isFrozen: () => boolean
}

const captureId = (): string => randomBytes(16).toString('hex')

/** The capture reads of one tab's pick; `isFrozen` – the page is paused, about to be, or a call is stuck (plan D10). */
export function captureReads(deps: BrowserTabPickDeps, reader: PickReader, frames: PickFrames, isFrozen: () => boolean): PickCaptureReads {
  return new PickCaptureReads({
    reader,
    frames,
    // The image is copied from the last frame drawn: the frame without the live outline must be drawn first.
    capturePage: async () => {
      await pagePainted(deps.contents, deps.clock)
      return deps.contents.capturePage()
    },
    isFrozen,
    projectRoot: deps.projectRoot,
    clock: deps.clock,
    faults: deps.faults,
    fetchFromPage: deps.fetchFromPage,
    isGitIgnored: deps.isGitIgnored
  })
}

/**
 * Where the renderer opens the Select menu for `capture`, as the `captured` event carries it (page view DIP):
 * at `anchor` – the "…" bubble (owner decisions 2026-12-16) – else, for a pointer confirm, at its point: the
 * capture's layout-viewport point mapped to the view, since at a zoom or a shrink-to-fit scale (Phone) the two
 * differ (plan D12). Nothing for a key confirm without a bubble: the menu opens at the outline.
 */
export async function menuPoint(
  ctx: Pick<CaptureTakeContext, 'viewport' | 'pageScale'>,
  capture: BrowserCapture,
  anchor: Point | null,
  pointer: boolean
): Promise<{ pickPoint?: Point }> {
  if (anchor !== null) return { pickPoint: anchor }
  if (!pointer) return {}
  const { x, y } = capture.moment.pickPoint
  const view = layoutBoxToView({ x, y, width: 0, height: 0 }, ctx.pageScale(), await ctx.viewport.get())
  return { pickPoint: { x: view.x, y: view.y } }
}

/**
 * Take the capture of `target`; `selectedText` is the page selection the confirm was for (#530), frozen with the
 * rest of the moment. Throws `CaptureFailure` (or a read's error) when it cannot be taken.
 */
export async function takeCapture(
  ctx: CaptureTakeContext,
  target: { readonly node: PickNode; readonly viewPoint: Point },
  selectedText: string | null = null
): Promise<BrowserCapture> {
  const { deps, reads } = ctx
  const logs = deps.cdp.logSnapshot()
  const url = deps.contents.getURL()
  const documentUrl = deps.commentTarget === undefined ? null : (deps.documentAddress?.current() ?? null)
  const title = deps.contents.getTitle()
  // The engine's own outlines (`pickEngineOutline.ts`) stop painting until the capture and its menu are over.
  await Promise.all([ctx.highlight.hideForCapture(), ctx.mark?.conceal()])
  const image = await reads.screenshot()
  const view = deps.viewSize?.() ?? null
  const zoom = ctx.pageScale()
  ctx.viewport.invalidate()
  // The outline was hidden only for the picture: draw it again while the menu is open (UAT U5).
  void ctx.highlight.showHeld(target.node)
  // No page function on a frozen page (ADR 0008): its element gets no comment item it could not keep.
  const commentTarget = documentUrl === null ? undefined : deps.commentTarget
  const wantsAnchor = commentTarget !== undefined && !ctx.isFrozen()
  const [viewport, chain, device, steps] = await Promise.all([
    ctx.viewport.get().then((facts: PageViewport) => reads.viewport(view, zoom, facts)),
    readChain(ctx.reader, ctx.frames, target.node),
    captureDevice(ctx),
    wantsAnchor ? readAnchorSteps(ctx.reader, target.node) : Promise.resolve(null)
  ])
  const comment =
    commentTarget === undefined || documentUrl === null
      ? null
      : await commentTarget({
          url: documentUrl,
          shownUrl: url,
          projectRoot: deps.projectRoot(),
          steps: inTopDocument(chain) ? steps : null,
          ...(selectedText === null ? {} : { selectedText }),
          viewport: { width: viewport.width, height: viewport.height },
          devicePixelRatio: device.pageDevicePixelRatio
        })
  const time = new Date(deps.clock.now())
  const capture = new BrowserCapture(
    captureId(),
    {
      time,
      utcOffsetMinutes: -time.getTimezoneOffset(),
      image,
      viewport: { width: viewport.width, height: viewport.height },
      viewportOffset: { x: viewport.x, y: viewport.y },
      widthPreset: device.record ?? deps.widthPreset(),
      device: device.device,
      pageDevicePixelRatio: device.pageDevicePixelRatio,
      pickPoint: target.viewPoint,
      url,
      title,
      logs,
      ...(selectedText === null ? {} : { selectedText })
    },
    chain,
    {
      facts: (entry, index) => reads.facts(chain, entry, index),
      hints: (index) => reads.hints(chain, index),
      notRead: (entry) => ({ ...fallbackFacts(chain, entry), notRead: true })
    }
  )
  capture.comment = comment
  return capture
}

/** The element sits in the top document itself: no frame and no shadow root between (QG SEC-7, main frame only). */
function inTopDocument(chain: ElementChain): boolean {
  return chain.frameOrigins.length <= 1 && chain.entries.every((entry) => entry.shadow === null)
}

/** The device facts of the capture; none read while frozen – a page function on a paused page hangs (ADR 0008). */
async function captureDevice(
  ctx: CaptureTakeContext
): Promise<{ readonly device: CaptureDevice; readonly pageDevicePixelRatio: number | null; readonly record?: WidthPresetRecord }> {
  const read = ctx.deps.captureDevice
  if (read === undefined) return { device: { kind: 'desktop' }, pageDevicePixelRatio: null }
  const facts = await read()
  return ctx.isFrozen() ? { device: facts.device, pageDevicePixelRatio: null } : facts
}
