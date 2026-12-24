// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A panel surface that must paint above a `<webview>` page (engine plan A7, `03-app-migration.md` § 4.4
 * "Panel overlays: portal above the host layer").
 *
 * On the `<webview>` engine every page sits in the body-level page host (`pageHost/pageHostLayer.ts`), a
 * fixed layer after the app root. A surface drawn inside the panel – the find bar, the address
 * suggestions – is under that layer wherever the two cross, whatever its own `z-index`: the app root's
 * subtree comes first in the document. Measured with `document.elementFromPoint` on Erfana's own engine:
 * every point of the in-panel find bar over the page answered the page.
 *
 * So on that engine {@link OverPage} leaves a zero-paint marker where the surface was, filling the
 * surface's containing block, and draws the surface in `#portal-root` inside a fixed frame laid on the
 * marker's rect each frame. The surface's own `position: absolute` offsets then resolve against the
 * frame exactly as they did against the block, so it lands where it always did, now above the page. The
 * frame takes no pointer; the surface does. React events still bubble through the panel (a portal keeps
 * the React tree), and the panel already treats focus in `#portal-root` as its own.
 *
 * On the native-view engine the children render in place, unchanged.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { browserPageInDom } from '../../../services/browser/pageHost/pagesInDom'
import './OverPage.css'

/** Where the frame is: the marker's rect in the window, or `null` while the marker is not laid out (a hidden tab). */
type FrameRect = { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | null

/** Props for {@link OverPage}. */
export interface OverPageProps {
  /** Extra class names on the frame, for rules written against the surface's old parent. */
  readonly frameClassName?: string
  readonly children: ReactNode
  /** The tab whose page the surface is over; a tab a page opened is a native view, so its surfaces stay in place. */
  readonly tabId: string | null
  /** Test seam: whether the tab's page is DOM. */
  readonly pageInDom?: (tabId: string | null) => boolean
}

const sameRect = (a: FrameRect, b: FrameRect): boolean =>
  a === b || (a !== null && b !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height)

/** The marker's rect, or `null` while it has no layout box. */
function measure(marker: HTMLElement): FrameRect {
  if (marker.getClientRects().length === 0) return null
  const r = marker.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/**
 * Draws `children` above a `<webview>` page on that engine, in place elsewhere.
 *
 * @param props - {@link OverPageProps}
 * @returns The children, in place or through the portal
 */
export function OverPage({ frameClassName, children, tabId, pageInDom = browserPageInDom }: OverPageProps): JSX.Element {
  const inDom = pageInDom(tabId)
  const markerRef = useRef<HTMLSpanElement>(null)
  // `undefined` until the first measure. Not hidden then: the surface's own mount effects (the find bar focuses
  // its field) run before this measure lands, and a `visibility: hidden` field cannot take focus. The measure is
  // a layout effect, so the unplaced frame is never painted.
  const [rect, setRect] = useState<FrameRect | undefined>(undefined)

  // Follows the marker every frame: a sash drag, a split or a window resize moves it without resizing it,
  // and the page host itself follows the layout per frame.
  useLayoutEffect(() => {
    if (!inDom) return
    const marker = markerRef.current
    if (marker === null) return
    let frame = 0
    const follow = (): void => {
      const next = measure(marker)
      setRect((before) => (before !== undefined && sameRect(before, next) ? before : next))
      frame = window.requestAnimationFrame(follow)
    }
    follow()
    return () => window.cancelAnimationFrame(frame)
  }, [inDom])

  if (!inDom) return <>{children}</>
  const portalRoot = document.getElementById('portal-root')
  const frame = (
    <div
      className={`erf-brw-over-page${frameClassName === undefined ? '' : ` ${frameClassName}`}`}
      data-over-page="true"
      style={rect === undefined ? undefined : rect === null ? { visibility: 'hidden' } : { left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    >
      {children}
    </div>
  )
  return (
    <>
      <span ref={markerRef} className="erf-brw-over-page__marker" aria-hidden="true" />
      {portalRoot === null ? frame : createPortal(frame, portalRoot)}
    </>
  )
}
