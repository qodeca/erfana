// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where a find bar over a native page is drawn, and the find layer kept in
 * step (owner UAT, 2026-12-16; the toast stack's pattern,
 * `Toast/useToastLayer.ts`). One convention for the browser tab (`FindRow`)
 * and the HTML preview (`SearchBar` with its `nativePage` prop).
 *
 * The page is a native view that paints above every DOM element, so the bar
 * cannot simply be laid over it:
 *
 * - **`over`** – the window's menu layer runs: the bar sits over the page's
 *   top-right corner, as the Markdown preview's bar sits over its content,
 *   and the page keeps its place. While the page is live the DOM bar is
 *   covered by it, so its state goes to the window's find layer, which draws
 *   a pointer copy at exactly the DOM bar's corner; the DOM bar stays the
 *   keyboard and screen-reader copy. While the page is not live (a dialog's
 *   still picture, another tab) the layer copy is hidden and the DOM bar is
 *   the one that shows.
 * - **`band`** – no layer (Windows, `ERFANA_MENU_LAYER=0`), the layer could
 *   not draw the bar (`failed`, or no `shown` within {@link SHOW_TIMEOUT_MS}),
 *   or another bar already holds the window's one find layer: the bar sits in
 *   a band above the page, which moves down for it.
 *
 * A press on the layer copy comes back as `findAction` and runs here.
 *
 * A page that is DOM (`pageInDom`: the browser on the `<webview>` engine, engine
 * plan A7) needs no layer: the DOM bar is laid `over` the page, where it paints
 * above it, and the layer is never asked.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { create } from 'zustand'
import { FIND_LAYER_MAX_TEXT, type FindControl, type FindModel } from '../../../../shared/ipc/menu-layer-schema'
import { useLatestRef } from '../../hooks/useLatestRef'
import { menuLayerGateway } from '../../services/menuLayer/menuLayerGateway'
import { ensureMenuLayerStatus, useMenuLayerStatus } from '../../services/menuLayer/menuLayerStatus'
import { nativeViewGeometry } from '../../services/nativeViews/nativeViewGeometry'

/** Where the bar is drawn. */
export type FindPlace = 'over' | 'band'

/** Longest wait for the layer's `shown` after the first request before the bar falls back to its band. */
export const SHOW_TIMEOUT_MS = 800

/** The bar's state the layer copy mirrors. */
export type FindBarState = Omit<FindModel, 'revision'>

/** Options for {@link useFindLayer}. */
export interface UseFindLayerOptions {
  /** The DOM bar (`.search-bar`): the layer copy is drawn on its top-right corner. */
  readonly barRef: RefObject<HTMLElement | null>
  readonly state: FindBarState
  /** The page is drawn live now, so it covers the DOM bar. */
  readonly pageLive: boolean
  /** A press on `control` in the layer copy. */
  readonly onPress: (control: FindControl) => void
  /** The bar is open over a native page (default `true`); `false` asks the layer for nothing. */
  readonly enabled?: boolean
  /** The page is DOM (the `<webview>` engine): the DOM bar goes `over` it and the layer is never asked. */
  readonly pageInDom?: boolean
}

/** The window has one find layer: the bar that holds it (a `useId`), or `null`. */
const useFindLayerHolder = create<{ holder: string | null }>(() => ({ holder: null }))

/** Test seam: forget which bar holds the layer. */
export function resetFindLayerForTests(): void {
  useFindLayerHolder.setState({ holder: null })
}

interface Corner {
  readonly right: number
  readonly top: number
}

/**
 * Route the bar and keep the layer copy in step.
 *
 * @param options - {@link UseFindLayerOptions}
 * @returns Where the bar is drawn now
 */
