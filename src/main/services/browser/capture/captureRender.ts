// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A held capture made into its three files (spec 025, 025-FR-033 to
 * 025-FR-038, 025-FR-053; solution design § 6.2). Pure: the encoder, the
 * names and the fence token come from the caller.
 *
 * - The context file: capture facts from numbers, fixed notes and Erfana's
 *   own paths; every page string in the untrusted block (`contextFile.ts`).
 * - The screenshot: the image taken at the pick, with the outline drawn on a
 *   copy around the picked element's box as it was at the pick (a refined
 *   element's snapshot box), so the image always shows the page as picked;
 *   no outline for an element off-screen or of zero size (025-FR-035); a
 *   crosshair at the pick point for a `<canvas>` or a closed shadow root.
 * - The element crop: the box plus 24 CSS px a side, clipped to the
 *   viewport, without the outline (025-FR-034).
 */
import { captureFileNames } from '../../../../shared/browser/captureFiles'
import { cutAtCodeUnits } from '../../../../shared/browser/textCut'
import { BROWSER_MAX_PX, BROWSER_TEXT_MAX_CHARS, BROWSER_URL_MAX_CHARS } from '../../../../shared/ipc/browser-tab-base-schema'
import { CAPTURE_WHERE_MAX_SELECTORS, type CaptureWhere } from '../../../../shared/ipc/browser-tab-schema'
import {
  renderContextFile,
  type CaptureDevice,
  type CaptureNote,
  type ConsoleEntry,
  type FailedRequest,
  type UntrustedContent
} from '../../../../shared/browser/contextFile'
import type { WidthPresetRecord } from '../../../../shared/browser/widthPresets'
import type { LogSnapshot } from '../cdp/browserLogBuffer'
import { boxChanged, cropBox, scaleBox, visibilityNote, type Box, type Point } from '../pick/pickGeometry'
import { copyBitmap, cropBitmap, drawCrosshair, drawOutline, type Bitmap, type Rgb } from './captureImage'
import type { ElementFacts } from './captureFacts'
import { CAPTURES_REL } from './CaptureStore'
import type { SourceHints } from './sourceHints'

/** The crop's margin around the element, in CSS px (025-FR-034). */
export const CROP_MARGIN_CSS_PX = 24

/** What was taken at the pick and never changes afterwards (025-FR-053). */
export interface CaptureMoment {
  readonly time: Date
  readonly utcOffsetMinutes: number
  /** The viewport image at its image scale ({@link imageScale}), without the engine highlight. */
  readonly image: Bitmap
  /** What the image shows, in top-level layout-viewport CSS px: its size … */
  readonly viewport: { readonly width: number; readonly height: number }
  /**
   * … and where it starts – the visual viewport's pan under a pinch (`pick/pageGeometry.ts`); absent: 0, 0.
   * Boxes and the pick point are layout-viewport CSS px; the image starts here.
   */
  readonly viewportOffset?: Point
  readonly widthPreset: WidthPresetRecord
  /** What emulated the page's device (#499). */
  readonly device: CaptureDevice
  /** The page's own `devicePixelRatio`, read with the capture before any freeze (ADR 0008); `null` when not read. */
  readonly pageDevicePixelRatio: number | null
  /** Click position, or the last mouse position, or the element's centre (CSS px, top-level viewport). */
  readonly pickPoint: Point
  readonly url: string
  readonly title: string
  readonly logs: LogSnapshot
  /** The page text selected when the pick was for a selection (#530 "Click and selection"); page-written. */
  readonly selectedText?: string
}

/** The element being sent: its facts, its hints, and its box at the pick. */
export interface CaptureElement {
  readonly tag: string
  readonly facts: ElementFacts
  readonly hints: SourceHints
  /** The box at the pick (the snapshot), drawn on the stored image. */
  readonly snapshotBox: Box | null
}

export interface RenderedCapture {
  readonly context: { readonly name: string; readonly text: string }
  readonly screenshot: { readonly name: string; readonly png: Uint8Array }
  readonly crop: { readonly name: string; readonly png: Uint8Array }
}

