// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Selection comments in a renderer-hosted preview (spec 024 024-FR-004;
 * comments-v2 C-16; menu matrix M-12, M-14, M-16, M-19, M-21).
 *
 * - **Reading the selection** ({@link readSelection}): the target is the
 *   smallest one holding the whole selection – a list for two of its items, a
 *   table for two of its rows (I-16, D-17). When no target holds it all, the
 *   selection is cut to the target it starts in (Markdown: "cut to the block
 *   where it started", with a notice in the window). A selection that starts
 *   in a target that cannot take a comment (the frontmatter) carries that
 *   reason. Only spaces are no selection.
 * - **The menu is the one way to comment on it** (#530 UAT 8, "One way to add,
 *   one way to open"): no floating "Comment" chip shows over a selection, in
 *   or out of Select mode. The host keeps the selection for the Select menu,
 *   whose "Add comment" comments on the words.
 *
 * @module components/Comments/overlay/useSelectionComments
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { ThreadPlacement } from '../../../../../shared/ipc/file-comment-schema'
import { lastLineInView } from '../../../../../shared/comments/overlayCore/selectionRules'
import { useLatestRef } from '../../../hooks/useLatestRef'
import type { NewCommentWords, NounSource } from '../commentWindowTypes'
import { wordsInTarget } from './domWords'
import type { PreviewCommentAdapter } from './previewAdapter'

/** The selection, as a comment would be about it. */
export interface SelectionPick {
  /** The smallest target holding the whole selection, else the one it starts in. */
  readonly target: HTMLElement
  /** Why that target cannot take a comment (the frontmatter), or `null`. */
  readonly refused: string | null
  readonly words: NewCommentWords
  /** The selected text as the page has it (the prompt items read it). */
  readonly text: string
  /** The selection's last line box, for a keyboard-opened menu. */
  readonly rect: DOMRect | null
  /** Every line box: a click or a right-click counts as on the words only on one of them (I-22). */
  readonly lines: readonly DOMRect[]
}

/**
 * The preview's current selection as a {@link SelectionPick}, or `null`
 * when nothing (or only spaces) is selected inside `scroller`'s targets.
 */
export function readSelection(adapter: PreviewCommentAdapter, scroller: HTMLElement | null): SelectionPick | null {
  const selection = window.getSelection()
  if (scroller === null || selection === null || selection.isCollapsed || selection.rangeCount === 0) return null
  const text = selection.toString()
  if (text.trim() === '') return null
  const range = selection.getRangeAt(0)
  if (!scroller.contains(range.startContainer)) return null
  const started = adapter.targetAt(range.startContainer)
  const holder = adapter.targetAt(range.commonAncestorContainer)
  const target = holder !== null && adapter.canComment(holder).ok ? holder : started
  if (target === null) return null
  const can = adapter.canComment(target)
  const lines = typeof range.getClientRects === 'function' ? [...range.getClientRects()] : []
  return { target, refused: can.ok ? null : can.reason, words: wordsInTarget(target, range), text, rect: lines.at(-1) ?? null, lines }
}

/** The selection, when it shows in `area`: words out of view are ignored (C-16, I-12). */
function inView(pick: SelectionPick | null, area: HTMLElement | null): SelectionPick | null {
  if (pick === null || area === null) return null
  return lastLineInView(pick.lines, area.getBoundingClientRect()) !== null ? pick : null
}

/** Options for {@link useSelectionComments}. */
export interface SelectionCommentsOptions {
  readonly adapter: PreviewCommentAdapter
  readonly scroller: HTMLElement | null
  readonly area: HTMLElement | null
}

/** What the host asks. */
export interface SelectionComments {
  /** The current selection (the menu). */
  readonly read: () => SelectionPick | null
  /** The current selection, when it shows: what a key may act on (C-16, I-12). */
  readonly readInView: () => SelectionPick | null
}

/**
 * The selection reader of one live host.
 *
 * @param options - {@link SelectionCommentsOptions}
 * @returns {@link SelectionComments}
 */
export function useSelectionComments(options: SelectionCommentsOptions): SelectionComments {
  const latest = useLatestRef(options)
  const read = useCallback(() => readSelection(latest.current.adapter, latest.current.scroller), [latest])
  const readInView = useCallback(() => inView(read(), latest.current.area), [read, latest])
  return useMemo(() => ({ read, readInView }), [read, readInView])
}

/**
 * A comment saved with words is checked once the list shows its thread:
 * main keeps `sel` only where its own parse of the file finds the words
 * once (024-FR-004), and when it did not, `onDropped` says so.
 *
 * @returns Call with the saved thread's key and its target's tag. `onDropped` gets the thread's
 *   placement – its tag and place (C-03) – when it is on that tag, else the tag.
 */
export function useWordsCheck(
  placements: readonly ThreadPlacement[],
  onDropped: (target: NounSource) => void
): (threadKey: string, tag: string) => void {
  const pending = useRef<{ threadKey: string; tag: string } | null>(null)
  const dropped = useLatestRef(onDropped)
  useEffect(() => {
    const check = pending.current
    const placement = check === null ? undefined : placements.find(p => p.threadKey === check.threadKey)
    if (check === null || placement === undefined) return
    pending.current = null
    if (placement.sel === undefined) dropped.current(placement.tag === check.tag ? placement : check.tag)
  }, [placements, dropped])
  return useCallback((threadKey: string, tag: string) => {
    pending.current = { threadKey, tag }
  }, [])
}