export function useFindLayer({ barRef, state, pageLive, onPress, enabled: open = true, pageInDom = false }: UseFindLayerOptions): FindPlace {
  // Over a DOM page the layer has nothing to draw: every layer path below stays off.
  const enabled = open && !pageInDom
  const layerOn = useMenuLayerStatus(s => s.menu)
  const me = useId()
  // Free counts as held: the effect below claims it, so the bar never starts in a band it then leaves.
  const held = useFindLayerHolder(s => s.holder === null || s.holder === me)
  const [failed, setFailed] = useState(false)
  // A failure lasts for one open of the bar: the next open tries the layer again (state adjusted during render).
  if (!enabled && failed) setFailed(false)
  const [corner, setCorner] = useState<Corner | null>(null)
  const revision = useRef(0)
  const drawn = useRef(false)
  const shown = useRef(false)
  const onPressRef = useLatestRef(onPress)

  // Only a bar over a native page asks: a bar over DOM content starts nothing.
  useEffect(() => {
    if (enabled) ensureMenuLayerStatus()
  }, [enabled])

  // One bar per window draws in the layer; a second open bar keeps its band.
  const wanted = enabled && layerOn
  useEffect(() => {
    if (!wanted || !held) return
    useFindLayerHolder.setState(s => (s.holder === null ? { holder: me } : s))
    return () => useFindLayerHolder.setState(s => (s.holder === me ? { holder: null } : s))
  }, [wanted, held, me])

  const place: FindPlace = pageInDom || (layerOn && held && !failed) ? 'over' : 'band'
  const layered = enabled && place === 'over' && pageLive

  // Where the DOM bar is, measured before paint and whenever a native view or the window moves.
  useLayoutEffect(() => {
    if (!layered) return
    const measure = (): void => {
      const rect = barRef.current?.getBoundingClientRect()
      if (rect === undefined || rect.width <= 0 || rect.height <= 0) return
      setCorner(before => (before !== null && before.right === rect.right && before.top === rect.top ? before : { right: rect.right, top: rect.top }))
    }
    measure()
    const unsubscribe = nativeViewGeometry.subscribe(measure)
    window.addEventListener('resize', measure)
    return () => {
      unsubscribe()
      window.removeEventListener('resize', measure)
    }
  }, [layered, barRef])

  // The layer draws the bar while it is routed there, and nothing once it is not.
  const { text, selection, placeholder, count, canStep, focus } = state
  const [selectionStart, selectionEnd] = selection
  const toggles = JSON.stringify(state.toggles)
  useEffect(() => {
    if (!layered || corner === null) {
      if (drawn.current) {
        drawn.current = false
        shown.current = false
        menuLayerGateway.find({ model: null })
      }
      return
    }
    drawn.current = true
    revision.current += 1
    const cap = (offset: number): number => Math.min(Math.max(offset, 0), FIND_LAYER_MAX_TEXT)
    menuLayerGateway.find({
      model: {
        revision: revision.current,
        text: text.slice(0, FIND_LAYER_MAX_TEXT),
        selection: [cap(selectionStart), cap(selectionEnd)],
        placeholder: placeholder.slice(0, 60),
        toggles: JSON.parse(toggles) as FindModel['toggles'],
        count: count.slice(0, 40),
        canStep,
        focus
      },
      placement: corner,
      viewport: { width: window.innerWidth, height: window.innerHeight }
    })
  }, [layered, corner, text, selectionStart, selectionEnd, placeholder, toggles, count, canStep, focus])

  // No `shown` in time: the layer is not drawing, and a covered bar helps no one.
  const waiting = layered && corner !== null
  useEffect(() => {
    if (!waiting || shown.current) return
    const timer = window.setTimeout(() => {
      if (!shown.current) setFailed(true)
    }, SHOW_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [waiting])

  useEffect(
    () =>
      menuLayerGateway.onEvent(event => {
        // Only the bar that draws in the layer hears it.
        if (!drawn.current) return
        if (event.kind === 'find') {
          if (event.state === 'shown') shown.current = true
          else setFailed(true)
        } else if (event.kind === 'findAction') onPressRef.current(event.control)
      }),
    [onPressRef]
  )

  // Hide the layer copy when the bar unmounts.
  useEffect(
    () => () => {
      if (drawn.current) menuLayerGateway.find({ model: null })
    },
    []
  )

  return place
}