export interface RenderOptions {
  readonly randomId: string
  readonly token: string
  readonly outline: Rgb
  readonly encodePng: (bitmap: Bitmap) => Uint8Array
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0')

/** A log time as the context file writes it: `HH:MM:SS.mmm` UTC, as the golden file does. */
export function logTime(timeMs: number): string {
  const d = new Date(timeMs)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}`
}

function consoleEntries(logs: LogSnapshot): ConsoleEntry[] {
  return logs.console.map((c) => ({ time: logTime(c.timeMs), frameOrigin: c.frameOrigin, level: c.level, message: c.message }))
}

function failedRequests(logs: LogSnapshot): FailedRequest[] {
  return logs.failedRequests.map((r) => ({ time: logTime(r.timeMs), frameOrigin: r.frameOrigin, status: r.status, url: r.url }))
}

const ZERO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 }

/** `box` (layout-viewport CSS px) relative to what the image shows. */
function inImage(moment: CaptureMoment, box: Box): Box {
  const offset = moment.viewportOffset ?? { x: 0, y: 0 }
  return { x: box.x - offset.x, y: box.y - offset.y, width: box.width, height: box.height }
}

/** The notes of the capture facts besides the ones `contextFile.ts` derives. */
export function captureNotes(moment: CaptureMoment, element: CaptureElement, box: Box): CaptureNote[] {
  const notes: CaptureNote[] = []
  const visibility = visibilityNote(inImage(moment, box), { x: 0, y: 0, ...moment.viewport })
  if (visibility !== null) notes.push(visibility)
  if (element.facts.closedShadow) notes.push('insideClosedShadowRoot')
  if (element.facts.notRead === true) notes.push('factsNotRead')
  if (element.hints.sourceNotFound) notes.push('sourceNotFound')
  if (moment.logs.truncated) notes.push('logsTruncated')
  if (element.snapshotBox !== null && element.facts.boxInView !== null && boxChanged(element.snapshotBox, element.facts.boxInView)) {
    notes.push('pageChangedAfterPick')
  }
  return notes
}

function untrusted(moment: CaptureMoment, element: CaptureElement): UntrustedContent {
  const { facts, hints } = element
  return {
    url: moment.url,
    title: moment.title,
    ...(moment.selectedText === undefined ? {} : { selectedText: moment.selectedText }),
    selectorChain: facts.selectors,
    frameChain: facts.frameOrigins,
    outerHtml: facts.outerHtml,
    computedStyles: facts.styles,
    layoutChain: facts.layout,
    matchedRules: facts.matchedRules,
    sourceAttributes: hints.sourceAttributes,
    react: hints.react,
    coveredBy: facts.coveredBy,
    console: consoleEntries(moment.logs),
    failedRequests: failedRequests(moment.logs)
  }
}

/**
 * Image px per layout-viewport CSS px of the stored image, measured from the image: the device-size image is
 * the emulated pixel ratio × the pinch scale × the zoom (`PageDeviceMode.deviceScreenshot`), the view-size one
 * the screen's scale × the zoom × the fit × the pinch. Never the page's `devicePixelRatio`, which the context
 * file records apart.
 */
export function imageScale(moment: CaptureMoment): number {
  return moment.viewport.width > 0 ? moment.image.width / moment.viewport.width : 1
}

/** The screenshot: the stored image with the outline (and crosshair) drawn on a copy. */
export function screenshotBitmap(moment: CaptureMoment, element: CaptureElement, outline: Rgb): Bitmap {
  const dpr = imageScale(moment)
  const shot = copyBitmap(moment.image)
  const picked = element.snapshotBox ?? element.facts.boxInView
  if (picked !== null) {
    const box = inImage(moment, picked)
    const note = visibilityNote(box, { x: 0, y: 0, ...moment.viewport })
    if (note !== 'offScreen' && note !== 'zeroSize') drawOutline(shot, scaleBox(box, dpr), outline)
  }
  if (element.tag.toLowerCase() === 'canvas' || element.facts.closedShadow) {
    const point = inImage(moment, { ...moment.pickPoint, width: 0, height: 0 })
    drawCrosshair(shot, { x: point.x * dpr, y: point.y * dpr }, outline)
  }
  return shot
}

/** Longest string "where to look" carries; the IPC schema's text cap. */
const WHERE_TEXT_MAX = BROWSER_TEXT_MAX_CHARS
/** Longest URL "where to look" carries. */
const WHERE_URL_MAX = BROWSER_URL_MAX_CHARS

const clampPx = (n: number): number => Math.round(Math.min(BROWSER_MAX_PX, Math.max(-BROWSER_MAX_PX, Number.isFinite(n) ? n : 0)))

/**
 * Where the picked element is, for the prompt itself (UAT): the page address and title, the element's tag and
 * selector chain, the selected text, and its box in the screenshot – the box the outline is drawn on. Every
 * string is page-derived and cut to the IPC caps; the renderer fences it as untrusted.
 */
export function captureWhere(moment: CaptureMoment, element: CaptureElement): CaptureWhere {
  const picked = element.snapshotBox ?? element.facts.boxInView
  const box = picked === null ? null : inImage(moment, picked)
  const note = box === null ? null : visibilityNote(box, { x: 0, y: 0, ...moment.viewport })
  const source = element.hints.resolvedSource
  const cut = (text: string): string => cutAtCodeUnits(text, WHERE_TEXT_MAX)
  return {
    url: cutAtCodeUnits(moment.url, WHERE_URL_MAX),
    title: cut(moment.title),
    tag: cut(element.tag.toLowerCase()),
    selectors: element.facts.selectors.slice(-CAPTURE_WHERE_MAX_SELECTORS).map(cut),
    selectedText: moment.selectedText === undefined ? null : cut(moment.selectedText),
    box: box === null ? null : { x: clampPx(box.x), y: clampPx(box.y), width: clampPx(box.width), height: clampPx(box.height) },
    viewport: { width: clampPx(moment.viewport.width), height: clampPx(moment.viewport.height) },
    outlined: box !== null && note !== 'offScreen' && note !== 'zeroSize',
    source: source === undefined ? null : cut(source.line === undefined ? source.path : `${source.path}:${Math.trunc(source.line)}`)
  }
}

/** The element crop; around the pick point when the element shows nowhere. */
export function cropOf(moment: CaptureMoment, box: Box | null): Bitmap {
  const dpr = imageScale(moment)
  const around = inImage(moment, box !== null && box.width > 0 && box.height > 0 ? box : { ...moment.pickPoint, width: 0, height: 0 })
  const css = cropBox(around, CROP_MARGIN_CSS_PX, moment.viewport) ?? { x: 0, y: 0, width: 1, height: 1 }
  return cropBitmap(moment.image, scaleBox(css, dpr)) ?? { data: new Uint8Array(4), width: 1, height: 1 }
}

/** Render the three files of one send. Throws on a malformed id, token or path. */
export function renderCapture(moment: CaptureMoment, element: CaptureElement, options: RenderOptions): RenderedCapture {
  const names = captureFileNames(moment.time, options.randomId)
  const box = element.facts.boxInView ?? element.snapshotBox ?? ZERO_BOX
  const text = renderContextFile({
    token: options.token,
    facts: {
      captureTime: moment.time,
      utcOffsetMinutes: moment.utcOffsetMinutes,
      viewport: moment.viewport,
      widthPreset: moment.widthPreset,
      device: moment.device,
      devicePixelRatio: moment.pageDevicePixelRatio,
      imageScale: imageScale(moment),
      elementBox: box,
      elementBoxInFrame: element.facts.boxInFrame,
      pickPoint: moment.pickPoint,
      notes: captureNotes(moment, element, box),
      ...(element.hints.resolvedSource === undefined ? {} : { resolvedSource: element.hints.resolvedSource }),
      screenshotPath: `${CAPTURES_REL}/${names.screenshot}`,
      cropPath: `${CAPTURES_REL}/${names.crop}`
    },
    page: untrusted(moment, element)
  })
  return {
    context: { name: names.context, text },
    screenshot: { name: names.screenshot, png: options.encodePng(screenshotBitmap(moment, element, options.outline)) },
    crop: { name: names.crop, png: options.encodePng(cropOf(moment, element.snapshotBox ?? element.facts.boxInView)) }
  }
}
