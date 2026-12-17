// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The keyboard start target of Select mode in the browser (#507 "Keys",
 * plan D29, WCAG 2.1.1). With nothing outlined, the first Up or Down, or a
 * key confirm, needs an element to start from even when the mouse is parked
 * outside the page:
 *
 * 1. the top document's focused element ({@link PICK_FOCUSED}, read-only, in
 *    Erfana's isolated world) – none for `body`, `html` or nothing, and none
 *    unless its box overlaps the visible page by at least
 *    {@link FOCUSED_MIN_VISIBLE_CSS_PX} each way: a page cannot steer the start
 *    to an element parked off screen or shrunk to a dot (delta review SEC-002);
 * 2. else the first element in view (025-FR-027), in reading order: the
 *    first content point, {@link FIRST_CONTENT_INSET_DIP} in from the visible
 *    page's top-left, then a grid of {@link START_GRID_ROWS} rows by
 *    {@link START_GRID_COLUMNS} columns across the view, with the view's
 *    centre, row by row, left to right. The grid is bounded, so a page of gaps costs a fixed number of
 *    hit tests; a single second point (the view's centre, before #530) could
 *    land in the gap between two blocks, which is the body, and miss a page
 *    full of content;
 * 3. else none: the start never lands on `html` or `body` (plan D29 run
 *    decision, 2026-12-13), so a page with nothing else at any of those points
 *    – a blank page – outlines nothing and the caller shows the
 *    `moveTheMouse` note.
 *
 * Reads only, through the pinned function and the allow-listed DOM reads;
 * never rejects (a read that fails moves on to the next rule).
 */
import { PICK_FOCUSED } from '../cdp/cdpPickFunctions'
import { isRecord } from '../cdp/cdpTypes'
import { stringField, TOP_SESSION, type PickNode, type PickReader } from './pickCdp'
import { intersect, quadBounds, quadFrom, type Box, type Point } from './pickGeometry'

/** How far in from the visible page's top-left the first content point lies, in view DIP. */
export const FIRST_CONTENT_INSET_DIP = 16

/** Rows of the start grid, top to bottom, the first and last {@link FIRST_CONTENT_INSET_DIP} in from the view's edges. */
export const START_GRID_ROWS = 8

/** Columns of the start grid, left to right, placed as the rows are. */
export const START_GRID_COLUMNS = 5

/** How much of the focused element must show in the visible page, CSS px across and down, for it to be the start. */
export const FOCUSED_MIN_VISIBLE_CSS_PX = 4

const PAGE_ROOT_TAGS = new Set(['HTML', 'BODY'])

/** A start target: the node, and its pick point when a hit test found it (else the caller uses its box's centre). */
export interface StartTarget {
  readonly node: PickNode
  readonly viewPoint: Point | null
}

export interface StartTargetDeps {
  readonly reader: PickReader
  /** The element at a view DIP point (`PickHover.atViewDip`), or null. */
  readonly atViewDip: (point: Point) => Promise<{ node: PickNode; viewPoint: Point } | null>
  /** The page view's size in window DIP, or null when it is not placed. */
  readonly viewSize: () => { readonly width: number; readonly height: number } | null
  /** Runs a node-id read after every earlier one of the session (`DOM.getDocument` resets node ids). */
  readonly serialise: <T>(sessionKey: string, task: () => Promise<T>) => Promise<T>
  /** Whether the search is still wanted – Select mode on; checked before each point, so an ended mode stops it. */
  readonly stillWanted?: () => boolean
}

/** The element the keyboard starts from, or null when the page offers none but `html` or `body`. Never rejects. */
export async function findStartTarget(deps: StartTargetDeps): Promise<StartTarget | null> {
  const focused = await focusedElement(deps).catch(() => null)
  if (focused !== null && (await showsEnough(deps.reader, focused).catch(() => false))) return { node: focused, viewPoint: null }
  // The page's own html and body, once described: most points of a sparse page hit one of them again.
  const roots = new Set<string>()
  for (const point of readingOrderPoints(deps.viewSize())) {
    if (deps.stillWanted?.() === false) return null
    const hit = await contentAt(deps, point, roots)
    if (hit !== null) return hit
  }
  return null
}

/**
 * The points to try, in reading order: the first content point, then the start grid and the centre of a view of
 * `size` (none while the view is not placed), each point once. The centre is the point tried before #530, so an
 * element that fills only the middle of the page is still found.
 */
export function readingOrderPoints(size: { readonly width: number; readonly height: number } | null): Point[] {
  const corner = { x: FIRST_CONTENT_INSET_DIP, y: FIRST_CONTENT_INSET_DIP }
  if (size === null || !(size.width > 0 && size.height > 0)) return [corner]
  const inView = (point: Point): boolean => point.x < size.width && point.y < size.height
  const along = (length: number, count: number): number[] => {
    const span = Math.max(0, length - 2 * FIRST_CONTENT_INSET_DIP)
    return Array.from({ length: count }, (_, i) => Math.round(FIRST_CONTENT_INSET_DIP + (span * i) / (count - 1)))
  }
  const grid: Point[] = []
  for (const y of along(size.height, START_GRID_ROWS)) for (const x of along(size.width, START_GRID_COLUMNS)) grid.push({ x, y })
  grid.push({ x: Math.round(size.width / 2), y: Math.round(size.height / 2) })
  grid.sort((a, b) => a.y - b.y || a.x - b.x)
  const seen = new Set([`${corner.x},${corner.y}`])
  // A view smaller than the inset has no first content point inside it: only the points that fall in the view.
  const points = inView(corner) ? [corner] : []
  for (const point of grid.filter(inView)) {
    const key = `${point.x},${point.y}`
    if (seen.has(key)) continue
    seen.add(key)
    points.push(point)
  }
  return points
}

/**
 * The element at a view DIP point, or null when the point holds nothing, only `html` or `body`, or a read fails.
 * `roots` holds the `html` and `body` already met in this search, so they are not described again.
 */
async function contentAt(deps: StartTargetDeps, point: Point, roots: Set<string>): Promise<StartTarget | null> {
  const hit = await deps.atViewDip(point).catch(() => null)
  if (hit === null) return null
  const key = `${hit.node.sessionKey}:${hit.node.backendNodeId}`
  if (roots.has(key)) return null
  if (await isPageRoot(deps.reader, hit.node)) {
    roots.add(key)
    return null
  }
  return hit
}

/**
 * The top document's node, for a pinned read called on the document (the focused element, the selection); null
 * when it cannot be named. Rejects when a read fails.
 */
export async function topDocument(deps: Pick<StartTargetDeps, 'reader' | 'serialise'>): Promise<PickNode | null> {
  const { reader } = deps
  const tree = await reader.call('Page.getFrameTree', undefined, TOP_SESSION)
  const frameId = stringField(isRecord(tree) && isRecord(tree.frameTree) ? tree.frameTree.frame : undefined, 'id')
  const doc = await deps.serialise(TOP_SESSION, () => reader.call('DOM.getDocument', { depth: 0 }, TOP_SESSION))
  const rootId = isRecord(doc) && isRecord(doc.root) ? doc.root.backendNodeId : undefined
  return frameId === '' || typeof rootId !== 'number' ? null : { sessionKey: TOP_SESSION, backendNodeId: rootId, frameId }
}

/** The top document's focused element, or null (`body`, `html`, nothing). Rejects when a read fails. */
async function focusedElement(deps: StartTargetDeps): Promise<PickNode | null> {
  const { reader } = deps
  const documentNode = await topDocument(deps)
  if (documentNode === null) return null
  const { frameId } = documentNode
  // Both handles are in the pick object group, released with every other pick handle as Select mode ends
  // (`PickReader.releaseAll`, delta review F-06); the allow-list has no single-object release.
  const objectId = await reader.callObject(TOP_SESSION, await reader.resolve(documentNode, 'isolated'), PICK_FOCUSED)
  if (objectId === null) return null
  const described = await reader.call('DOM.describeNode', { objectId }, TOP_SESSION)
  const backendNodeId = isRecord(described) && isRecord(described.node) ? described.node.backendNodeId : undefined
  return typeof backendNodeId === 'number' ? { sessionKey: TOP_SESSION, backendNodeId, frameId } : null
}

/**
 * Whether one of `node`'s quads overlaps the visible page by {@link FOCUSED_MIN_VISIBLE_CSS_PX} each way. The top
 * session's quads are relative to the visual viewport, in CSS px (`pageGeometry.ts`), so the visible page is the
 * visual viewport's size at the origin. Rejects when a read fails.
 */
async function showsEnough(reader: PickReader, node: PickNode): Promise<boolean> {
  const [quads, metrics] = await Promise.all([
    reader.call('DOM.getContentQuads', { backendNodeId: node.backendNodeId }, node.sessionKey),
    reader.call('Page.getLayoutMetrics', undefined, node.sessionKey)
  ])
  const visible = visiblePage(metrics)
  const list = isRecord(quads) && Array.isArray(quads.quads) ? quads.quads : []
  return (
    visible !== null &&
    list.some((raw) => {
      const quad = quadFrom(raw)
      const shown = quad === null ? null : intersect(quadBounds(quad), visible)
      return shown !== null && shown.width >= FOCUSED_MIN_VISIBLE_CSS_PX && shown.height >= FOCUSED_MIN_VISIBLE_CSS_PX
    })
  )
}

/** The visible page from a `Page.getLayoutMetrics` answer: the visual viewport, else the layout one; null when neither has a size. */
function visiblePage(metrics: unknown): Box | null {
  for (const key of ['cssVisualViewport', 'cssLayoutViewport']) {
    const viewport = isRecord(metrics) ? metrics[key] : undefined
    const width = isRecord(viewport) ? viewport.clientWidth : undefined
    const height = isRecord(viewport) ? viewport.clientHeight : undefined
    if (typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) return { x: 0, y: 0, width, height }
  }
  return null
}

/** Whether `node` is the page's `html` or `body`; a node that cannot be described counts as one. */
async function isPageRoot(reader: PickReader, node: PickNode): Promise<boolean> {
  try {
    const described = await reader.call('DOM.describeNode', { backendNodeId: node.backendNodeId }, node.sessionKey)
    return PAGE_ROOT_TAGS.has(stringField(isRecord(described) ? described.node : undefined, 'nodeName').toUpperCase())
  } catch {
    return true
  }
}
