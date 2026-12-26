// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The shared menu (issue #90, Menu card – decided), routed to the host that
 * can draw it where it lands (#530 plan slice 12 step 7, T22, QG A3):
 *
 * - **DOM host** (`DomMenuHost.tsx`) – the menu in the main window's DOM.
 *   Where it crosses a live page (a native view, which paints over all DOM),
 *   its rect occluder swaps that page for its still picture (slice 3).
 * - **Layer host** (`LayerMenuHost.tsx`) – the menu drawn in the window's
 *   menu layer, ABOVE the live page, which stays on screen and live (design
 *   D14). Nothing in the DOM, no occluder.
 *
 * The host is chosen BEFORE anything is visible: when the layer is ready and
 * a native view is on screen, a hidden measure pass (`visibility: hidden`, no
 * occluder, no focus) lays the menu out; the shared placement
 * (`menuPlacement.ts`) gives its rect; a rect that crosses a native view goes
 * to the layer, any other to the DOM. With no layer or no native view the
 * DOM host renders at once, as before. A layer that cannot draw the menu
 * hands it back to the DOM host.
 *
 * The keyboard contract is `MenuList`'s, the same for both hosts. Opening it
 * from the keyboard (Shift+F10, the Menu key) is the trigger's job; see
 * `contextMenuKey.ts`.
 *
 * @example
 * ```tsx
 * {menu && (
 *   <ContextMenu
 *     x={menu.x}
 *     y={menu.y}
 *     items={[
 *       { label: 'Rename', action: rename },
 *       { label: 'Delete', action: remove, danger: true }
 *     ]}
 *     onClose={() => setMenu(null)}
 *   />
 * )}
 * ```
 */
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useLatestRef } from '../../hooks/useLatestRef'
import { createPortal } from 'react-dom'
import { placeMenu } from '../../../../shared/menuLayer/menuPlacement'
import type { ContextMenuProps } from './contextMenuTypes'
import { DomMenuHost } from './DomMenuHost'
import { LayerMenuHost, menuAnchor } from './LayerMenuHost'
import { MenuList } from './MenuList'
import { useMenuHostSources } from './MenuHostContext'
import './ContextMenu.css'

export type { ContextMenuItem, ContextMenuProps } from './contextMenuTypes'
export { TYPEAHEAD_RESET_MS } from './MenuList'

/** Where the menu is drawn. */
type MenuRoute = 'measure' | 'dom' | 'layer'

const NO_ACTION = (): void => undefined

/**
 * The hidden measure pass: the menu laid out at its real size, invisible, out
 * of the accessibility tree, taking no focus and registering no occluder.
 */
function MenuMeasure({ props, onMeasured }: { props: ContextMenuProps; onMeasured: (width: number, height: number) => void }): JSX.Element | null {
  const ref = useRef<HTMLDivElement | null>(null)
  const attach = useCallback((element: HTMLDivElement | null) => void (ref.current = element), [])
  const portalRoot = document.getElementById('portal-root')
  const report = useLatestRef(onMeasured)
  // Once, after the first layout: the answer routes the menu and this pass unmounts.
  useLayoutEffect(() => {
    const menu = ref.current
    if (menu === null) return
    const { width, height } = menu.getBoundingClientRect()
    report.current(width, height)
  }, [report])
  if (!portalRoot) return null
  return createPortal(
    <MenuList
      items={props.items}
      ariaLabel={props.ariaLabel}
      initialFocus="none"
      onActivate={NO_ACTION}
      onTab={NO_ACTION}
      takeFocus={false}
      ariaHidden
      menuRef={attach}
      containerTestId={`${props.containerTestId ?? 'context-menu'}-measure`}
      className={props.className}
      style={{ position: 'fixed', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none' }}
    />,
    portalRoot
  )
}

/**
 * Renders the menu in the host that can draw it.
 *
 * @param props - Anchor, items and close callback
 * @returns The chosen host
 */
export function ContextMenu(props: ContextMenuProps): JSX.Element | null {
  const sources = useMenuHostSources()
  // Decided once, at open: a menu does not hop between hosts while it is open (only a failed layer hands it back).
  const [route, setRoute] = useState<MenuRoute>(() => (sources.layerReady() && sources.nativeViewsShown() ? 'measure' : 'dom'))
  const measured = (width: number, height: number): void => {
    const rect = placeMenu(menuAnchor(props), { width, height }, { width: window.innerWidth, height: window.innerHeight })
    setRoute(width > 0 && height > 0 && sources.crossesNativeView(rect) ? 'layer' : 'dom')
  }

  if (route === 'measure') return <MenuMeasure props={props} onMeasured={measured} />
  if (route === 'layer') return <LayerMenuHost {...props} onFallback={() => setRoute('dom')} />
  return <DomMenuHost {...props} />
}
