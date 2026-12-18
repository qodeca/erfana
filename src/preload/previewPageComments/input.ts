// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comment mode's input guards (docs/designs/comments/html-preview-comments.md §3
 * "Keyboard picker keys", §7.1 steps 3–4, §7.2, decision 19; tests J-003,
 * J-004, J-012, J-013, SEC-02, SEC-03, SEC-29).
 *
 * Every listener is on `window`, in the CAPTURE phase, and registered when
 * the preload starts – before any page script – so it runs first and a page
 * cannot get between it and the event. They stay registered for the life of
 * the document and do nothing while comment mode is off: re-adding them when
 * the mode turns on would put them behind every capture listener the page
 * registered in the meantime. `dispose` (tests) is what removes them.
 *
 * `document.open()` erases every listener of the window and the document, the
 * isolated world's included. The page replacing `<html>` is the trace it
 * leaves (`documentWatch.ts`): the guards are put back at once – behind any
 * listener a script in the written markup registered first, which is why the
 * controller then tells main comments are unavailable for this load.
 *
 * Only `isTrusted` events count. A page's own `dispatchEvent` / `.click()`
 * passes through untouched and sends nothing (SEC-03, SEC-29).
 *
 * In comment mode a trusted click-family event is stopped
 * (`stopImmediatePropagation`) and its default prevented – except a primary
 * press on the page, whose default starts a text selection: in comment mode a
 * drag selects words (spec 024 024-FR-004). A press on the selected words is
 * prevented too, so they stay selected for the menu its click opens (#530).
 * The click that ends it is still prevented, so a link or a button under it
 * does nothing – a link is never followed.
 *
 * Outside comment mode a trusted `contextmenu`, Shift+F10 or Menu key passes to
 * the page untouched; the controller hears of it and, only if no page listener
 * cancelled it, asks main for Erfana's menu (OD-01, K-1). A trusted press,
 * release and click are read there too, never stopped: underline clicks
 * outside the mode (`outsideMode.ts`, D-09, D-10). Touches are
 * stopped too (passive: the click they make is what gets cancelled), and so is
 * the release of every key whose press was a picker action. A click on a pin
 * is stopped in any mode, so a pin click never reaches the page. Wheel and
 * scroll keys are never touched: inner scrollers keep working.
 *
 * The overlay host's own popover events (`beforetoggle`, `toggle`) are kept
 * from the page in any mode: a page listener cancelling the host's
 * `showPopover()` would otherwise hide the overlay with nothing to repair.
 *
 * Main forwards only the comment-mode toggle; the picker keys are handled
 * here, by the overlay core's one rule (`overlayCore/pickerKeys`). The window
 * taking focus starts the picker (K-6): no message says the keyboard came in,
 * and none is needed, because the page sees it arrive.
 */
import { reduceCommentMode } from '../../shared/comments/overlayCore/modeState'
import { pickerStepOf, type PickerStep } from '../../shared/comments/overlayCore/pickerKeys'
import type { CommentController } from './controller'
import { watchDocumentElement } from './documentWatch'

/** The click family comment mode swallows (§7.1 step 3, plus `pointerup`). */
export const GUARDED_EVENTS = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'click',
  'auxclick',
  'dblclick',
  'contextmenu',
  'dragstart',
  'submit'
] as const

/** Touches comment mode keeps from the page; passive, so never cancelled. */
export const TOUCH_EVENTS = ['touchstart', 'touchend'] as const

/** The overlay host's popover events, kept from the page in any mode. */
export const TOGGLE_EVENTS = ['beforetoggle', 'toggle'] as const

/** Inputs that mean the user has taken over the scroll. */
const USER_INPUT_EVENTS = ['wheel', 'pointerdown', 'keydown'] as const

const CAPTURE: AddEventListenerOptions = Object.freeze({ capture: true })
const PASSIVE: AddEventListenerOptions = Object.freeze({ capture: true, passive: true })

/** A primary press, whose default starts a selection. */
function isPrimaryPress(event: Event): boolean {
  return (event.type === 'pointerdown' || event.type === 'mousedown') && (event as MouseEvent).button === 0
}

