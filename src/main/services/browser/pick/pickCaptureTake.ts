// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Taking the capture of one confirm (spec 025, 025-FR-033, 025-FR-034,
 * 025-FR-053; #499), moved out of `BrowserTabPick.ts`, which decides when:
 * the logs, address and title as confirmed; the outline hidden, then the
 * screenshot; then the viewport, the element's chain and the device facts
 * together. The capture's later facts reads fall back to the snapshot when
 * cut off before a freeze (plan D10).
 */
import { randomBytes } from 'node:crypto'
import type { CaptureDevice } from '../../../../shared/browser/contextFile'
import type { WidthPresetRecord } from '../../../../shared/browser/widthPresets'
import { BrowserCapture } from '../capture/BrowserCapture'
import type { BrowserTabPickDeps } from './browserTabPickDeps'
import type { PickNode, PickReader } from './pickCdp'
import { fallbackFacts, type PickCaptureReads } from './pickCaptureReads'
import { readChain } from './pickElement'
import type { PickFrames } from './pickFrames'
import type { Point } from './pickGeometry'
import type { PickHighlight } from './pickHighlight'
import type { PageViewport, PageViewportCache } from './pageGeometry'

/** What taking a capture reads: the tab's pick parts. */
export interface CaptureTakeContext {
  readonly deps: BrowserTabPickDeps
  readonly reads: PickCaptureReads
  readonly reader: PickReader
  readonly frames: PickFrames
  readonly viewport: PageViewportCache
  readonly highlight: Pick<PickHighlight, 'hide'>
  /** View DIP per page CSS px before the pinch. */
  readonly pageScale: () => number
  readonly isFrozen: () => boolean
}

const captureId = (): string => randomBytes(16).toString('hex')

/** Take the capture of `target`. Throws `CaptureFailure` (or a read's error) when it cannot be taken. */
export async function takeCapture(ctx: CaptureTakeContext, target: { readonly node: PickNode; readonly viewPoint: Point }): Promise<BrowserCapture> {
  const { deps, reads } = ctx
  const logs = deps.cdp.logSnapshot()
  const url = deps.contents.getURL()
  const title = deps.contents.getTitle()
  await ctx.highlight.hide()
  const image = await reads.screenshot()
  const view = deps.viewSize?.() ?? null
  const zoom = ctx.pageScale()
  ctx.viewport.invalidate()
  const [viewport, chain, device] = await Promise.all([
    ctx.viewport.get().then((facts: PageViewport) => reads.viewport(view, zoom, facts)),
    readChain(ctx.reader, ctx.frames, target.node),
    captureDevice(ctx)
  ])
  const time = new Date(deps.clock.now())
  return new BrowserCapture(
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
      logs
    },
    chain,
    {
      facts: (entry, index) => reads.facts(chain, entry, index),
      hints: (index) => reads.hints(chain, index),
      notRead: (entry) => ({ ...fallbackFacts(chain, entry), notRead: true })
    }
  )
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
