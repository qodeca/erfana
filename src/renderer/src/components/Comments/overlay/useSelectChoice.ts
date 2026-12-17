// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What Select mode has selected in the Markdown preview, and its "…" actions
 * bubble (owner decisions 2026-12-16):
 *
 * - a click (or Enter on the outlined target) SELECTS – no menu opens; the
 *   selected element keeps its outline and a bubble outside one of its corners;
 * - a drag selects words: the bubble sits at their end;
 * - the bubble's click, Enter on the selected element, Shift+F10 or the Menu
 *   key opens the Select menu – the same items as before – anchored under the
 *   bubble;
 * - Esc clears the selection (after an open menu took its own Esc).
 *
 * `useHostPointerKeys.ts` feeds it clicks and keys; the layer draws the bubble.
 *
 * @module components/Comments/overlay/useSelectChoice
 */
import { useCallback, useMemo, useState, type MutableRefObject } from 'react'
import type { BubbleBox } from '../../../../../shared/comments/overlayCore/actionBubble'
import { useLatestRef } from '../../../hooks/useLatestRef'
import { selectBubbleBox, type SelectChoice } from './selectBubble'

/** Where a menu with no bubble in view sits: the target's top-left plus this (menu matrix § 4). */
const MENU_KEY_OFFSET_PX = 4

/** What the choice reads from the pointer hook's newest options. */
export interface SelectChoiceSource {
  readonly scroller: HTMLElement | null
  readonly selectionRect: () => DOMRect | null
  readonly selectionTarget: () => HTMLElement | null
  readonly onMenu: (target: HTMLElement | null, at: { x: number; y: number }, byKey?: boolean, threadKey?: string) => void
}

/** What {@link useSelectChoice} gives the pointer hook. */
export interface SelectChoiceApi {
  readonly chosenRef: MutableRefObject<SelectChoice | null>
  readonly setChosen: (next: SelectChoice | null) => void
  /** Select `target`; the one already selected stays as it is (owner decision 6). Returns what is selected now. */
  readonly chooseElement: (target: HTMLElement, threadKey?: string) => SelectChoice
  /** The Select menu for `choice`, under its bubble. */
  readonly openActions: (choice: SelectChoice) => void
  /** Esc: clears the selection; `false` when nothing was selected (Esc then leaves the mode). */
  readonly escape: () => boolean
  /** Enter (`open`) or Shift+F10 / the Menu key (`menu`) on `start`, or on held words. `false`: nothing to act on. */
  readonly key: (step: 'open' | 'menu', start: HTMLElement | null, words: boolean) => boolean
  readonly selected: HTMLElement | null
  readonly bubble: () => BubbleBox | null
  readonly onBubble: () => void
}

/**
 * @param source - The pointer hook's newest options.
 * @param paintPicked - Make a target the pick (focus and ring), so the menu hands focus back to it (#509 F9).
 * @param pick - The target that is the pick now, if any.
 */
export function useSelectChoice(
  source: MutableRefObject<SelectChoiceSource>,
  paintPicked: (target: HTMLElement) => void,
  pick: MutableRefObject<HTMLElement | null>
): SelectChoiceApi {
  const isPick = useCallback((target: HTMLElement): boolean => pick.current === target, [pick])
  const [chosen, setChosen] = useState<SelectChoice | null>(null)
  const chosenRef = useLatestRef(chosen)

  const bubbleOf = useCallback(
    (choice: SelectChoice): BubbleBox | null => {
      const { scroller, selectionRect } = source.current
      return scroller === null ? null : selectBubbleBox(choice, scroller, selectionRect)
    },
    [source]
  )

  const openActions = useCallback(
    (choice: SelectChoice) => {
      const bubble = bubbleOf(choice)
      const under = bubble === null ? null : { x: Math.round(bubble.left), y: Math.round(bubble.top + bubble.height) }
      if (choice.kind === 'words') {
        const target = source.current.selectionTarget()
        const line = source.current.selectionRect()
        if (target === null) return
        // `byKey`: the menu is about the selection whose target this is, not about a pointer position.
        source.current.onMenu(target, under ?? { x: (line?.left ?? 0) + MENU_KEY_OFFSET_PX, y: line?.bottom ?? 0 }, true)
        return
      }
      const { target } = choice
      if (!target.isConnected) return
      const box = target.getBoundingClientRect()
      // The menu reads the selection first: the pick's focus comes before the menu renders, but after that read.
      source.current.onMenu(target, under ?? { x: box.left + MENU_KEY_OFFSET_PX, y: box.top + MENU_KEY_OFFSET_PX }, false, choice.threadKey)
      if (!isPick(target)) paintPicked(target)
    },
    [bubbleOf, source, paintPicked, isPick]
  )

  const chooseElement = useCallback(
    (target: HTMLElement, threadKey?: string): SelectChoice => {
      const current = chosenRef.current
      if (current?.kind === 'element' && current.target === target) return current
      const next: SelectChoice = { kind: 'element', target, ...(threadKey === undefined ? {} : { threadKey }) }
      setChosen(next)
      // Read by a second key before React renders again.
      chosenRef.current = next
      return next
    },
    [chosenRef]
  )

  const escape = useCallback((): boolean => {
    const was = chosenRef.current
    if (was === null) return false
    if (was.kind === 'words') window.getSelection()?.removeAllRanges()
    setChosen(null)
    chosenRef.current = null
    return true
  }, [chosenRef])

  const key = useCallback(
    (step: 'open' | 'menu', start: HTMLElement | null, words: boolean): boolean => {
      const was = chosenRef.current
      if (words) {
        const choice: SelectChoice = { kind: 'words' }
        if (step === 'menu' || was?.kind === 'words') openActions(choice)
        else {
          setChosen(choice)
          chosenRef.current = choice
        }
        return true
      }
      if (step === 'menu' && was?.kind === 'element' && was.target.isConnected) {
        openActions(was)
        return true
      }
      if (start === null) return false
      if (step === 'menu' || (was?.kind === 'element' && was.target === start)) openActions(chooseElement(start))
      else {
        chooseElement(start)
        if (!isPick(start)) paintPicked(start)
      }
      return true
    },
    [chosenRef, openActions, chooseElement, paintPicked, isPick]
  )

  const shown = chosen !== null && (chosen.kind === 'words' || chosen.target.isConnected) ? chosen : null
  const bubble = useCallback((): BubbleBox | null => (shown === null ? null : bubbleOf(shown)), [shown, bubbleOf])
  const onBubble = useCallback(() => {
    if (shown !== null) openActions(shown)
  }, [shown, openActions])
  const set = useCallback(
    (next: SelectChoice | null) => {
      setChosen(next)
      chosenRef.current = next
    },
    [chosenRef]
  )
  const selected = shown?.kind === 'element' ? shown.target : null
  // Stable between renders: the pointer hook's listeners depend on it.
  return useMemo(
    () => ({ chosenRef, setChosen: set, chooseElement, openActions, escape, key, selected, bubble, onBubble }),
    [chosenRef, set, chooseElement, openActions, escape, key, selected, bubble, onBubble]
  )
}
