// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pointer and keyboard picking for the renderer's comment overlay host (spec
 * 024 024-NFR-006, 024-AC-029; comments-v2 C-08; differences table D-31;
 * menu matrix § 4).
 *
 * - **The mode shortcuts** – Cmd/Ctrl+E (`shared/selectModeKey`, #507 D16)
 *   and the older Ctrl+Alt+M / Cmd+Option+M (`shared/commentModeKey`), kept
 *   for one release – are a `window` listener, so they are gated by the
 *   active panel – dockview keeps every tab mounted (src/renderer/CLAUDE.md).
 *   The listener lives only while the host is live, which is the preview-only
 *   view, so a Cmd/Ctrl+E typed in Monaco in a split view never reaches it
 *   (M29); a modal dialog over the preview keeps its own keys. With Select
 *   mode on, a second Cmd/Ctrl+E opens the Select menu for the outlined
 *   target (or the first one in view); Cmd/Ctrl+Alt+M still toggles.
 * - **The scroller is a tab stop** (C-08.1) while the host is live; the
 *   attribute is the scroller's, never the exported content's.
 * - **In Select mode** the pointer outlines the target under it; a click
 *   only SELECTS it (owner decisions 2026-12-16, superseding #509 D17's
 *   click-opens-the-menu): the selected target keeps its outline and a "…"
 *   bubble, whose click opens the Select menu (`useSelectChoice.ts`). Hover
 *   still outlines other targets. The click-and-selection rule is the overlay
 *   core's (`overlayCore/gesture` `selectModeClick`, #530): a drag selects
 *   words (the bubble goes to their end); a click on them changes nothing; a
 *   click off them clears them and selects the target. A click on commented
 *   words selects with "Open thread" first in the bubble's menu (M33). A
 *   right-click does nothing. The click never reaches a link, and the rest of
 *   the click family never reaches the preview's content (`contentGuard.ts`).
 *   The picker keys move real focus between targets: the picked one takes
 *   `tabindex="-1"` and the Focus card's ring (C-08.3, D-06) while it is the
 *   pick, so the menu and the window hand focus back to it. A picker key's
 *   release is kept from the preview with its press (OVL-E-01).
 * - **Outside the mode** a right-click on a target or a selection, or
 *   Shift+F10 / the Menu key, opens the basic menu (`hostMenu.ts`).
 * - **Spoken steps** (C-10): every keyboard pick says the target as the host
 *   names it ("Paragraph, line 42: “We ship…”. 2 comments."); the first three
 *   after the mode turns on add the keys, the keyboard entry says it in one
 *   sentence with "Comment mode on.", and a key at a level's end says so.
 * - **The keys** are the overlay core's (`overlayCore/pickerKeys`), one rule
 *   with the HTML page. With nothing outlined, a key starts from the first
 *   target in view (K-10); with no target at all it says so.
 * - **A click on commented words** (C-17) – a plain click, no drag, not on a
 *   link – opens that thread outside Select mode.
 * - **Enter** in Select mode selects the outlined target; Enter on the selected
 *   one, Shift+F10 or the Menu key opens the menu; Esc clears the selection
 *   before it leaves the mode. The comment window opens only from "Add comment".
 * - **An arrow or Tab moves the selection** (owner decision 2026-12-17): the
 *   first one selects what is outlined; the next move the outline and the
 *   bubble one target from the selected one. Down is always the first child.
 *
 * @module components/Comments/overlay/useHostPointerKeys
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { classifyGesture, selectModeClick, type GesturePoint } from '../../../../../shared/comments/overlayCore/gesture'
import { movePicker, pickerStepOf } from '../../../../../shared/comments/overlayCore/pickerKeys'
import { pointerTakesOver } from '../../../../../shared/comments/overlayCore/pointerFollow'
import { commentModeKeyFromDomEvent, matchCommentModeKey } from '../../../../../shared/commentModeKey'
import { matchSelectModeKey, selectModeKeyFromDomEvent } from '../../../../../shared/selectModeKey'
import { useLatestRef } from '../../../hooks/useLatestRef'
import { isMacOS } from '../../../utils/platform'
import { MD_SPOKEN_COPY } from '../commentCopyWords'
import { clearPickTabIndex, setPickTabIndex } from './commentContentAttrs'
import { guardContent } from './contentGuard'
import { firstTargetInView, pickerEndSentence, previewTree } from './pickerKeys'
import { targetNounOf, type PreviewCommentAdapter } from './previewAdapter'
import { MARKDOWN_SELECT_WORDS } from '../selectModeWords'
import { useSelectChoice, type SelectChoiceApi } from './useSelectChoice'

/** Where a keyboard-opened menu sits: the target's top-left plus this (menu matrix § 4). */
const MENU_KEY_OFFSET_PX = 4

/** Options for {@link useHostPointerKeys}. */
export interface HostPointerKeysOptions {
  readonly live: boolean
  readonly mode: boolean
  readonly activePanel: boolean
  readonly adapter: PreviewCommentAdapter
  readonly scroller: HTMLElement | null
  /** The scroller's accessible name (C-08.1). */
  readonly scrollerLabel: string
  /** A menu or a window is open: the mode shortcut waits. */
  readonly windowOpen: boolean
  readonly onToggleMode: (byKeyboard: boolean) => void
  readonly onExit: () => void
  /**
   * Esc that reaches the preview while the comment window is open: the window's dismiss. The window is the centred
   * modal dialog in both previews (#530 slice 7, which withdrew C-18's non-modal window), so this catches an Esc
   * the dialog did not take first. The Esc order is menu → window → comment mode.
   */
  readonly onWindowEscape: () => void
  /** What a keyboard pick says about `target` (C-10). */
  readonly speak: (target: HTMLElement) => string
  /** The thread whose marked words are at a viewport point, or `null` (C-17). */
  readonly markAt: (x: number, y: number) => string | null
  /** Open one thread from its marked words; `at` is the target the click was in. */
  readonly onOpenMark: (threadKey: string, at: HTMLElement | null) => void
  /**
   * Open the menu; `target` is the one under the pointer or outlined. The host takes a selection's when the
   * pointer is on it (I-22), or on a key (`byKey`), except in Select mode, which acts on what is outlined (K-11).
   * `threadKey`: the click landed on that thread's commented words – the menu offers "Open thread" first (M33).
   */
  readonly onMenu: (target: HTMLElement | null, at: { x: number; y: number }, byKey?: boolean, threadKey?: string) => void
  /** The selection's last line box, or `null` when nothing is selected (keyboard-opened menu, C-08.5). */
  readonly selectionRect: () => DOMRect | null
  readonly selectionLines?: () => readonly DOMRect[] // every line box, in order: the bubble sits after the last that shows
  /** The target holding a selection in view, or `null`: the keyboard's mode entry starts there (C-08.2, I-12). */
  readonly selectionTarget: () => HTMLElement | null
  /** Whether a viewport point is on the selection: only there is a right-click about the words (I-22). */
  readonly onSelectionAt: (x: number, y: number) => boolean
  readonly onSay: (text: string) => void
  readonly onScroll: () => void
}

/** What the host draws from pointer and keys: with the selected element, its "…" bubble and the bubble's click (`useSelectChoice.ts`). */
export interface HostPointerKeys extends Pick<SelectChoiceApi, 'selected' | 'bubble' | 'avoidIcons' | 'onBubble'> {
  /** The target to outline: the pick, until the pointer moves off it with no menu or window open; else the one under the pointer. */
  readonly outlined: HTMLElement | null
  /**
   * Pick and focus the first target in view (comment mode turned on from the
   * keyboard); `lead` says "Comment mode on." with it, in one sentence (C-10).
   */
  /** True when it focused a block (and said it). */
  readonly focusFirst: (lead?: boolean) => boolean
}

/** Keyboard steps after the mode turns on that add the keys to what they say (C-10 "the first three steps"). */
const HINTED_STEPS = 3

/** One key across its press and release (the physical key; `key` where the engine gives no `code`). */
const keyOf = (event: KeyboardEvent): string => (event.code === '' ? event.key : event.code)

/** Whether the document holds a non-empty selection. */
function hasSelection(): boolean {
  const selection = window.getSelection()
  return selection !== null && !selection.isCollapsed && selection.toString().trim() !== ''
}

/**
 * Pointer and keys for one live host.
 *
 * @param options - {@link HostPointerKeysOptions}
 * @returns {@link HostPointerKeys}
 */
export function useHostPointerKeys(options: HostPointerKeysOptions): HostPointerKeys {
  const { live, mode, activePanel, adapter, scroller, scrollerLabel, windowOpen } = options
  const [hover, setHover] = useState<HTMLElement | null>(null)
  const [picked, setPicked] = useState<HTMLElement | null>(null)
  const latest = useLatestRef(options)
  const pickedRef = useLatestRef(picked)
  const hoverRef = useLatestRef(hover)
  // The keys put the pick where it is: a level they chose holds under the pointer (`overlayCore/pointerFollow`).
  const keyHeld = useRef(false)
  // #530: words a drag selected (or there when the mode came on) – Enter and the menu keys act on them while they show,
  // wherever the pointer went since; a picker move or a click elsewhere lets go of them.
  const wordsHeld = useRef(false)

  // The target this hook gave `tabindex="-1"`: one at a time, removed when the pick moves or the mode ends.
  const marked = useRef<HTMLElement | null>(null)
  const unmark = useCallback(() => {
    if (marked.current !== null) clearPickTabIndex(marked.current)
    marked.current = null
  }, [])
  /** The pick ends. A focused target stops being focusable, which would drop focus to `<body>`: the scroller takes it first. */
  const releasePick = useCallback(() => {
    if (marked.current?.contains(document.activeElement) === true) latest.current.scroller?.focus({ preventScroll: true })
    unmark()
  }, [latest, unmark])

  // Keyboard steps since the mode turned on: the first ones add the keys (C-10).
  const steps = useRef(0)

  /** Make `target` the pick: real focus and the ring (C-08.3, D-06). */
  const paintPicked = useCallback(
    (target: HTMLElement) => {
      if (marked.current !== target) {
        unmark()
        // Marked, so exports and copies strip it (024-FR-024, `commentContentAttrs.ts`).
        if (setPickTabIndex(target)) marked.current = target
      }
      // `focusVisible`: a pick by pointer wears the ring too – after a click the browser would not draw it (D-06).
      target.focus({ preventScroll: true, focusVisible: true })
      setPicked(target)
    },
    [unmark]
  )

  // Owner decisions 2026-12-16: what a click (or Enter) selected – it keeps its outline and the "…" bubble.
  const choice = useSelectChoice(latest, paintPicked, marked)
  // The listeners read the newest: a selection changing must not re-subscribe them (their swallowed keys would go).
  const choiceRef = useLatestRef(choice)

  /** Give `target` real focus and the ring (C-08.3), bring it into view, and say it (C-10). */
  const focusTarget = useCallback(
    (target: HTMLElement, lead = false) => {
      keyHeld.current = true
      paintPicked(target)
      target.scrollIntoView({ block: 'nearest' })
      const spoken = latest.current.speak(target)
      // The keyboard entry's one sentence already says Enter is for actions (QG-8 UX-03).
      if (lead) {
        steps.current += 1
        return latest.current.onSay(MARKDOWN_SELECT_WORDS.onAt(spoken))
      }
      const hint = steps.current < HINTED_STEPS ? MARKDOWN_SELECT_WORDS.stepHint : ''
      steps.current += 1
      latest.current.onSay(spoken + hint)
    },
    [latest, paintPicked]
  )

  // Leaving the mode or the view (or unmounting) takes the attribute off the content again.
  useEffect(() => {
    steps.current = 0
    wordsHeld.current = mode && live && hasSelection()
    if (mode && live) return releasePick
    releasePick()
    return undefined
  }, [mode, live, releasePick])

  // C-08.2: the block holding a selection in view, else the first block in view. True when it focused (and said) one.
  const focusFirst = useCallback(
    (lead = false): boolean => {
      // Asked a frame after the mode turned on: a pick, a menu or a window that came first keeps the focus,
      // and a mode turned off again meanwhile says nothing more (its "off" stays the last word).
      if (!latest.current.mode || pickedRef.current?.isConnected === true || latest.current.windowOpen) return false
      const held = latest.current.selectionTarget()
      const first =
        held !== null && adapter.canComment(held).ok
          ? held
          : firstTargetInView(adapter, latest.current.scroller?.getBoundingClientRect() ?? null)
      if (first === null) return false
      focusTarget(first, lead)
      return true
    },
    [adapter, focusTarget, latest, pickedRef]
  )

  // Leaving the mode or the view drops the outline and the pick.
  const [shownMode, setShownMode] = useState(mode && live)
  if (shownMode !== (mode && live)) {
    setShownMode(mode && live)
    setHover(null)
    // Only on the way out: the first pick can land before the render that turns the mode on.
    if (!(mode && live)) setPicked(null)
    // On the way in, words already selected are what the bubble acts on; on the way out nothing is selected.
    choice.setChosen(mode && live && hasSelection() ? { kind: 'words' } : null)
  }

  /** What the keys act on: the pick, else what the pointer outlines, while it is still in the preview. */
  const heldTarget = useCallback((): HTMLElement | null => {
    // `marked` first: it is set with the focus, and the pick's state lands a render later.
    const held = marked.current?.isConnected === true ? marked.current : (pickedRef.current ?? hoverRef.current)
    return held?.isConnected === true ? held : null
  }, [pickedRef, hoverRef])

  /**
   * The menu for `target` from a key, at its top-left (menu matrix § 4). Painted as the pick first unless it is
   * the pick already – a block only hovered is not – so the menu and a prompt dialog hand focus back to it (#509 F9).
   */
  /** The menu for `target` from a key (Shift+F10, the Menu key, a second Cmd/Ctrl+E): it is selected first. */
  const menuByKey = useCallback((target: HTMLElement) => choiceRef.current.key('menu', target, false), [choiceRef])

  // ---- the mode shortcuts: the active panel's only, and only while live (the preview-only view, M29) ----
  useEffect(() => {
    if (!live || !activePanel || windowOpen) return undefined
    const onKey = (event: KeyboardEvent): void => {
      const mac = isMacOS()
      const select = matchSelectModeKey(selectModeKeyFromDomEvent(event), mac)
      if (!select && !matchCommentModeKey(commentModeKeyFromDomEvent(event), mac)) return
      // A modal dialog over the preview (the prompt dialog) keeps its own keys.
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]') !== null) return
      event.preventDefault()
      const { mode: on, adapter: current, scroller: el } = latest.current
      if (!select || !on) {
        latest.current.onToggleMode(true)
        return
      }
      // D16: the second Cmd/Ctrl+E is the menu for what is outlined, else the first target in view (K-10).
      const held = heldTarget()
      const start = held ?? firstTargetInView(current, el?.getBoundingClientRect() ?? null)
      if (start === null) latest.current.onSay(MD_SPOKEN_COPY.noTargets)
      else menuByKey(start)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [live, activePanel, windowOpen, latest, heldTarget, menuByKey])

  // ---- the scroller: a tab stop with a name (C-08.1) ----
  useEffect(() => {
    if (!live || scroller === null) return undefined
    const hadTabIndex = scroller.getAttribute('tabindex')
    scroller.setAttribute('tabindex', '0')
    scroller.setAttribute('aria-label', scrollerLabel)
    return () => {
      if (hadTabIndex === null) scroller.removeAttribute('tabindex')
      else scroller.setAttribute('tabindex', hadTabIndex)
      scroller.removeAttribute('aria-label')
    }
  }, [live, scroller, scrollerLabel])

  // ---- pointer, keys and scroll on the scroller ----
  const down = useRef<GesturePoint | null>(null)
  // #530: what was selected when the button went down, and whether the press was on it.
  const pressSelection = useRef({ selectedAtPress: false, pressedOnSelection: false })
  // Keys whose press the picker took: their release is taken too (OVL-E-01).
  const swallowedRef = useRef(new Set<string>())
  useEffect(() => {
    if (!live || scroller === null) return undefined
    const swallowedKeys = swallowedRef.current
    const targetOf = (event: Event): HTMLElement | null => latest.current.adapter.targetAt(event.target as Node | null)
    const onScroll = (): void => latest.current.onScroll()
    const onMove = (event: MouseEvent): void => {
      if (!latest.current.mode) return
      const under = targetOf(event)
      setHover(under)
      // I-3: the outline shows what a click would hit. An open menu or window keeps its target outlined.
      const pick = marked.current ?? pickedRef.current
      if (pick === null || latest.current.windowOpen || !pointerTakesOver(pick, under, keyHeld.current)) return
      releasePick()
      setPicked(null)
    }
    const onLeave = (): void => setHover(null)
    const onDown = (event: MouseEvent): void => {
      down.current = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
      const selectedAtPress = event.button === 0 && hasSelection()
      const pressedOnSelection = selectedAtPress && latest.current.onSelectionAt(event.clientX, event.clientY)
      pressSelection.current = { selectedAtPress, pressedOnSelection }
      // #530: in Select mode a press on the selected words keeps them selected; their "…" bubble opens the menu (D4).
      if (latest.current.mode && pressedOnSelection) event.preventDefault()
    }
    const onClick = (event: MouseEvent): void => {
      if (event.button !== 0) return
      const start = down.current ?? { x: event.clientX, y: event.clientY }
      const gesture = classifyGesture({ down: start, up: { x: event.clientX, y: event.clientY }, selectionCollapsed: !hasSelection() })
      const on = latest.current.mode
      // C-17: a plain click on commented words opens that thread – outside the mode only off a link.
      const onLink = event.target instanceof Element && event.target.closest('a') !== null
      const mark = gesture === 'pick' && (on || !onLink) ? latest.current.markAt(event.clientX, event.clientY) : null
      if (!on) {
        if (mark !== null) latest.current.onOpenMark(mark, targetOf(event))
        return
      }
      // In Select mode a click is Select mode's, never a link (the preview's own handlers do not run).
      event.preventDefault()
      event.stopPropagation()
      // #530 "Click and selection": a drag selects and opens nothing; a click off the words clears them and outlines.
      const click = selectModeClick({ ...pressSelection.current, down: start, up: { x: event.clientX, y: event.clientY }, selectionCollapsed: !hasSelection() })
      wordsHeld.current = (click === 'select' || click === 'selection-menu') && hasSelection()
      // Owner decisions 2026-12-16: a click only selects – no menu opens; the "…" bubble opens it. A drag selects
      // words (the bubble goes to their end); a click on the selected words changes nothing.
      if (click === 'select') {
        if (wordsHeld.current) choiceRef.current.setChosen({ kind: 'words' })
        return
      }
      if (click === 'selection-menu') return
      const target = targetOf(event)
      if (click === 'clear') window.getSelection()?.removeAllRanges()
      if (target === null) {
        // Off every target: only words that just went stop being selected.
        if (choiceRef.current.chosenRef.current?.kind === 'words') choiceRef.current.setChosen(null)
        return
      }
      // On commented words the menu offers "Open thread" first (M33), once the bubble opens it.
      choiceRef.current.chooseElement(target, mark ?? undefined)
      keyHeld.current = false
      paintPicked(target)
    }
    const onContextMenu = (event: MouseEvent): void => {
      // Owner decision 2: in Select mode a right-click does nothing at all – no Select menu, no native menu.
      if (latest.current.mode) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const target = targetOf(event)
      // Outside Select mode only: a right-click on a target or on selected words opens the host's menu (the basic
      // menu since #530); off every target this handler does nothing. In the mode it returned above (M-08, D4).
      if (target === null && !latest.current.onSelectionAt(event.clientX, event.clientY) && !latest.current.mode) return
      event.preventDefault()
      event.stopPropagation()
      latest.current.onMenu(target, { x: event.clientX, y: event.clientY })
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const step = pickerStepOf(event)
      // A press the preview keeps: a release left over from a swallowed one (focus moved before it came) is its own now.
      if (step === null || !latest.current.mode) swallowedKeys.delete(keyOf(event))
      if (step === null) return
      // The Esc order is menu → window → comment mode. An open menu took Esc already (the overlay stack, capture
      // phase); an open window is closed here, wherever focus is.
      if (step === 'exit' && latest.current.windowOpen) {
        event.preventDefault()
        event.stopPropagation()
        // Its release is taken too, as in comment mode (OVL-E-01, #445); a press
        // outside the mode is not deleted above until this one is added
        swallowedKeys.add(keyOf(event))
        latest.current.onWindowEscape()
        return
      }
      const { mode: on, adapter: current } = latest.current
      if (!on) {
        if (step !== 'menu') return
        const words = hasSelection() ? latest.current.selectionRect() : null
        if (words !== null) {
          event.preventDefault()
          latest.current.onMenu(null, { x: words.left + MENU_KEY_OFFSET_PX, y: words.bottom }, true)
          return
        }
        const first = firstTargetInView(current, scroller.getBoundingClientRect())
        if (first === null) return
        event.preventDefault()
        const box = first.getBoundingClientRect()
        latest.current.onMenu(first, { x: box.left + MENU_KEY_OFFSET_PX, y: box.top + MENU_KEY_OFFSET_PX })
        return
      }
      event.preventDefault()
      event.stopPropagation()
      swallowedKeys.add(keyOf(event))
      // With no pick, the outline is the hover's.
      const at = heldTarget()
      if (step === 'exit') {
        // Owner decision 5: Esc clears the selection first (an open menu took its Esc already), then leaves the mode.
        if (choiceRef.current.escape()) wordsHeld.current = false
        else latest.current.onExit()
        return
      }
      // A picker move lets go of held words: Enter is then about what is outlined (K-11).
      if (step !== 'open' && step !== 'menu') wordsHeld.current = false
      // K-10: nothing outlined yet – the key starts from the first target in view, as every picker key does.
      const start = at ?? firstTargetInView(current, scroller.getBoundingClientRect())
      if (step === 'open' || step === 'menu') {
        // Owner decision 7, on held words in view first (#530).
        if (!choiceRef.current.key(step, start, wordsHeld.current && latest.current.selectionTarget() !== null)) latest.current.onSay(MD_SPOKEN_COPY.noTargets)
      } else if (start === null) latest.current.onSay(MD_SPOKEN_COPY.noTargets)
      else {
        // Owner decision 2026-12-17: with nothing selected the key selects what is outlined; else the selection moves from where it is.
        const from = choiceRef.current.anchor()
        const move = from === null ? { target: start } : movePicker(previewTree(current), from, step)
        if ('target' in move) {
          choiceRef.current.chooseElement(move.target)
          focusTarget(move.target)
        } else latest.current.onSay(pickerEndSentence(move.end, targetNounOf(current, from ?? start)))
      }
    }
    // #445 under the modal dialog (#530 slice 7): the dialog takes Esc on the overlay stack, before the scroller
    // sees it, and focus is back on the preview by its release – that release is the window's too. A window-capture
    // listener runs ahead of the stack's document-capture one; it only notes the key, the dialog still closes.
    const onWindowEscapeCapture = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.repeat && latest.current.windowOpen) swallowedKeys.add(keyOf(event))
    }
    window.addEventListener('keydown', onWindowEscapeCapture, true)
    // OVL-E-01: the release of a key whose press was the picker's never reaches the preview either.
    const onKeyUp = (event: KeyboardEvent): void => {
      if (swallowedKeys.delete(keyOf(event))) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    scroller.addEventListener('mousemove', onMove)
    scroller.addEventListener('mouseleave', onLeave)
    scroller.addEventListener('mousedown', onDown, true)
    scroller.addEventListener('click', onClick, true)
    scroller.addEventListener('contextmenu', onContextMenu, true)
    scroller.addEventListener('keydown', onKeyDown)
    scroller.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onWindowEscapeCapture, true)
      swallowedKeys.clear()
      scroller.removeEventListener('scroll', onScroll)
      scroller.removeEventListener('mousemove', onMove)
      scroller.removeEventListener('mouseleave', onLeave)
      scroller.removeEventListener('mousedown', onDown, true)
      scroller.removeEventListener('click', onClick, true)
      scroller.removeEventListener('contextmenu', onContextMenu, true)
      scroller.removeEventListener('keydown', onKeyDown)
      scroller.removeEventListener('keyup', onKeyUp)
    }
    // Not keyed on `adapter`: a reload rebuilds it, and these listeners read it through `latest`. Re-adding them
    // then can run inside a key's own dispatch (a listener before them flushes React's pending effects), and DOM
    // dispatch skips a removed listener and never calls one added mid-dispatch: Esc lost its toggle focus (K-8).
  }, [live, scroller, latest, pickedRef, focusTarget, paintPicked, releasePick, heldTarget, menuByKey, choiceRef])

  useEffect(() => { // the content guard follows the content root, which the adapter names
    if (!live || scroller === null) return undefined
    const content = adapter.root?.() ?? null
    return guardContent(content !== null && scroller.contains(content) ? content : scroller, () => latest.current.mode)
  }, [live, scroller, adapter, latest])

  const outlined = picked !== null && picked.isConnected ? picked : hover
  const { selected, bubble, avoidIcons, onBubble } = choice
  return { outlined, focusFirst, selected, bubble, avoidIcons, onBubble }
}
