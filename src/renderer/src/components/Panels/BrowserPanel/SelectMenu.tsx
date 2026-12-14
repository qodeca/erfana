// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's Select menu (#509; spec 025, 025-FR-030; plan D7, D8, D12,
 * D31, D34): the shared {@link ContextMenu} – the Menu card's look and keys,
 * arrows, Home/End, Enter, Esc and type-ahead – for the element the user
 * confirmed in Select mode. Its header and accessible name are the element's
 * label ("button.cta, 120 × 40"), never page text (025-FR-036). Its items are
 * the `browser` prompt area's templates in their order: Explain, Ask…,
 * Change…, Prompt….
 *
 * - **`onChosen`, never the close path** (plan D7, D8): an item's action
 *   runs and the menu neither closes itself nor moves focus. Ask…, Change…
 *   and Prompt… tell main `pickSurface` inside the action, so the dialog
 *   replaces the menu on the same capture (#498 cannot recur). Explain sends
 *   from here: the menu stays mounted, its items `aria-disabled` and Esc,
 *   Tab and a click outside ignored until the send ends; a failure re-enables
 *   it with focus still on Explain (plan D31).
 * - **Esc, Tab or a click outside** close it without sending (`onClose`);
 *   focus goes back to the page with the same element outlined (QG-4b M5).
 * - **Up and Down** move between the items – a held capture is never refined
 *   (plan D34).
 *
 * It draws over the page's still image in the portal root and registers as an
 * occluder (ContextMenu does), so the native page is off screen while it is
 * open (ADR 0011 decision 3; the Menu card's Exceptions row: its opener is a
 * page element in a native view, so there is no `aria-expanded` button).
 */
import { useMemo } from 'react'
import { getPromptsForArea } from '../../../prompts/registry'
import type { PickSummary } from '../../../stores/useBrowserPickStore'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import type { SendAction } from './browserSend'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { spokenSize } from './pickRow.logic'

/** The prompt area whose templates are the menu's items. */
export const SELECT_MENU_PROMPT_AREA = 'browser'

const ACTIONS: ReadonlySet<string> = new Set<SendAction>(['explain', 'ask', 'change', 'prompt'])

/** The menu's word on the item whose send is running. */
export const SENDING_REASON = 'Sending…'

/**
 * The element as the menu's header and name say it: "{name}, {size}".
 *
 * @param summary - The held capture's summary
 * @returns e.g. "button.cta, 120 × 40"
 */
export function selectMenuLabel(summary: Pick<PickSummary, 'name' | 'size'>): string {
  return `${summary.name}, ${summary.size}`
}

/** The `browser` templates as the menu's actions, in template order. */
export function selectMenuActions(): ReadonlyArray<{ readonly action: SendAction; readonly label: string }> {
  return getPromptsForArea(SELECT_MENU_PROMPT_AREA)
    .map(prompt => ({ action: prompt.id.replace(/^browser-/, ''), label: prompt.label }))
    .filter((entry): entry is { action: SendAction; label: string } => ACTIONS.has(entry.action))
}

/** Props for {@link SelectMenu}. */
export interface SelectMenuProps {
  readonly summary: PickSummary
  /** The action whose send is running, or `null`. */
  readonly busy: SendAction | null
  /** Where the menu opens, in window px (the click point, or the outline's corner for a key confirm). */
  readonly x: number
  readonly y: number
  /** An item was chosen: Explain sends, the others open the dialog (`useBrowserPick.choose`). */
  readonly onChoose: (action: SendAction) => void
  /** Esc, Tab or a click outside: close without sending. */
  readonly onClose: () => void
}

/** Nothing to do once an item is chosen: the action already opened the dialog or started the send (plan D8). */
const chosen = (): void => undefined

/**
 * Renders the menu.
 *
 * @param props - {@link SelectMenuProps}
 * @returns The menu
 */
export function SelectMenu({ summary, busy, x, y, onChoose, onClose }: SelectMenuProps): JSX.Element {
  const label = selectMenuLabel(summary)
  const items = useMemo<ContextMenuItem[]>(
    () =>
      selectMenuActions().map(({ action, label: name }) => ({
        label: name,
        action: () => onChoose(action),
        testId: `${BROWSER_TEST_IDS.SELECT_MENU}-${action}`,
        ...(busy === null ? {} : { disabled: true }),
        ...(busy === action ? { reason: SENDING_REASON } : {})
      })),
    [busy, onChoose]
  )
  return (
    <ContextMenu
      x={x}
      y={y}
      items={items}
      header={label}
      // Said as "120 by 40", not "120 times 40" (QG-8 UX-07); the header shows the ×.
      ariaLabel={spokenSize(label)}
      onClose={onClose}
      onChosen={chosen}
      dismissible={busy === null}
      className="erf-brw-select-surface"
      containerTestId={BROWSER_TEST_IDS.SELECT_MENU}
    />
  )
}