/**
 * Controls whose default a primary press works by itself – opens a select's
 * list, focuses a field, presses a button, toggles a `<details>`, starts a
 * player, puts a caret in editable text – none of which a comment-mode click
 * may do (security review L-2).
 */
const PRESS_CONTROLS = 'select, input, textarea, button, summary, video, audio, [contenteditable]'

/** Whether the press is on, or inside, one of {@link PRESS_CONTROLS}. */
function onPressControl(event: Event): boolean {
  return event.composedPath().some(target => target instanceof Element && target.matches(PRESS_CONTROLS))
}

/**
 * Stop an event from reaching the page. The ONLY place this preload calls
 * `preventDefault` (SEC-02): the comment-mode guard and pin clicks. A
 * `contextmenu` keeps its default unless `onPageInMode`: a right-click on the
 * page in Select mode does nothing (#530, owner decisions 2026-12-16), and on
 * macOS its default selects the word under the pointer.
 */
function swallow(event: Event, onPageInMode = false): void {
  event.stopImmediatePropagation()
  if (event.type !== 'contextmenu' || onPageInMode) event.preventDefault()
}

/**
 * Whether the overlay keeps a picker key from the page. Esc follows the mode
 * machine's own word (`consumed`: only while the mode is on); every other
 * picker key is the picker's.
 */
function isOverlayKey(step: PickerStep, modeOn: boolean): boolean {
  return step !== 'exit' || reduceCommentMode({ on: modeOn }, { type: 'escape' }).consumed
}

/** One key across its press and release (the physical key; `key` where the engine gives no `code`). */
function keyOf(event: KeyboardEvent): string {
  return event.code === '' ? event.key : event.code
}

type Handler = (event: Event) => void

/** The guards' handlers for one controller. */
interface Handlers {
  readonly guarded: Handler
  readonly touch: Handler
  readonly toggle: Handler
  readonly keyDown: Handler
  readonly keyUp: Handler
  readonly move: Handler
  readonly out: Handler
  readonly visibility: Handler
  readonly focus: Handler
  readonly userInput: Handler
  readonly ready: Handler
}

function handlersOf(controller: CommentController, doc: Document): Handlers {
  /**
   * In the mode, a primary `mousedown` on the selected words: its default would clear them (#530). Only the
   * `mousedown` – a cancelled `pointerdown` would hold back the mouse events the click rule reads.
   */
  const keepsSelection = (event: Event): boolean =>
    event.type === 'mousedown' &&
    event instanceof MouseEvent &&
    controller.pressKeepsSelection({ x: event.clientX, y: event.clientY })
  /** Keys whose press the guard swallowed: their release is swallowed too. */
  const swallowedKeys = new Set<string>()
  return {
    guarded(event) {
      if (!event.isTrusted) return
      const onOverlay = controller.isOverlayEvent(event)
      if (!controller.mode) controller.outside.seen(event, onOverlay)
      if (!controller.mode && !onOverlay) {
        if (event.type === 'contextmenu') controller.menu.contextMenu(event as MouseEvent)
        return
      }
      // A primary press on the page keeps its default: it may start a selection (024-FR-004) – except on a control,
      // whose default would work it (L-2), and on the selected words, whose default would clear them before the
      // click opens their menu (#530 "Click and selection").
      const keepsDefault = !onOverlay && isPrimaryPress(event) && !onPressControl(event) && !keepsSelection(event)
      if (keepsDefault) event.stopImmediatePropagation()
      else swallow(event, controller.mode && !onOverlay)
      if (!(event instanceof MouseEvent)) return
      if (onOverlay) controller.overlayEvent(event)
      else controller.pageEvent(event)
    },
    touch(event) {
      if (event.isTrusted && (controller.mode || controller.isOverlayEvent(event))) event.stopImmediatePropagation()
    },
    toggle(event) {
      if (!controller.isOverlayEvent(event)) return
      // The host's own listener never runs now: the controller passes it on.
      event.stopImmediatePropagation()
      if (event.type === 'toggle') controller.hostToggled(event)
    },
    keyDown(event) {
      const key = event as KeyboardEvent
      if (!key.isTrusted) return
      const step = controller.mode ? pickerStepOf(key) : null
      if (step === null || !isOverlayKey(step, controller.mode)) {
        // A press the page keeps: a release left over from a swallowed one
        // (focus moved before it came) must not be swallowed now.
        swallowedKeys.delete(keyOf(key))
        if (!controller.mode && !key.repeat && pickerStepOf(key) === 'menu') controller.menu.key(key)
        return
      }
      swallow(key)
      swallowedKeys.add(keyOf(key))
      controller.pickerAction(step)
    },
    keyUp(event) {
      if (event.isTrusted && swallowedKeys.delete(keyOf(event as KeyboardEvent))) swallow(event)
    },
    move(event) {
      const pointer = event as PointerEvent
      if (!pointer.isTrusted) return
      controller.pointerAt({ x: pointer.clientX, y: pointer.clientY })
    },
    out(event) {
      if (event.isTrusted && (event as PointerEvent).relatedTarget === null) controller.pointerLeft()
    },
    visibility(event) {
      if (event.isTrusted) controller.visibilityChanged()
    },
    focus(event) {
      // Focus events pass the window on their way to any element: only the window's own counts.
      if (event.isTrusted && event.target === doc.defaultView) controller.startPicker()
    },
    userInput(event) {
      if (event.isTrusted) controller.userInput()
    },
    ready(event) {
      if (event.isTrusted) controller.documentReady()
    }
  }
}

