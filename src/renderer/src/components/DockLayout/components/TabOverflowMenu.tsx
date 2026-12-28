// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The list of tabs that do not fit, as Erfana's shared menu (DT-031).
 *
 * Dockview draws the button at the end of the tab strip and, on a click, a list
 * of its own: tab tiles at the pointer, over the button. Dockview has no option
 * for another list, so the click is taken before it gets there and the shared
 * `ContextMenu` opens under the button instead. The button is a plain `<div>`,
 * so what makes it a menu button – its role, name, tab stop and keys – is added
 * here each time dockview makes one.
 */
import { useEffect, useState } from 'react'
import { Home } from 'lucide-react'
import type { IDockviewPanel } from 'dockview'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { menuIconFields } from '../../ContextMenu/menuIcons'
import { useOpenerPress } from '../../ContextMenu/useOpenerPress'
import { tabLabel } from '../../Panels/BrowserPanel/browserPanel.logic'
import { WELCOME_PANEL_ID } from '../../../constants/panels'
import { useProjectManagementContextSafe } from '../../../context/ProjectManagementContext'
import { useLatestRef } from '../../../hooks/useLatestRef'
import { useBrowserTabStore } from '../../../stores/useBrowserTabStore'
import { useProjectStore } from '../../../stores/useProjectStore'
import { getDirname, getDisplayRelativePath, isPathInside } from '../../../utils/fileUtils'
import { isBrowserPanelId } from '../../../utils/openBrowserTab'
import { isTabInView, revealTab, TAB_OVERFLOW_BUTTON, TAB_STRIP, tabsOf } from '../tabStrip'
import './TabOverflowMenu.css'

/** The dockview component of the source code tab, which has the same name as the file's preview tab. */
const SOURCE_COMPONENT = 'editor'

/** The part of dockview's header it puts the button for hidden tabs in. */
const HEADER_ACTIONS = '.dv-right-actions-container'

/** The name of the button and of its menu. */
const HIDDEN_TABS = 'Hidden tabs'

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

/** The folder of the tab's file: from the project's root, whole for a file outside it, `''` in the root itself. */
function folderOf(panel: IDockviewPanel, projectPath: string | null): string {
  const filePath: unknown = panel.params?.filePath
  if (typeof filePath !== 'string') return ''
  const isInProject = projectPath !== null && isPathInside(projectPath, filePath)
  return getDirname(isInProject ? getDisplayRelativePath(filePath, projectPath) : filePath)
}

/** One item for each tab that is not whole in view, in the order of the strip. Items that look the same name their folder. */
function hiddenTabItems(strip: Element, projectPath: string | null): ContextMenuItem[] {
  const panels = useProjectStore.getState().dockviewApi?.panels ?? []
  const hidden = tabsOf(strip).flatMap((tab, index) => {
    const panel = panels[index]
    return !panel || isTabInView(strip, tab) ? [] : [{ tab, panel, face: tabFace(panel) }]
  })
  return hidden.map(({ tab, panel, face }) => {
    const hasTwin = hidden.some(
      (other) => other.panel !== panel && other.face.label === face.label && other.face.iconName === face.iconName
    )
    const folder = hasTwin ? folderOf(panel, projectPath) : ''
    return {
      ...face,
      label: folder === '' ? face.label : `${face.label} – ${folder}`,
      // Only while the user has scrolled the active tab away
      ...(panel.api.isActive ? { checked: true, checkKind: 'radio' as const, radioMark: 'check' as const } : {}),
      action: () => {
        revealTab(strip, tab)
        panel.api.setActive()
      }
    }
  })
}

/** Makes dockview's `<div>` a menu button for the keyboard. */
function dressButton(button: HTMLElement): void {
  button.tabIndex = 0
  button.setAttribute('role', 'button')
  button.setAttribute('aria-label', HIDDEN_TABS)
  button.setAttribute('aria-haspopup', 'menu')
  // An open menu's button keeps its "true"
  if (!button.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', 'false')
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
  const projectPathRef = useLatestRef(useProjectManagementContextSafe()?.projectPath ?? null)
  const opener = useOpenerPress(menu !== null)

  useEffect(() => {
    // Dockview makes its header in its own effect; a child's effects run first, so it is here.
    const actions = areaRef.current?.querySelector(HEADER_ACTIONS)
    if (!actions) return undefined
    const dress = (): void => actions.querySelectorAll<HTMLElement>(TAB_OVERFLOW_BUTTON).forEach(dressButton)
    dress()
    // Dockview makes a new button each time tabs stop fitting
    const buttons = new MutationObserver(dress)
    buttons.observe(actions, { childList: true })
    return () => buttons.disconnect()
  }, [areaRef])

  const openButton = menu?.button
  useEffect(() => {
    openButton?.setAttribute('aria-expanded', 'true')
    return () => openButton?.setAttribute('aria-expanded', 'false')
  }, [openButton])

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
    const toggle = (button: HTMLElement, closes: boolean): void => {
      if (isOpenRef.current) {
        setMenu(null)
        return
      }
      const strip = area.querySelector(TAB_STRIP)
      const items = closes || !strip ? [] : hiddenTabItems(strip, projectPathRef.current)
      if (items.length > 0) setMenu({ button, items })
    }
    const onClick = (event: MouseEvent): void => {
      const button = buttonOf(event)
      if (!button) return
      event.stopPropagation() // dockview's own list stays closed
      toggle(button, opener.clickCloses())
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const button = buttonOf(event)
      if (!button || (event.key !== 'Enter' && event.key !== ' ')) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault() // a Space would scroll
      event.stopPropagation()
      if (event.repeat) return
      opener.keyPressed()
      toggle(button, false)
    }
    // Capture: before dockview's listener on the button itself.
    area.addEventListener('pointerdown', onPointerDown, true)
    area.addEventListener('pointerup', onPointerUp, true)
    area.addEventListener('pointercancel', opener.onPointerCancel, true)
    area.addEventListener('click', onClick, true)
    area.addEventListener('keydown', onKeyDown, true)
    return () => {
      area.removeEventListener('pointerdown', onPointerDown, true)
      area.removeEventListener('pointerup', onPointerUp, true)
      area.removeEventListener('pointercancel', opener.onPointerCancel, true)
      area.removeEventListener('click', onClick, true)
      area.removeEventListener('keydown', onKeyDown, true)
    }
  }, [areaRef, isOpenRef, projectPathRef, opener])

  if (menu === null) return null
  return (
    <ContextMenu
      anchorElement={menu.button}
      items={menu.items}
      onClose={(reason) => {
        opener.menuClosed(reason)
        setMenu(null)
      }}
      ariaLabel={HIDDEN_TABS}
      className="tab-overflow-menu"
    />
  )
}
