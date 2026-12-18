// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode and send for one browser panel (spec 025, 025-FR-025,
 * 025-FR-030 to 025-FR-032, 025-FR-046, 025-FR-053, 025-FR-060, 025-FR-061;
 * #509; plan D8, D9, D24, D31, D32). Main runs Select mode and holds the
 * capture; this hook runs what the user sees of it:
 *
 * - **The toggle** turns Select mode on and off (`pickMode`); refused on an
 *   empty tab or an Erfana page with "Load a page to use Select mode". The
 *   first turn-on in a project says, once per session, how to keep the agent
 *   out of the browser profile (S-21, M28) – so nothing appears after a send.
 * - **The Select menu** (`SelectMenu`) opens on a capture. Choosing Ask,
 *   Change or Prompt tells main `pickSurface` inside the item's action – the
 *   menu's close path never runs, so the capture is never dropped on the way
 *   (#498, plan D8) – and main gives the window's own contents keyboard focus
 *   back from the page (#530 QG A9); after its reply the shared modal prompt
 *   dialog opens (`PickSurface` → `PromptDialog`), so typed keys reach its
 *   field, not the page. Explain sends from the menu, which stays mounted and
 *   busy meanwhile (plan D31).
 * - **Close** (`closePick` with its reason) drops the capture and lets the
 *   still image go; Select mode stays on. Only Cancel, Esc and a successful
 *   send release a capture the user is working with.
 * - **Send** (`browserSend.ts`) to the most recently focused terminal. From
 *   the dialog, a refusal (bare shell, no terminal) or a failure is the
 *   dialog's own error under the field, and the dialog stays with the words
 *   kept (#530 #dialog-send-error); from the menu (Explain) it is a toast
 *   (T1, T2) and the menu stays for a retry (025-FR-046). Success shows
 *   nothing – the tab's polite region says "Sent {action} to {terminal}"
 *   (plan D24) – and focus goes back to the page. A prompt pasted with its
 *   Enter held back closes like a send, then warns "Prompt pasted, not sent"
 *   (#530 QG L3).
 * - **A page change** with the menu open closes it with "The page changed –
 *   select the element again"; with the dialog open, a reload keeps the
 *   capture (a note above the field says so) and another address makes Send
 *   answer with the select-again error, then close (plan D32).
 * - **Add comment** (#530 slice 13) shows when main found the page to be a
 *   project HTML file (`summary.comment`). It opens the shared comment window
 *   over the page like the prompt dialog (`pickSurface('dialog')` first); its
 *   save names only the tab and the capture (`addComment`) – main finds the
 *   file – and a saved comment releases the capture like a send and says
 *   "Comment saved to {file}." in the tab's polite region.
 * - **The draft** is a prompt draft (`usePromptDraftStore`, {@link
 *   browserDraftKey}): per tab, element and action, kept through Esc and
 *   Cancel until it is sent or the tab closes (#530 Routine choice "Drafts").
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { DockviewApi } from 'dockview'
import type { ClosePickReason } from '../../../../../shared/ipc/browser-tab-pick-schema'
import type { CommentPickSel } from '../../../../../shared/ipc/preview-comment-page-schema'
import type { CommentSaveResult } from '../../../../../shared/ipc/comment-common-schema'
import { savedAnnouncement } from '../../Comments/commentCopy'
import { ErrorCode } from '../../../../../shared/errors'
import { useShallow } from 'zustand/react/shallow'
import { sentAnnouncement } from '../../../../../shared/selectMode/selectModeCopy'
import { IDLE_PICK, useBrowserPickStore, type BrowserPickTab, type PickSummary, type PickTabView } from '../../../stores/useBrowserPickStore'
import { promptDraftKey } from '../../../stores/usePromptDraftStore'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { browserStill, PICK_STILL_HOLDER } from '../../../services/browser/browserStill'
import { executePromptTemplate } from '../../../utils/panelUtils'
import { openFileInPanel } from '../../../utils/openFileInPanel'
import { joinPath } from '../../../utils/fileUtils'
import { showErrorToast, showInfoToast } from '../../../utils/toastHelpers'
import { showSendProblem } from '../../../services/prompts/sendToast'
import { inlineSendError, SEND_ERROR_TITLE, sendProblem } from '../../../services/prompts/sendWords'
import type { DialogSendAnswer } from '../../../services/prompts/guardedPromptSend'
import { repeatedOnPage, takesFocus, useClosingPress } from './useClosingPress'
import { logger } from '../../../utils/logger'
import { useLatestRef } from '../../../hooks/useLatestRef'
import { ACTION_NAMES, sendCapture, type SendAction } from './browserSend'
import { NOTE_TEXT } from './pickRow.logic'
import type { BrowserTarget } from './useBrowserTarget'

/** The Select menu: the surface that holds keyboard focus over the page. */
const PICK_SURFACE_SELECTOR = '.erf-brw-select-surface'

/** True when keyboard focus sits on nothing: the focused element was removed, so focus fell to the body. */
function focusFellToBody(): boolean {
  return document.activeElement === null || document.activeElement === document.body
}

/**
 * Whether a close left keyboard focus on one of Erfana's controls, so the page does not take it back. The DOM menu's
 * click outside closes as 'esc' in the press's capture phase, before the press moves focus: its target decides. The
 * menu layer's arrives over IPC as 'clickOutside', before or after the press's own event: a press recorded in
 * Erfana's document decides; with none, the focused element does – a press on the live page or another view leaves
 * Erfana's document unfocused (main then decides whether the page may take focus, `TabPageFocus`). Cancel is pressed
 * inside its own dialog and always hands focus back.
 */
function focusWentToControl(reason: ClosePickReason, press: Element | null, pageArea: RefObject<HTMLElement> | undefined): boolean {
  const area = pageArea?.current ?? null
  if (reason === 'esc') return takesFocus(press, area)
  if (reason !== 'clickOutside') return false
  // An unfocused document (the layer's 'blur' when the user left for another app, a press on another view) asks
  // for the page: main's `TabPageFocus` waits for the window's focus and drops the request for another view.
  return takesFocus(press ?? (document.hasFocus() ? document.activeElement : null), area)
}

/** The closes the user starts; while a send is in flight they do nothing (the prompt is already in the terminal). */
const USER_CLOSES: ReadonlySet<ClosePickReason> = new Set<ClosePickReason>(['esc', 'cancel', 'clickOutside', 'toolbar'])

/** Projects whose first Select-mode turn-on already offered the agent deny rule this session (S-21, M28). */
const denyRuleOffered = new Set<string>()

/** The one-time note on the first Select-mode turn-on in a project (S-21; moved from the first send, M28). */
export const PROFILE_TOAST = Object.freeze({
  title: 'Keep your agent out of the browser profile',
  body: "Erfana's browser files in the project hold its saved sign-ins, site permissions and certificate exceptions. Add a deny rule for .erfana/browser/profile/ to your agent's settings – for Claude Code, Read(./.erfana/browser/profile/**) under permissions.deny."
})

/** The failure toast's title (025-FR-046). */
export const SEND_FAILED_TITLE = "Couldn't send to your agent"

/**
 * The prompt draft key of one browser action on one element: the tab, the
 * element's chain (or its name without one), the action (`usePromptDraftStore`).
 *
 * @param tabId - The browser tab
 * @param summary - The held capture's element
 * @param action - Ask, Change or Prompt
 */
export function browserDraftKey(tabId: string, summary: Pick<PickSummary, 'name' | 'ancestors'>, action: SendAction): string {
  // The chain lists the element itself last, up to its document's root (025-FR-033).
  const chain = summary.ancestors.length > 0 ? summary.ancestors.join(' > ') : summary.name
  return promptDraftKey(tabId, chain, `browser-${action}`)
}

/** What the open dialog is for: a prompt action, or Add comment (#530 slice 13). */
export type PickDialog = SendAction | 'comment'

/** Options for {@link useBrowserPick}. */
export interface UseBrowserPickOptions {
  readonly tabId: string | null
  /** A web page is shown (not an empty tab or an Erfana page). */
  readonly live: boolean
  readonly target: BrowserTarget
  readonly containerApi: DockviewApi
  readonly projectPath: string | null
  /** Return keyboard focus to the page. */
  readonly focusPage: () => void
  /** The page area (its live view's place, its still picture): a press on it is no press on one of Erfana's controls. */
  readonly pageArea?: RefObject<HTMLElement>
}

/** "Sent {action} to {terminal}" for the tab's polite region, numbered so the same sentence twice is said twice. */
export interface SentAnnouncement {
  readonly text: string
  readonly seq: number
}

/** What the panel draws and wires. */
export interface BrowserPick {
  /** The browser tab, or `null` before main made it. */
  readonly tabId: string | null
  /** The tab's pick state without the hover label (the pick row reads that alone). */
  readonly tab: PickTabView
  /** `menu` or `dialog` while a capture is held, else `none`. */
  readonly surface: 'none' | 'menu' | 'dialog'
  /** The dialog's action (Ask, Change, Prompt). */
  readonly dialogAction: SendAction | null
  /** The comment window is the open dialog (#530 slice 13). */
  readonly commentOpen: boolean
  /** The action whose send is running; the menu greys out meanwhile, and the user's closes wait. */
  readonly busy: SendAction | null
  readonly lastCapture: string | null
  readonly sent: SentAnnouncement | null
  readonly togglePick: () => void
  readonly close: (reason: ClosePickReason) => void
  /** A Select menu item: Explain sends at once, the others open the dialog (plan D8). */
  readonly choose: (action: SendAction) => void
  /** The dialog's Send: `null` – it went, the dialog closes; `{ error }` – it stays open with the error. */
  readonly sendFromDialog: (action: SendAction, instruction: string) => Promise<DialogSendAnswer>
  readonly openCapture: (contextPath: string) => void
  /** Add comment: open the comment window on the held capture. */
  readonly openComment: () => void
  /** The comment window's save: main writes it into the file the tab shows. */
  readonly saveComment: (text: string, sel?: CommentPickSel) => Promise<CommentSaveResult>
  /** The comment was written into `file`: the capture goes, the tab says so, the page gets focus. */
  readonly commentSaved: (file: string) => void
  /** "Open in file": the comment window closes (the text stays a draft) and the file opens at `line`. */
  readonly openCommentSource: (filePath: string, line: number) => void
}

/** `tab` without its hover label and key outlines: neither changes anything the panel draws. */
function panelView(tab: BrowserPickTab): PickTabView {
  return {
    on: tab.on,
    note: tab.note,
    noteSeq: tab.noteSeq,
    capturing: tab.capturing,
    capture: tab.capture,
    frozen: tab.frozen
  }
}

function warn(what: string): (error: unknown) => void {
  return error => logger.warn(what, { error: error instanceof Error ? error.message : String(error) })
}

/**
 * Runs Select mode and send for one panel.
 *
 * @param options - {@link UseBrowserPickOptions}
 * @returns {@link BrowserPick}
 */
export function useBrowserPick(options: UseBrowserPickOptions): BrowserPick {
  const { tabId, live, target, containerApi, projectPath, focusPage, pageArea } = options
  // Shallow-compared without the label, so each hovered element does not re-render the whole panel (performance review).
  const tab = useBrowserPickStore(useShallow(s => panelView(tabId === null ? IDLE_PICK : (s.byTab.get(tabId) ?? IDLE_PICK))))
  const capture = tab.capture
  const captureId = capture?.captureId ?? null
  const [dialog, setDialog] = useState<{ captureId: string; action: PickDialog } | null>(null)
  const [busy, setBusy] = useState<SendAction | null>(null)
  const [lastCapture, setLastCapture] = useState<string | null>(null)
  const [sent, setSent] = useState<SentAnnouncement | null>(null)
  // One send at a time, also between two presses in one render.
  const sending = useRef(false)

  const openDialogOf = dialog !== null && dialog.captureId === captureId ? dialog.action : null
  const dialogAction = openDialogOf === 'comment' ? null : openDialogOf
  const commentOpen = openDialogOf === 'comment'
  const afterNavigation = capture?.afterNavigation ?? null
  // After a page change only the dialog may stay; the menu is closing (025-FR-053).
  const surface = captureId === null ? 'none' : openDialogOf !== null ? 'dialog' : afterNavigation !== null ? 'none' : 'menu'

  const drop = useCallback(
    (id: string) => {
      if (tabId === null) return
      useBrowserPickStore.getState().dropCapture(tabId, id)
      browserStill.release(tabId, PICK_STILL_HOLDER)
      setDialog(null)
      setBusy(null)
    },
    [tabId]
  )

  // The capture whose close hands focus to the page; the page is asked once its surface has gone (see the effect
  // below). Another capture arriving first forgets the request.
  const pageFocusAfterClose = useRef<string | null>(null)
  const closingPress = useClosingPress(captureId !== null)

  /** Close without sending; the typed text stays a draft (#530). */
  const closeWith = useCallback(
    (reason: ClosePickReason) => {
      if (tabId === null || captureId === null) return
      browserTabGateway.closePick({ tabId, captureId, reason }).catch(warn('Browser closePick failed'))
      drop(captureId)
      const pressedAway = focusWentToControl(reason, closingPress.target(), pageArea)
      if ((reason === 'esc' || reason === 'cancel' || reason === 'clickOutside') && !pressedAway) pageFocusAfterClose.current = captureId
    },
    [tabId, captureId, drop, closingPress, pageArea]
  )

  const close = useCallback(
    (reason: ClosePickReason) => {
      // The prompt is already in the terminal while a send waits for Enter: the user's own close cannot stop it,
      // so it does nothing until the send ends (round-3 UX review). A page change or a hidden tab still closes.
      if (busy !== null && USER_CLOSES.has(reason)) return
      // The second press of the double-click whose first press opened the menu, landing on the page's still picture:
      // ignored, as main ignores it on the live page (025-FR-049) – the DOM menu reports its click outside as 'esc'.
      const pressed = reason === 'esc' || reason === 'clickOutside'
      if (pressed && repeatedOnPage(closingPress, pageArea)) return
      closeWith(reason)
    },
    [busy, closeWith, closingPress, pageArea]
  )

  // Whether keyboard focus last landed inside the menu. A page change removes the menu with its focused
  // item, so focus falls to the body unless it is handed on (WCAG 2.4.3, ux review round 2).
  const focusInMenuRef = useRef(false)
  const menuOpen = surface === 'menu'
  useEffect(() => {
    if (!menuOpen) return
    // The menu focuses its first item in its own effect, which runs before this one.
    focusInMenuRef.current = document.activeElement?.closest(PICK_SURFACE_SELECTOR) != null
    const onFocusIn = (event: FocusEvent): void => {
      focusInMenuRef.current = event.target instanceof Element && event.target.closest(PICK_SURFACE_SELECTOR) !== null
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [menuOpen])

  // A page change: the menu closes with a note and main lets the capture go; the dialog stays (025-FR-053).
  // Focus that was in the menu goes to the page area, like every other way the menu closes.
  const focusPageRef = useLatestRef(focusPage)

  // A close that hands focus to the page asks for it only after the surface has unmounted. A closing dialog first
  // gives focus back to its opener (`BaseDialog`) – over the menu layer that is the tab's Select button, since the
  // menu that opened the dialog was never in this document – and a page request made before that read the move as
  // the user's and was dropped (`useBrowserPageFocus`), so the page never got the keyboard back (#530).
  useEffect(() => {
    const closed = pageFocusAfterClose.current
    if (closed === null || captureId === closed) return
    pageFocusAfterClose.current = null
    if (captureId === null) focusPageRef.current()
  }, [captureId, focusPageRef])
  useEffect(() => {
    if (afterNavigation === null || openDialogOf !== null || tabId === null || captureId === null) return
    browserTabGateway.closePick({ tabId, captureId, reason: 'cancel' }).catch(warn('Browser closePick failed'))
    const store = useBrowserPickStore.getState()
    store.dropCapture(tabId, captureId)
    store.showNote(tabId, 'pageChanged')
    browserStill.release(tabId, PICK_STILL_HOLDER)
    if (focusInMenuRef.current && focusFellToBody()) focusPageRef.current()
    focusInMenuRef.current = false
  }, [afterNavigation, openDialogOf, tabId, captureId, focusPageRef])

  // A capture main ended (navigation, crash, hidden tab) takes the still image with it.
  useEffect(() => {
    if (captureId === null && tabId !== null) browserStill.release(tabId, PICK_STILL_HOLDER)
  }, [captureId, tabId])

  // The send reads a current status as the menu opens.
  const { refresh } = target
  useEffect(() => {
    if (captureId !== null) refresh()
  }, [captureId, refresh])

  // The first Select-mode turn-on in a project says how to keep the agent out of the browser profile – once per
  // project and session – so nothing appears after a send (plan D24, M28).
  const on = tab.on
  useEffect(() => {
    if (!on || projectPath === null || denyRuleOffered.has(projectPath)) return
    denyRuleOffered.add(projectPath)
    showInfoToast(PROFILE_TOAST.title, PROFILE_TOAST.body)
  }, [on, projectPath])

  const togglePick = useCallback(() => {
    if (tabId === null) return
    if (!live) {
      useBrowserPickStore.getState().showNote(tabId, 'loadAPage')
      return
    }
    if (captureId !== null) {
      close('toolbar')
      return
    }
    browserTabGateway.pickMode(tabId, !on).catch(warn('Browser pickMode failed'))
  }, [tabId, live, captureId, close, on])

  /**
   * Main hears the dialog before anything could close the menu's surface (plan D8), and hands the window's
   * own contents keyboard focus back from the page (QG A9): the dialog opens after that reply.
   */
  const opening = useRef(false)
  const openDialog = useCallback(
    (action: PickDialog) => {
      if (tabId === null || captureId === null || opening.current) return
      opening.current = true
      const open = (): void => {
        opening.current = false
        setDialog({ captureId, action })
      }
      browserTabGateway.pickSurface(tabId, captureId, 'dialog').then(open, (error: unknown) => {
        warn('Browser pickSurface failed')(error)
        open()
      })
    },
    [tabId, captureId]
  )

  /**
   * Send the held capture with `action`. Returns the dialog's answer; a send from the menu (Explain) shows
   * its problem as a toast itself and answers `null`.
   */
  const sendWith = useCallback(
    async (action: SendAction, instruction: string): Promise<DialogSendAnswer> => {
      if (tabId === null || captureId === null || sending.current) return null
      const fromDialog = dialogAction !== null
      const id = captureId
      const name = target.terminalName ?? 'the terminal'
      const refusedElsewhere = afterNavigation === 'elsewhere'
      sending.current = true
      // A user's close does nothing while it runs (the prompt may already be in the terminal). Drawn before the
      // send starts: a refusal that answers before React's next render would otherwise batch busy and idle into
      // one render, the menu's items would never change, and the layer menu – which gets the keys back only from
      // an update after a choice (`LayerMenuHost`, QG-8 #1) – would stay open with no key reaching it.
      flushSync(() => setBusy(action))
      const outcome = await sendCapture(
        {
          writeCapture: request => browserTabGateway.writeCapture({ ...request, tabId }),
          discardCaptureFiles: (t, c) => browserTabGateway.discardCaptureFiles(t, c),
          closeSent: (t, c) => browserTabGateway.closePick({ tabId: t, captureId: c, reason: 'sent' }),
          executePrompt: (promptId, variables, terminalId) =>
            executePromptTemplate(promptId, variables, { terminalId, openPanel: false, reveal: 'withoutFocus', showToast: false })
        },
        { tabId, captureId: id, terminalId: target.terminalId, terminalName: name, action, instruction }
      )
      sending.current = false
      setBusy(null)
      if (outcome.kind === 'guard') {
        const problem = sendProblem(outcome.guard.kind === 'shell' ? 'refusedShell' : 'noTerminal', name)
        if (fromDialog && problem !== null) return { error: inlineSendError(problem) }
        showSendProblem(problem)
        return null
      }
      if (outcome.kind === 'failed') {
        if (refusedElsewhere) {
          // Another address since the pick: nothing was written; the dialog goes, the text stays a draft (plan D32).
          showErrorToast(SEND_FAILED_TITLE, `${NOTE_TEXT.pageChanged}. Nothing was sent, and your text is kept for the next dialog.`)
          closeWith('cancel')
          return { keepDraft: true }
        }
        if (fromDialog) return { error: inlineSendError({ title: SEND_ERROR_TITLE, message: `${outcome.reason}. Press Send to try again.` }) }
        showErrorToast(SEND_FAILED_TITLE, `${outcome.reason}. Nothing was sent – choose Explain to try again.`)
        return null
      }
      drop(id)
      setLastCapture(outcome.contextPath)
      if (outcome.kind === 'pasted') {
        // The prompt is in the terminal: the dialog closes – a second Send would paste it twice – and the
        // warning shows after focus is back (QG L3).
        focusPage()
        showSendProblem(sendProblem('pastedEnterFailed', name))
        return null
      }
      setSent(prev => ({ text: sentAnnouncement(ACTION_NAMES[action], name), seq: (prev?.seq ?? 0) + 1 }))
      focusPage()
      return null
    },
    [tabId, captureId, target.terminalId, target.terminalName, afterNavigation, dialogAction, closeWith, drop, focusPage]
  )

  const choose = useCallback(
    (action: SendAction) => {
      if (action === 'explain') void sendWith('explain', '')
      else openDialog(action)
    },
    [sendWith, openDialog]
  )

  const openComment = useCallback(() => openDialog('comment'), [openDialog])

  const saveComment = useCallback(
    (text: string, sel?: CommentPickSel): Promise<CommentSaveResult> => {
      if (tabId === null || captureId === null) return Promise.resolve({ ok: false, code: ErrorCode.COMMENT_KEY_INVALID })
      return browserTabGateway.addComment({ tabId, captureId, text, ...(sel === undefined ? {} : { sel }) })
    },
    [tabId, captureId]
  )

  /** A comment landed: main releases the capture as after a send; the window closes with it. */
  const commentSaved = useCallback(
    (file: string) => {
      if (tabId === null || captureId === null) return
      browserTabGateway.closePick({ tabId, captureId, reason: 'sent' }).catch(warn('Browser closePick failed'))
      drop(captureId)
      setSent(prev => ({ text: savedAnnouncement(file), seq: (prev?.seq ?? 0) + 1 }))
      focusPage()
    },
    [tabId, captureId, drop, focusPage]
  )

  const openCommentSource = useCallback(
    (filePath: string, line: number) => {
      closeWith('cancel')
      openFileInPanel(containerApi, filePath, { kind: 'editor', params: { initialLine: line } })
    },
    [closeWith, containerApi]
  )

  const openCapture = useCallback(
    (contextPath: string) => {
      if (projectPath === null) return
      // Main answers the capture's path relative to the project.
      if (openFileInPanel(containerApi, joinPath(projectPath, contextPath)) === undefined) {
        showErrorToast("Couldn't open the capture", 'The editor is not ready.')
      }
    },
    [containerApi, projectPath]
  )

  return useMemo(
    () => ({
      tabId,
      tab,
      surface,
      dialogAction,
      busy,
      lastCapture,
      sent,
      togglePick,
      close,
      choose,
      sendFromDialog: sendWith,
      openCapture,
      commentOpen,
      openComment,
      saveComment,
      commentSaved,
      openCommentSource
    }),
    [tabId, tab, surface, dialogAction, busy, lastCapture, sent, togglePick, close, choose, sendWith, openCapture, commentOpen, openComment, saveComment, commentSaved, openCommentSource]
  )
}