/** One listener the guards keep registered. */
interface Registration {
  readonly target: EventTarget
  readonly type: string
  readonly listener: Handler
  readonly options: AddEventListenerOptions
}

function registrationsOf(win: Window, doc: Document, on: Handlers): Registration[] {
  const onWindow = (types: readonly string[], listener: Handler, options: AddEventListenerOptions): Registration[] =>
    types.map(type => ({ target: win, type, listener, options }))
  return [
    ...onWindow(GUARDED_EVENTS, on.guarded, CAPTURE),
    ...onWindow(TOUCH_EVENTS, on.touch, PASSIVE),
    ...onWindow(TOGGLE_EVENTS, on.toggle, CAPTURE),
    ...onWindow(USER_INPUT_EVENTS, on.userInput, PASSIVE),
    ...onWindow(['keydown'], on.keyDown, CAPTURE),
    ...onWindow(['keyup'], on.keyUp, CAPTURE),
    ...onWindow(['pointermove'], on.move, PASSIVE),
    ...onWindow(['focus'], on.focus, PASSIVE),
    { target: doc, type: 'pointerout', listener: on.out, options: PASSIVE },
    // The view hidden behind a menu's or window's still frame (and shown again).
    { target: doc, type: 'visibilitychange', listener: on.visibility, options: PASSIVE },
    // The first DOMContentLoaded listener of the document – the window, in
    // capture, before the document's own – so the token window closes before
    // any page listener runs (R3-2). Not `once`: a page's forged event would
    // spend it, and the controller ignores a second real one.
    ...onWindow(['DOMContentLoaded'], on.ready, CAPTURE)
  ]
}

/**
 * Attach the guards, and put them back each time the page replaces `<html>`.
 * Returns the function that removes them (tests only – in the page they live
 * as long as the document).
 */
export function attachInputGuards(win: Window, doc: Document, controller: CommentController): () => void {
  const registrations = registrationsOf(win, doc, handlersOf(controller, doc))
  const add = (): void => {
    // Idempotent: the same listener, type and phase is never added twice.
    for (const { target, type, listener, options } of registrations) target.addEventListener(type, listener, options)
  }
  add()
  const unwatch = watchDocumentElement(doc, () => {
    add()
    controller.documentReplaced()
  })
  return () => {
    unwatch()
    for (const { target, type, listener, options } of registrations) target.removeEventListener(type, listener, options)
  }
}
