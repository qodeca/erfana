// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * **New browser tab** – an icon tool after the last tab in each editor strip,
 * outside the `tablist` (spec 025, 025-FR-001). Mounted as the editor
 * dockview's `leftHeaderActionsComponent`.
 *
 * The look is #530's (UAT 1; design `2026-12-13-select-mode-uat` § The
 * new-browser-tab button, frames #newtab-rest / #newtab-hover / #newtab-focus):
 * a globe – the browser tab's own mark, so the button says what it opens –
 * with a small plus on its lower right. lucide has no globe-plus, so the two
 * are composed. Primary text colour, a 20px icon in a 32px target, icon only;
 * the name is its app tooltip, on hover and on keyboard focus, never a native
 * `title`.
 *
 * A browser tab needs a project (its profile lives in the project folder), so
 * the tool is shown only while one is open. The tooltip is the name alone:
 * Ctrl/Cmd+T opens a tab only from a browser tab's own focus today, and the
 * design names the key only where it acts.
 */
import { useRef } from 'react'
import type { IDockviewHeaderActionsProps } from 'dockview'
import { useProjectManagementContext } from '../../context/ProjectManagementContext'
import { NEW_BROWSER_TAB_TITLE, openBrowserTab } from '../../utils/openBrowserTab'
import { renderIcon } from '../../utils/iconRegistry'
import { AppTooltip } from '../Tooltip/AppTooltip'
import { tooltipProps } from '../Tooltip/tooltipProps'
import './BrowserTab.css'

/**
 * The editor strip's New browser tab tool.
 *
 * @param props - Dockview header-actions props
 * @returns The button, or nothing without a project
 */
export function NewBrowserTabButton(props: IDockviewHeaderActionsProps): JSX.Element | null {
  const { projectPath } = useProjectManagementContext()
  const buttonRef = useRef<HTMLButtonElement>(null)
  if (!projectPath) return null
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="erf-brw-newtab"
        aria-label={NEW_BROWSER_TAB_TITLE}
        {...tooltipProps(NEW_BROWSER_TAB_TITLE)}
        onClick={() => openBrowserTab(props.containerApi)}
      >
        {renderIcon('globe', { className: 'erf-brw-newtab__globe', strokeWidth: 2, 'aria-hidden': true })}
        <span className="erf-brw-newtab__badge" aria-hidden="true">
          {renderIcon('plus', { className: 'erf-brw-newtab__plus', strokeWidth: 2, 'aria-hidden': true })}
        </span>
      </button>
      <AppTooltip scope={buttonRef} />
    </>
  )
}
