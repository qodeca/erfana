// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The comment items of a renderer-hosted preview's Select menu (spec 024 menu
 * matrix; #509 D17, M33; #530 slice 5).
 *
 * Pure: the host passes what it knows about the target and the file, and gets
 * the comment half of the Select menu from the one builder every tab uses
 * ({@link selectMenuCommentItems}): "Open thread" first after a click on
 * commented words, then "Add comment" – on the selected words when there are
 * any (T14), else on the whole target. When no comment can be saved for the
 * target (the frontmatter, a read-only or paused file, no target at all) Add
 * comment stays, greyed out, with no reason line (owner, 2026-12-14). The host
 * puts the preview's prompt items after these.
 *
 * Outside Select mode a preview shows only the basic menu (Copy, Select all –
 * `ContextMenu/basicPreviewMenu.ts`); nothing here is used there (A6).
 *
 * @module components/Comments/overlay/hostMenu
 */
import { SELECTION_COPY } from '../commentCopyWords'
import type { CommentWords, NounSource } from '../commentCopyWords'
import { selectTargetLabel } from '../selectModeWords'
import type { CommentTargetPlace } from '../../../../../shared/ipc/comment-common-schema'
import type { ContextMenuItem } from '../../ContextMenu/ContextMenu'
import type { HostMenu } from './hostTypes'
import { selectMenuCommentItems } from './selectMenuItems'

/** What the menu is about. */
export interface HostMenuInput {
  /** The target's tag; `'frontmatter'` for the frontmatter. */
  readonly tag: string
  /** Where the target sits when its tag does not name it (C-03): the menu names it as every other place does. */
  readonly place?: CommentTargetPlace
  /** Why no new comment can be written now (paused, read-only), or `null`. */
  readonly blocked: string | null
  /** Why this target cannot take one (the frontmatter), or `null`. */
  readonly refused: string | null
  readonly words: CommentWords
  /** Text is selected in the preview: the menu is about the selection (menu matrix "Selected: yes"). */
  readonly selection?: boolean
}

/** What the items do. */
export interface HostMenuActions {
  /** Open the new-comment window on the whole target (one step, A-01). */
  readonly open: () => void
  /** Open it on the selected words: with a selection, Add comment does this. */
  readonly openWords?: () => void
  /** Open the thread whose commented words were clicked (M33): its item comes first. */
  readonly openThread?: () => void
}

/** The menu's accessible name: the capitalised kind noun (menu matrix "Menu label"); it replaces the old header. */
export function hostMenuLabel(input: Pick<HostMenuInput, 'tag' | 'place' | 'words' | 'selection'>): string {
  if (input.selection === true) return SELECTION_COPY.menuLabel
  return input.tag === 'frontmatter' ? 'Frontmatter' : input.words.menuLabel(nounOf(input))
}

/**
 * The Select menu's accessible name: the target as the mode tab names it,
 * "List item, line 14" – what the removed header line said (#530); "Selection"
 * for a menu about selected words.
 *
 * @param input - What the menu is about
 * @param line - The target's first source line
 */
export function hostSelectMenuName(input: Pick<HostMenuInput, 'tag' | 'place' | 'words' | 'selection'>, line: number): string {
  if (input.selection === true || input.tag === 'frontmatter') return hostMenuLabel(input)
  return selectTargetLabel({ noun: input.words.noun(nounOf(input)), line })
}

/** The menu's target as the preview's words read it: its tag and place. */
function nounOf(input: Pick<HostMenuInput, 'tag' | 'place'>): NounSource {
  return input.place === undefined ? input.tag : { tag: input.tag, place: input.place }
}

/**
 * The Select menu's comment items, in order.
 *
 * @param input - {@link HostMenuInput}
 * @param actions - {@link HostMenuActions}
 * @returns "Open thread" first when `actions.openThread` is given, then "Add
 *   comment" – greyed out, without a reason line, when the target refuses a
 *   comment or the file blocks one.
 */
export function hostMenuItems(input: HostMenuInput, actions: HostMenuActions): ContextMenuItem[] {
  const savable = input.refused === null && input.blocked === null
  const open = input.selection === true ? (actions.openWords ?? actions.open) : actions.open
  return selectMenuCommentItems({
    comment: savable ? { state: 'enabled', open } : { state: 'unavailable' },
    ...(actions.openThread === undefined ? {} : { openThread: actions.openThread })
  })
}

/**
 * The menu for a click in Select mode that lands on no target – a gap between
 * blocks, the margin: "Add comment", greyed out. The HTML Preview answers every
 * click in Select mode with its menu, so this host does the same rather than
 * show nothing.
 *
 * @param words - The preview's words: the menu's accessible name.
 * @returns The menu, less its position.
 */
export function targetlessMenu(words: CommentWords): Omit<HostMenu, 'x' | 'y'> {
  return { label: words.noTarget.label, items: selectMenuCommentItems({ comment: { state: 'unavailable' } }), mode: true, target: null }
}
