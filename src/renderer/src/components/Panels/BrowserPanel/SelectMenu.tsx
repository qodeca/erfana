// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's Select menu (#509; spec 025, 025-FR-030; plan D7, D8, D12,
 * D31, D34): the shared {@link ContextMenu} – the Menu card's look and keys,
 * arrows, Home/End, Enter, Esc and type-ahead – for the element the user
 * confirmed in Select mode. It has no header (#530): its accessible name is
 * the element's label ("button.cta, 120 by 40"), never page text
 * (025-FR-036). Its items come from the one Select-menu builder every tab uses
 * (`selectMenuItems.ts`): the comment item when the page can take one
 * (slice 13 – until then none), a separator, then the `browser` prompt
 * area's templates in their order, with their icons: Explain, Ask, Change,
 * Prompt.
 *
 * - **`onChosen`, never the close path** (plan D7, D8): an item's action
 *   runs and the menu neither closes itself nor moves focus. Ask, Change
 *   and Prompt tell main `pickSurface` inside the action, so the dialog
 *   replaces the menu on the same capture (#498 cannot recur). Explain sends
 *   from here: the menu stays mounted and looks exactly as it did – no greyed
 *   items, no "Sending" line (owner, UAT U16) – while a second choice, Esc,
 *   Tab and a click outside are silently ignored until the send ends; a
 *   failure leaves it open with focus still on Explain (plan D31).
 * - **Esc, Tab or a click outside** close it without sending (`onClose`);
 *   focus goes back to the page with the same element outlined (QG-4b M5).
 * - **Up and Down** move between the items – a held capture is never refined
 *   (plan D34).
 *
 * On macOS and Linux it is drawn in the menu layer, over the live page view,
 * which stays on screen – paused by the pick's freeze, not replaced by a
 * picture (ADR 0011, amended; #530 D14). Only where the layer is not used
 * (Windows, `ERFANA_MENU_LAYER=0`, a layer that is not ready) does it fall
 * back to the DOM in the portal root as an occluder, with the page's still
 * image in its place (ADR 0011 decision 3). The Menu card's Exceptions row:
 * its opener is a page element in a native view, so there is no
 * `aria-expanded` button.
 */
import { useMemo } from 'react'
import type { DismissReason } from '../../../../../shared/ipc/menu-layer-schema'
import { getPromptsForArea } from '../../../prompts/registry'
import type { PickSummary } from '../../../stores/useBrowserPickStore'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { promptMenuItems, selectMenuItems, type SelectMenuComment } from '../../Comments/overlay/selectMenuItems'
import type { SendAction } from './browserSend'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { spokenSize } from './pickRow.logic'

/** The prompt area whose templates are the menu's items. */
export const SELECT_MENU_PROMPT_AREA = 'browser'

const ACTIONS: ReadonlySet<string> = new Set<SendAction>(['explain', 'ask', 'change', 'prompt'])

/**
 * The element as the menu's name says it: "{name}, {size}".
 *
 * @param summary - The held capture's summary
 * @returns e.g. "button.cta, 120 × 40"
 */
export function selectMenuLabel(summary: Pick<PickSummary, 'name' | 'size' | 'selection'>): string {
  return summary.selection === undefined ? `${summary.name}, ${summary.size}` : selectionName(summary.selection)
}

/** Longest stretch of selected text a name quotes, in characters. */
export const SELECTION_NAME_MAX = 60

/**
 * The selected text as the menu and the dialog's context box name it, when the pick was for a selection (#530
 * "Click and selection"): "Selected text “Dark mode”", the text on one line and cut to {@link SELECTION_NAME_MAX}.
 */
export function selectionName(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const chars = [...line]
  const shown = chars.length > SELECTION_NAME_MAX ? `${chars.slice(0, SELECTION_NAME_MAX).join('').trimEnd()}…` : line
  return `Selected text “${shown}”`
}

/** One of the menu's prompt actions, as its template names and draws it. */
export interface SelectMenuAction {
  readonly action: SendAction
  readonly label: string
  readonly icon: string
}

/** The `browser` templates as the menu's actions, in template order. */
export function selectMenuActions(): ReadonlyArray<SelectMenuAction> {
  return getPromptsForArea(SELECT_MENU_PROMPT_AREA)
    .map(prompt => ({ action: prompt.id.replace(/^browser-/, ''), label: prompt.label, icon: prompt.icon }))
    .filter((entry): entry is SelectMenuAction => ACTIONS.has(entry.action))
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
  /** Esc, Tab or a click outside: close without sending. The menu layer says why; the DOM menu does not. */
  readonly onClose: (reason?: DismissReason) => void
  /**
   * The comment item: `null` (the default) – none, the page is not a project
   * `file://` page; `unavailable` – greyed out with no reason; `enabled` – opens
   * the comment window (`PickSurface.menuCommentOf`, #530 slice 13).
   */
  readonly comment?: SelectMenuComment
}

/** Nothing to do once an item is chosen: the action already opened the dialog or started the send (plan D8). */
const chosen = (): void => undefined

/**
 * Renders the menu.
 *
 * @param props - {@link SelectMenuProps}
 * @returns The menu
 */
export function SelectMenu({ summary, busy, x, y, onChoose, onClose, comment = null }: SelectMenuProps): JSX.Element {
  const label = selectMenuLabel(summary)
  const items = useMemo<ContextMenuItem[]>(() => {
    const prompts = promptMenuItems(
      selectMenuActions().map(({ action, label: name, icon }) => ({
        label: name,
        iconName: icon,
        // UAT U16 (owner, 2026-12-16): the menu stays static while a send runs – no greyed items, no
        // "Sending" line. A second choice is still ignored until the send ends.
        action: () => {
          if (busy === null) onChoose(action)
        },
        testId: `${BROWSER_TEST_IDS.SELECT_MENU}-${action}`
      }))
    )
    // The comment item keeps its look too, and is as silent as the prompts while a send runs.
    const quietComment: SelectMenuComment =
      comment?.state === 'enabled'
        ? {
            state: 'enabled',
            open: () => {
              if (busy === null) comment.open()
            }
          }
        : comment
    return selectMenuItems({ comment: quietComment, prompts })
  }, [busy, onChoose, comment])
  return (
    <ContextMenu
      x={x}
      y={y}
      items={items}
      // Said as "120 by 40", not "120 times 40" (QG-8 UX-07).
      ariaLabel={spokenSize(label)}
      onClose={onClose}
      onChosen={chosen}
      dismissible={busy === null}
      className="erf-brw-select-surface"
      containerTestId={BROWSER_TEST_IDS.SELECT_MENU}
    />
  )
}
