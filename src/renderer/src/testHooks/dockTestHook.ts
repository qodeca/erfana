// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * E2E test hook: `window.__erfanaTest.dock(op)` – the editor area's dockview moves the `<webview>`
 * page host must survive without a re-attach (engine plan A3, the P-1 actions): open a browser tab,
 * activate a panel, move it into another panel's group, split it into a new group, maximise its group
 * and restore. Installed only when the launcher switched the test hooks on.
 */
import type { DockviewApi } from 'dockview'
import { openBrowserTab } from '../utils/openBrowserTab'
import { hooksEnabled, provideTestHook } from './testHookSurface'

export type DockTestOp =
  | { readonly kind: 'openBrowser' }
  | { readonly kind: 'activate'; readonly panelId: string }
  | { readonly kind: 'moveToGroupOf'; readonly panelId: string; readonly otherPanelId: string }
  | { readonly kind: 'split'; readonly panelId: string }
  | { readonly kind: 'maximize'; readonly panelId: string }
  | { readonly kind: 'restore' }
  | { readonly kind: 'groups' }
  | { readonly kind: 'active' }

/** Run `op` on `api`: the new or active panel's id, the group count, `true`, or `null` when a panel is unknown. */
export function runDockOp(api: DockviewApi, op: DockTestOp): string | number | boolean | null {
  if (op.kind === 'openBrowser') return openBrowserTab(api)?.id ?? null
  if (op.kind === 'restore') {
    api.exitMaximizedGroup()
    return true
  }
  if (op.kind === 'groups') return api.groups.length
  if (op.kind === 'active') return api.activePanel?.id ?? null
  const panel = api.getPanel(op.panelId)
  if (panel === undefined) return null
  if (op.kind === 'activate') panel.api.setActive()
  else if (op.kind === 'split') panel.api.moveTo({ group: panel.group, position: 'right' })
  else if (op.kind === 'maximize') api.maximizeGroup(panel)
  else {
    const other = api.getPanel(op.otherPanelId)
    if (other === undefined) return null
    panel.api.moveTo({ group: other.group })
  }
  return true
}

/** Install the hook for the editor area's `api`. A no-op unless the hooks are on. */
export function installDockTestHook(api: DockviewApi): void {
  if (!hooksEnabled()) return
  provideTestHook('dock', (op) => runDockOp(api, op))
}
