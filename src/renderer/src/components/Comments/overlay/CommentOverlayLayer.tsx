// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the renderer's comment overlay host draws over a preview (spec 024
 * architecture note 001 § 2; differences table D-05 – D-07; comments-v2
 * A-03, C-11, C-17): the Select-mode label, the outline on the target and
 * the comment icons. The tab's one polite region is the host panel's
 * (`MarkdownCommentsOverlay`, #530 "Announcements"), always mounted there.
 *
 * Select mode looks the same in all three tabs (#530 "The HTML preview", "The
 * Markdown preview"): a solid 2 px violet-active frame inside the content edge,
 * in every state, and one violet label at the top centre in the UI font – its
 * words `selectLabelShortenings`', the first form that fits the measured room
 * (`useSelectLabelFit`), none while a dialog is open – and nothing on the
 * element itself. No floating "Comment" chip: the Select menu is the one way
 * to comment on a selection (#530 UAT 8, "One way to add, one way to open").
 *
 * The layer is a SIBLING of the preview's scroller inside its pane, never a
 * child of the rendered content: an export reads the content, a copy and
 * Find walk it, and none of them can meet an icon, the outline or the tab
 * (024-FR-024). It does not take the pointer except on its icons.
 *
 * Icons sit where the shared `overlayCore/pinLayout` puts them – the same
 * step and stack rules as the HTML Preview – one per target, counting the
 * target's open threads, with the HTML pin's bubble, count, warning and stack
 * looks; a not-found comment gets a dashed ghost at its own place
 * (`iconLayout.ts`; state table § 4, S-01, S-05, S-07; C-05, C-17). They are
 * real buttons outside the Tab order, named for what they open (D-07, R-16);
 * the drawer is the keyboard route to every thread.
 *
 * The words of an open selection comment are marked through the Custom
 * Highlight API (`commentHighlights.ts`, C-12) while they can be found in
 * their target; a resolved or hidden thread marks nothing (state table
 * S-01, S-06). The open window's threads and the threads of a hovered icon
 * wear the active mark (C-17 "underline and icon act as one"; R-01). The
 * marks keep their thread keys under the host's `markOwner`, so the host can
 * open the thread under a click (C-17). The pointer on marked words puts
 * their icon in its hover look, raises the words to the active mark, and
 * gives the pane a pointer cursor and the title "Comment by {name} – click to
 * open" (C-17 linked hover; hit-tested with `commentMarkAt`).
 *
 * A thread whose target changed since the comment (C-06) gives its icon a
 * corner notch and "N changed" in its name, and its words – the new ones,
 * when they changed – a dashed bar.
 * Each icon's block carries `aria-details` pointing at the icon (C-11), so a
 * screen reader says "has details" while reading; it is the one attribute
 * written into the content, marked so exports and copies strip it
 * (`commentContentAttrs.ts`).
 *
 * @module components/Comments/overlay/CommentOverlayLayer
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { ACTION_BUBBLE_LABEL, type BubbleBox } from '../../../../../shared/comments/overlayCore/actionBubble'
import { AppTooltip } from '../../Tooltip/AppTooltip'
import { tooltipProps } from '../../Tooltip/tooltipProps'
import type { ThreadPlacement } from '../../../../../shared/ipc/file-comment-schema'
import type { CommentFileView } from '../../../../../shared/ipc/comment-common-schema'
import type { SelectModePlace } from '../../../../../shared/selectMode/selectModeCopy'
import { modeTabMovesAway } from '../../../../../shared/comments/overlayCore/reveal'
import { TEST_IDS } from '../../../constants/testids'
import { useSelectLabelFit } from '../../../hooks/useSelectLabelFit'
import { MD_SURFACE_COPY } from '../commentCopyWords'
import { clearCommentDetails, copyWithoutCommentAttributes, setCommentDetails } from './commentContentAttrs'
import { commentMarkAt, setCommentMarks, type CommentMark } from './commentHighlights'
import { noteCommentPinsDrawn } from './commentTiming'
import { rangeOfWords } from './domWords'
import { iconSpots, relativeBox, type IconSpot, type PinContent } from './iconLayout'
import { targetNounOf, type PreviewCommentAdapter } from './previewAdapter'
import './CommentOverlayLayer.css'

/** Props for {@link CommentOverlayLayer}. */
export interface CommentOverlayLayerProps {
  readonly adapter: PreviewCommentAdapter
  /** The pane the layer covers (its positioned parent). */
  readonly area: HTMLElement | null
  /** The preview's scrolling content: a size change moves the icons. */
  readonly content: HTMLElement | null
  readonly mode: boolean
  /** Where focus is while the mode is on: the label's words follow it (#507 D20, #530); `'page'` by default. */
  readonly place?: SelectModePlace
  readonly showIcons: boolean
  readonly outlined: HTMLElement | null
  readonly placements: readonly ThreadPlacement[]
  readonly file: CommentFileView | null
  /** Bumped on every scroll of the preview. */
  readonly scrollTick: number
  /** An icon's click: its threads, and the damaged blocks in its target's slot (S-07). */
  readonly onOpenThreads: (
    threadKeys: readonly string[],
    anchor: HTMLElement | null,
    opener?: 'page' | 'drawer',
    blockKeys?: readonly string[]
  ) => void
  /** The key the marks are registered under; the host hit-tests clicks against it (C-17). */
  readonly markOwner?: string
  /** Threads whose window is open: their words wear the active mark (R-01). */
  readonly activeThreads?: readonly string[]
  /** The target wearing "Show in preview"'s static flash (K-22). */
  readonly flash?: HTMLElement | null
  /** The element the open window belongs to: its icon takes the selected look, the target a quiet outline (I-9). */
  readonly windowTarget?: HTMLElement | null
  /** The element Select mode has selected: it keeps its outline while hover outlines others (owner decisions 2026-12-16). */
  readonly selected?: HTMLElement | null
  /** The "…" actions bubble's viewport box now, or `null` for none (`selectBubble.ts`). */
  readonly bubble?: (avoid?: readonly BubbleBox[]) => BubbleBox | null
  /** Told the comment icons' viewport boxes after each commit: a menu opened by key goes under the bubble as drawn. */
  readonly avoidIcons?: (avoid: readonly BubbleBox[]) => void
  /** The bubble's click: the Select menu, anchored to it. */
  readonly onBubble?: () => void
}

/**
 * The HTML pin's speech bubble, exactly (`PIN_PATH` and `PIN_BODY` in
 * `preload/previewPageComments/constants.ts`, decision 33): a sealed preload
 * entry cannot share a module with the renderer, so `iconLayout.test.ts`
 * pins the two equal.
 */
export const PIN_BUBBLE_PATH = 'M2 2H22V17H7L2 22Z'
/** The bubble's body without its tail, where a count or "!" is centred. */
export const PIN_BUBBLE_BODY = { x: 2, y: 2, width: 20, height: 15 } as const

/**
 * An icon's glyph: the bubble with two text lines, or a count, "9+", "!" or
 * "+3" as generated content (never a text node, so Find and a copy never
 * meet it – the HTML pin's rule, E-022).
 */
function PinGlyph({ content }: { readonly content: PinContent }): React.JSX.Element {
  const { x, y, width, height } = PIN_BUBBLE_BODY
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="erf-comment-host__pin-body" d={PIN_BUBBLE_PATH} />
      {content === 'lines' ? (
        <>
          <rect className="erf-comment-host__pin-line" x="6" y="6" width="12" height="2" />
          <rect className="erf-comment-host__pin-line" x="6" y="10" width="8" height="2" />
        </>
      ) : (
        <foreignObject x={x} y={y} width={width} height={height}>
          <span className="erf-comment-host__count" data-text={content} />
        </foreignObject>
      )}
    </svg>
  )
}

/** An icon's classes: the look its state takes (state table § 4) and the linked hover (C-17). */
function iconClass(spot: IconSpot, hovered: boolean, selected: boolean): string {
  if (spot.content === null) return 'erf-comment-host__ghost'
  return [
    'erf-comment-host__icon',
    spot.stack ? 'erf-comment-host__icon--stack' : '',
    spot.changed ? 'erf-comment-host__icon--changed' : '',
    spot.damaged ? 'erf-comment-host__icon--damaged' : '',
    hovered ? 'erf-comment-host__icon--hover' : '',
    selected ? 'erf-comment-host__icon--selected' : ''
  ]
    .filter(Boolean)
    .join(' ')
}

/** While the pointer is on marked words: the pane's pointer cursor and title (C-17). */
const MARK_HOVER_CLASS = 'erf-comment-host-pane--mark'
/** Comment mode: the crosshair over the preview (I-19, open decision 4). */
const MODE_CLASS = 'erf-comment-host-pane--mode'

/**
 * Whether the mode tab moves away (I-19): the pointer near the pane's top.
 *
 * @param area - The pane.
 * @param mode - Comment mode is on.
 * @returns The tab belongs at the bottom edge.
 */
function useTabMovesAway(area: HTMLElement | null, mode: boolean): boolean {
  const [away, setAway] = useState(false)
  useEffect(() => {
    if (area === null || !mode) return undefined
    const onMove = (event: MouseEvent): void => setAway(modeTabMovesAway(event.clientY - area.getBoundingClientRect().top))
    const onLeave = (): void => setAway(false)
    area.addEventListener('mousemove', onMove)
    area.addEventListener('mouseleave', onLeave)
    area.classList.add(MODE_CLASS)
    return () => {
      area.removeEventListener('mousemove', onMove)
      area.removeEventListener('mouseleave', onLeave)
      area.classList.remove(MODE_CLASS)
      setAway(false)
    }
  }, [area, mode])
  return away
}

/** The words of open, attached selection comments, as marks in the rendered content now. */
function commentMarks(
  adapter: PreviewCommentAdapter,
  placements: readonly ThreadPlacement[],
  file: CommentFileView | null,
  active: ReadonlySet<string>
): CommentMark[] {
  const openThreads = file?.threads.filter(t => t.status === 'open' && t.attached) ?? []
  const open = new Set(openThreads.map(t => t.threadKey))
  const changed = new Set(openThreads.filter(t => t.change !== undefined).map(t => t.threadKey))
  const marks: CommentMark[] = []
  for (const placement of placements) {
    // Words changed (S-04, I-14): the words main found in their place.
    const words = placement.now ?? placement.sel
    if (words === undefined || !open.has(placement.threadKey)) continue
    const element = adapter.attach(placement)
    const range = element === null ? null : rangeOfWords(element, words)
    if (range === null) continue
    const { threadKey } = placement
    marks.push({ range, threadKey, active: active.has(threadKey), changed: changed.has(threadKey) })
  }
  return marks
}

const NO_THREADS: readonly string[] = []

/**
 * The overlay layer.
 *
 * @param props - {@link CommentOverlayLayerProps}
 * @returns The layer: what applies of the label, the outline and the icons.
 */
export function CommentOverlayLayer(props: CommentOverlayLayerProps): React.JSX.Element {
  const { adapter, area, content, mode, showIcons, outlined } = props
  // The content grew or shrank (a diagram drew, an image arrived, the window
  // was resized): draw again.
  const [resized, setResized] = useState(0)
  useEffect(() => {
    if (content === null || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => setResized(n => n + 1))
    observer.observe(content)
    // The preview re-rendered its blocks (a file reload, an edit): the marks' ranges point at the old nodes.
    let frame = 0
    const mutations = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setResized(n => n + 1))
    })
    mutations.observe(content, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      mutations.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [content])

  // The marks follow the list, the icons toggle, the open window, a hovered icon and every redraw of the content.
  const ownId = useId()
  const owner = props.markOwner ?? ownId
  const { placements, file } = props
  const [hovered, setHovered] = useState<readonly string[]>(NO_THREADS)
  // C-17: the thread whose marked words are under the pointer (hit-tested once a frame).
  const [pointedMark, setPointedMark] = useState<string | null>(null)
  const markHover = showIcons ? pointedMark : null
  useEffect(() => {
    if (content === null) return undefined
    let frame = 0
    let at: { readonly x: number; readonly y: number } | null = null
    const onMove = (event: MouseEvent): void => {
      at = { x: event.clientX, y: event.clientY }
      if (frame !== 0) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (at !== null) setPointedMark(commentMarkAt(owner, at.x, at.y))
      })
    }
    const onLeave = (): void => {
      cancelAnimationFrame(frame)
      frame = 0
      at = null
      setPointedMark(null)
    }
    content.addEventListener('mousemove', onMove)
    content.addEventListener('mouseleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      content.removeEventListener('mousemove', onMove)
      content.removeEventListener('mouseleave', onLeave)
    }
  }, [content, owner])
  // The pane, not the content, takes the cursor and the title: nothing is written into what an export reads (024-FR-024).
  useEffect(() => {
    if (area === null || markHover === null) return undefined
    const author = file?.threads.find(t => t.threadKey === markHover)?.messages[0]?.by.name ?? ''
    const title = area.getAttribute('title')
    area.classList.add(MARK_HOVER_CLASS)
    area.setAttribute('title', MD_SURFACE_COPY.markTitle(author))
    return () => {
      area.classList.remove(MARK_HOVER_CLASS)
      if (title === null) area.removeAttribute('title')
      else area.setAttribute('title', title)
    }
  }, [area, markHover, file])
  const activeThreads = props.activeThreads ?? NO_THREADS
  useEffect(() => {
    const active = new Set([...activeThreads, ...hovered, ...(markHover === null ? [] : [markHover])])
    setCommentMarks(owner, showIcons ? commentMarks(adapter, placements, file, active) : [])
  }, [owner, showIcons, adapter, placements, file, resized, activeThreads, hovered, markHover])
  useEffect(() => () => setCommentMarks(owner, []), [owner])

  // The layer, not the pane: with the drawer open beside the preview, it stops at the drawer (I-20).
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  // The app tooltip's scope: the bubble's "Actions" (owner decision 3).
  const tipScope = useRef<HTMLDivElement | null>(null)
  const bindLayer = useCallback((element: HTMLDivElement | null) => {
    tipScope.current = element
    setLayer(element)
  }, [])
  const areaBox = (layer ?? area)?.getBoundingClientRect() ?? null
  const tabAway = useTabMovesAway(area, mode)
  const spots = areaBox !== null && showIcons ? iconSpots(adapter, placements, file, areaBox) : []
  const outline = areaBox !== null && mode && outlined !== null && outlined.isConnected ? relativeBox(outlined, areaBox) : null
  const boxOfDrawn = (element: HTMLElement | null | undefined): IconSpot['box'] | null =>
    areaBox !== null && element != null && element.isConnected ? relativeBox(element, areaBox) : null
  const flash = boxOfDrawn(props.flash)
  // Owner decisions 2026-12-16: the selected element keeps its own outline (and the bubble) while hover outlines another.
  const selectedBox = mode && props.selected != null && props.selected !== outlined ? boxOfDrawn(props.selected) : null
  // The icons take their own clicks: the bubble keeps off them (#530 M33). Their boxes are the layer's; the bubble's, the viewport's.
  const iconBoxes = areaBox === null ? [] : spots.map(spot => ({ ...spot.box, left: spot.box.left + areaBox.left, top: spot.box.top + areaBox.top }))
  const bubbleAt = mode && areaBox !== null ? (props.bubble?.(iconBoxes) ?? null) : null
  // After the commit, never during the render: the boxes the bubble above was placed off.
  const { avoidIcons } = props
  useLayoutEffect(() => avoidIcons?.(iconBoxes))
  const bubble = bubbleAt === null || areaBox === null ? null : { left: bubbleAt.left - areaBox.left, top: bubbleAt.top - areaBox.top, size: bubbleAt.width }
  const windowTarget = props.windowTarget ?? null
  // The picked target's ring already says it.
  const quiet = windowTarget === outlined ? null : boxOfDrawn(windowTarget)
  // C-11: each icon's block points at it; taken back when the icon goes.
  const iconBase = `erf-comment-icon-${useId().replace(/[^\w-]/g, '')}`
  const iconId = (spot: IconSpot): string => `${iconBase}-${spot.key.replace(/[^\w-]/g, '_')}`
  const detailed = useRef(new Map<HTMLElement, string>())
  useEffect(() => {
    const next = new Map(spots.flatMap(spot => spot.elements.map(element => [element, iconId(spot)] as const)))
    for (const [element] of detailed.current) if (!next.has(element)) clearCommentDetails(element)
    for (const [element, id] of next) setCommentDetails(element, id)
    detailed.current = next
  })
  useEffect(() => () => detailed.current.forEach((_id, element) => clearCommentDetails(element)), [])
  // 024-NFR-001: the icons are in the DOM now – the "pins visible" and "saved comment visible" marks.
  useLayoutEffect(() => {
    noteCommentPinsDrawn(placements, spots.flatMap(spot => spot.threadKeys))
  })
  // 024-FR-024: a copy of the content never carries what the host wrote into it.
  useEffect(() => {
    if (content === null) return undefined
    const doc = content.ownerDocument
    const onCopy = (event: ClipboardEvent): void => void copyWithoutCommentAttributes(event, content)
    doc.addEventListener('copy', onCopy)
    return () => doc.removeEventListener('copy', onCopy)
  }, [content])

  // #530: the label's forms for where focus is; the first that fits is drawn, none for a dialog.
  const tabForms = mode
    ? MD_SURFACE_COPY.modeTabForms(
        outlined === null ? null : { noun: targetNounOf(adapter, outlined), line: adapter.lineOf(outlined) },
        props.place
      )
    : []
  const [tabElement, setTabElement] = useState<HTMLDivElement | null>(null)
  const tab = useSelectLabelFit(tabForms, tabElement)

  return (
    <div ref={bindLayer} className={`erf-comment-host${mode ? ' erf-comment-host--mode' : ''}`} data-testid={TEST_IDS.COMMENT_HOST_OVERLAY}>
      {tab !== null && (
        <div
          ref={setTabElement}
          className={`erf-comment-host__tab${tabAway ? ' erf-comment-host__tab--bottom' : ''}`}
          aria-hidden="true"
          data-testid={TEST_IDS.COMMENT_HOST_MODE_TAB}
        >
          {tab}
        </div>
      )}
      {outline !== null && (
        <div
          className="erf-comment-host__outline"
          style={{ left: outline.left, top: outline.top, width: outline.width, height: outline.height }}
          data-testid={TEST_IDS.COMMENT_HOST_OUTLINE}
        />
      )}
      {selectedBox !== null && (
        <div
          className="erf-comment-host__outline erf-comment-host__outline--selected"
          style={{ left: selectedBox.left, top: selectedBox.top, width: selectedBox.width, height: selectedBox.height }}
          data-testid={TEST_IDS.COMMENT_HOST_SELECTED_OUTLINE}
        />
      )}
      {bubble !== null && (
        <button
          type="button"
          tabIndex={-1}
          className="erf-comment-host__actions"
          style={{ left: bubble.left, top: bubble.top, width: bubble.size, height: bubble.size }}
          aria-label={ACTION_BUBBLE_LABEL}
          aria-haspopup="menu"
          {...tooltipProps(ACTION_BUBBLE_LABEL)}
          data-testid={TEST_IDS.COMMENT_HOST_ACTIONS_BUBBLE}
          // The press keeps focus and the selected words where they are: the menu is about them.
          onMouseDown={event => event.preventDefault()}
          onClick={() => props.onBubble?.()}
        >
          <Ellipsis aria-hidden="true" focusable="false" />
        </button>
      )}
      {quiet !== null && (
        <div
          className="erf-comment-host__window-target"
          style={{ left: quiet.left, top: quiet.top, width: quiet.width, height: quiet.height }}
          data-testid={TEST_IDS.COMMENT_HOST_WINDOW_TARGET}
        />
      )}
      {flash !== null && (
        <div
          className="erf-comment-host__flash"
          style={{ left: flash.left, top: flash.top, width: flash.width, height: flash.height }}
          data-testid={TEST_IDS.COMMENT_HOST_FLASH}
        />
      )}
      {spots.map(spot => (
        <button
          key={spot.key}
          type="button"
          tabIndex={-1}
          id={iconId(spot)}
          className={iconClass(
            spot,
            markHover !== null && spot.threadKeys.includes(markHover),
            spot.threadKeys.some(key => activeThreads.includes(key)) || (windowTarget !== null && spot.elements.includes(windowTarget))
          )}
          style={{ left: spot.box.left, top: spot.box.top, width: spot.box.width, height: spot.box.height }}
          aria-label={spot.name}
          title={spot.name}
          data-testid={spot.content === null ? TEST_IDS.COMMENT_HOST_GHOST : TEST_IDS.COMMENT_HOST_ICON}
          // A ghost has no target: the window opens beside the ghost itself (C-05).
          onClick={event => props.onOpenThreads(spot.threadKeys, spot.elements[0] ?? event.currentTarget, 'page', spot.blockKeys)}
          // C-17: hovering an icon raises all its words to the active mark.
          onMouseEnter={() => setHovered(spot.threadKeys)}
          onMouseLeave={() => setHovered(NO_THREADS)}
        >
          {spot.content !== null && <PinGlyph content={spot.content} />}
        </button>
      ))}
      {bubble !== null && <AppTooltip scope={tipScope} escRoutes={mode} />}
    </div>
  )
}
