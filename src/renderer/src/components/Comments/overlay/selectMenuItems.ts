// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Select menu's items, in the one order every tab shows them (#530 § The
 * shared Select menu, § Rules – Menus; plan slice 5, T21):
 *
 * 1. **Open thread** (`message-square-text`) – only when the picked words
 *    already carry a comment (Markdown and HTML preview);
 * 2. **Add comment** (`message-square-plus`) – the one comment item, also with
 *    a text selection, where it comments on the selection (T14);
 * 3. a separator, when either of the two is there;
 * 4. the prompt items – Explain, Ask, Change, Prompt, then the tab's own
 *    (Visualize) – as the tab built them from its templates, through
 *    {@link promptMenuItems}, so each carries its icon's name and draws with
 *    its icon in the menu layer too (QG-6 M1).
 *
 * Add comment that cannot be saved for the picked element (frontmatter, no
 * target, a script-made element that is not in the file, comments unavailable)
 * stays in its slot, greyed out (`aria-disabled`, still an arrow stop, does
 * nothing) **with no reason line** – the owner's rule of 2026-12-14 for all
 * three tabs. A screen reader still says the item is dimmed.
 *
 * deviates: docs/design-system/system/components/menu/index.html – Select menu
 * Add comment unavailable: greyed out without a reason line (owner, 2026-12-14).
 *
 * @module components/Comments/overlay/selectMenuItems
 */
import { TEST_IDS } from '../../../constants/testids'
import type { ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { menuIconFields } from '../../ContextMenu/menuIcons'
import { MD_SURFACE_COPY } from '../commentCopyWords'
import { MARKDOWN_SELECT_WORDS } from '../selectModeWords'

/**
 * What the Select menu offers for a comment on the picked element:
 * `enabled` (with what it opens), `unavailable` (greyed out, no reason line),
 * or `null` – no comment item at all (the browser on a page outside the project).
 */
export type SelectMenuComment =
  | { readonly state: 'enabled'; readonly open: () => void }
  | { readonly state: 'unavailable' }
  | null

/** The comment half of the Select menu. */
export interface SelectMenuCommentInput {
  readonly comment: SelectMenuComment
  /** The picked words already carry a comment: "Open thread" leads and runs this. */
  readonly openThread?: () => void
}

/** The whole Select menu: the comment half and the tab's prompt items. */
export interface SelectMenuInput extends SelectMenuCommentInput {
  /** The prompt items in template order, the tab's own last. */
  readonly prompts: readonly ContextMenuItem[]
}

/** A greyed-out item never runs: ContextMenu skips a disabled item's action. */
const NO_ACTION = (): void => {}

/** One prompt item as a tab builds it: everything but the icon, which it names by its registry name (a template's `icon`). */
export type PromptMenuEntry = Omit<ContextMenuItem, 'icon' | 'iconName'> & { readonly iconName: string }

/**
 * The Select menu's prompt items, each with its icon drawn and, for a name
 * the menu layer knows, its `iconName` – the one builder the browser, the
 * Markdown preview and the HTML preview use (QG-6 M1), so no tab's items lose
 * their icons in the layer.
 *
 * @param entries - The prompt items in template order, the tab's own last
 * @returns The items, ready for {@link selectMenuItems} or {@link joinSelectMenu}
 */
export function promptMenuItems(entries: readonly PromptMenuEntry[]): ContextMenuItem[] {
  return entries.map(({ iconName, ...item }) => ({ ...item, ...menuIconFields(iconName) }))
}

/**
 * Open thread and Add comment, in that order, each only when it applies.
 *
 * @param input - {@link SelectMenuCommentInput}
 * @returns Zero, one or two items; never a separator.
 */
export function selectMenuCommentItems(input: SelectMenuCommentInput): ContextMenuItem[] {
  const items: ContextMenuItem[] = []
  if (input.openThread !== undefined) {
    items.push({
      label: MARKDOWN_SELECT_WORDS.openThread,
      ...menuIconFields('message-square-text'),
      action: input.openThread,
      testId: TEST_IDS.COMMENT_MENU_OPEN_THREAD
    })
  }
  const { comment } = input
  if (comment !== null) {
    const enabled = comment.state === 'enabled'
    items.push({
      label: MD_SURFACE_COPY.addComment,
      ...menuIconFields('message-square-plus'),
      action: enabled ? comment.open : NO_ACTION,
      testId: TEST_IDS.COMMENT_MENU_ADD,
      ...(enabled ? {} : { disabled: true })
    })
  }
  return items
}

/**
 * The comment items, a separator when there are any, then the prompt items.
 *
 * @param leading - The comment items ({@link selectMenuCommentItems})
 * @param prompts - The prompt items, in template order
 * @returns The menu's items
 */
export function joinSelectMenu(leading: readonly ContextMenuItem[], prompts: readonly ContextMenuItem[]): ContextMenuItem[] {
  if (leading.length === 0) return [...prompts]
  if (prompts.length === 0) return [...leading]
  return [...leading, { label: '', action: NO_ACTION, separator: true }, ...prompts]
}

/**
 * The Select menu, whole.
 *
 * @param input - {@link SelectMenuInput}
 * @returns Open thread?, Add comment?, separator?, then the prompt items.
 */
export function selectMenuItems(input: SelectMenuInput): ContextMenuItem[] {
  return joinSelectMenu(selectMenuCommentItems(input), input.prompts)
}
