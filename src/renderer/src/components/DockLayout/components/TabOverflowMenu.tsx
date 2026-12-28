// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The list of tabs that do not fit, as Erfana's shared menu (DT-031).
 *
 * Dockview draws the button at the end of the tab strip and, on a click, a list
 * of its own: tab tiles at the pointer, over the button. Dockview has no option
 * for another list, so the click is taken before it gets there and the shared
 * `ContextMenu` opens under the button instead.
 */
import { useEffect, useState } from 'react'
import { Home } from 'lucide-react'
import type { IDockviewPanel } from 'dockview'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { menuIconFields } from '../../ContextMenu/menuIcons'
import { useOpenerPress } from '../../ContextMenu/useOpenerPress'
import { tabLabel } from '../../Panels/BrowserPanel/browserPanel.logic'
import { WELCOME_PANEL_ID } from '../../../constants/panels'
import { useLatestRef } from '../../../hooks/useLatestRef'
import { useBrowserTabStore } from '../../../stores/useBrowserTabStore'
import { useProjectStore } from '../../../stores/useProjectStore'
import { isBrowserPanelId } from '../../../utils/openBrowserTab'
import { isTabInView, revealTab, TAB_OVERFLOW_BUTTON, TAB_STRIP, tabsOf } from '../tabStrip'
import './TabOverflowMenu.css'

/** The dockview component of the source code tab, which has the same name as the file's preview tab. */
const SOURCE_COMPONENT = 'editor'

/** What the tab shows: its icon and its name. */
function tabFace(panel: IDockviewPanel): Pick<ContextMenuItem, 'label' | 'icon' | 'iconName'> {
  if (panel.id === WELCOME_PANEL_ID) return { label: 'Home', icon: <Home size={14} aria-hidden="true" /> }
  if (isBrowserPanelId(panel.id)) {
    const { tabByPanel, byTab } = useBrowserTabStore.getState()
    const tabId = tabByPanel.get(panel.id)
    const state = tabId === undefined ? null : (byTab.get(tabId)?.state ?? null)
    return { label: tabLabel(state), ...menuIconFields('globe') }
  }
  const icon = panel.view.contentComponent === SOURCE_COMPONENT ? 'file-code' : 'file-text'
  return { label: panel.title ?? '', ...menuIconFields(icon) }
}

/** One item for each tab that is not whole in view, in the order of the strip. */
function hiddenTabItems(strip: Element): ContextMenuItem[] {
  const panels = useProjectStore.getState().dockviewApi?.panels ?? []
  return tabsOf(strip).flatMap((tab, index) => {
    const panel = panels[index]
    if (!panel || isTabInView(strip, tab)) return []
    return [
      {
        ...tabFace(panel),
        // Only while the user has scrolled the active tab away
        ...(panel.api.isActive ? { checked: true, checkKind: 'radio' as const, radioMark: 'check' as const } : {}),
        action: () => {
          revealTab(strip, tab)
          panel.api.setActive()
        }
      }
    ]
  })
}

/** Props for {@link TabOverflowMenu}. */
interface TabOverflowMenuProps {
  /** The element dockview is rendered in */
  readonly areaRef: React.RefObject<HTMLElement>
}

/**
 * Opens the shared menu from dockview's button for hidden tabs.
 *
 * @param props - {@link TabOverflowMenuProps}
 * @returns The menu while it is open
 */
export function TabOverflowMenu({ areaRef }: TabOverflowMenuProps): JSX.Element | null {
  const [menu, setMenu] = useState<{ button: HTMLElement; items: ContextMenuItem[] } | null>(null)
  const isOpenRef = useLatestRef(menu !== null)
  const opener = useOpenerPress(menu !== null)

  useEffect(() => {
    const area = areaRef.current
    if (!area) return undefined
    const buttonOf = (event: Event): HTMLElement | null =>
      event.target instanceof Element ? event.target.closest<HTMLElement>(TAB_OVERFLOW_BUTTON) : null

    const onPointerDown = (event: PointerEvent): void => {
      if (buttonOf(event)) opener.onPointerDown(event)
    }
    const onPointerUp = (event: PointerEvent): void => {
      if (buttonOf(event)) opener.onPointerUp()
    }
    const onClick = (event: MouseEvent): void => {
      const button = buttonOf(event)
      if (!button) return
      event.stopPropagation() // dockview's own list stays closed
      const closes = opener.clickCloses()
      if (isOpenRef.current) {
        setMenu(null)
        return
      }
      const strip = area.querySelector(TAB_STRIP)
      const items = closes || !strip ? [] : hiddenTabItems(strip)
      if (items.length === 0) return
      button.tabIndex = -1 // so that Escape can give the focus back to it
      setMenu({ button, items })
    }
    // Capture: before dockview's listener on the button itself.
    area.addEventListener('pointerdown', onPointerDown, true)
    area.addEventListener('pointerup', onPointerUp, true)
    area.addEventListener('pointercancel', opener.onPointerCancel, true)
    area.addEventListener('click', onClick, true)
    return () => {
      area.removeEventListener('pointerdown', onPointerDown, true)
      area.removeEventListener('pointerup', onPointerUp, true)
      area.removeEventListener('pointercancel', opener.onPointerCancel, true)
      area.removeEventListener('click', onClick, true)
    }
  }, [areaRef, isOpenRef, opener])

  if (menu === null) return null
  return (
    <ContextMenu
      anchorElement={menu.button}
      items={menu.items}
      onClose={(reason) => {
        opener.menuClosed(reason)
        setMenu(null)
      }}
      ariaLabel="Hidden tabs"
      className="tab-overflow-menu"
    />
  )
}
