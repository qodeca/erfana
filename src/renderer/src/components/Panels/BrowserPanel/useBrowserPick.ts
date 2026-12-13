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
 * - **The Select menu** (`SelectMenu`) opens on a capture. Choosing Ask…,
 *   Change… or Prompt… tells main `pickSurface` synchronously, inside the
 *   item's action, and opens the prompt dialog (`SelectPromptDialog`) – the
 *   menu's close path never runs, so the capture is never dropped on the way
 *   (#498, plan D8). Explain sends from the menu, which stays mounted and
 *   busy meanwhile (plan D31).
 * - **Close** (`closePick` with its reason) drops the capture and lets the
 *   still image go; Select mode stays on. Only Cancel, Esc and a successful
 *   send release a capture the user is working with.
 * - **Send** (`browserSend.ts`) to the most recently focused terminal: a
 *   guard shows its banner in the dialog (a guard after Explain opens the
 *   dialog in its field-less form); a failure is a toast and the menu or
 *   dialog stays for a retry (025-FR-046); success shows nothing – the tab's
 *   polite region says "Sent {action} to {terminal}" (plan D24) – and focus
 *   goes back to the page.
 * - **A page change** with the menu open closes it with "The page changed –
 *   select the element again"; with the dialog open, a reload keeps the
 *   capture (its banner says so) and another address makes Send answer
 *   with the select-again error, then close, keeping the typed text (plan D32).
 * - **The draft** – one instruction per tab, followed from Ask… to Change…
 *   (M-25) – lives in the pick store, so it survives the dialog unmounting
 *   while the tab is hidden (plan D9).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DockviewApi } from 'dockview'
import type { ClosePickReason } from '../../../../../shared/ipc/browser-tab-pick-schema'
import { useShallow } from 'zustand/react/shallow'
import { sentAnnouncement } from '../../../../../shared/selectMode/selectModeCopy'
import { IDLE_PICK, useBrowserPickStore, type BrowserPickTab, type PickTabView } from '../../../stores/useBrowserPickStore'
import { useActivityBarStore } from '../../../stores/useActivityBarStore'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { browserStill, PICK_STILL_HOLDER } from '../../../services/browser/browserStill'
import { executePromptTemplate } from '../../../utils/panelUtils'
import { openFileInPanel } from '../../../utils/openFileInPanel'
import { joinPath } from '../../../utils/fileUtils'
import { showErrorToast, showInfoToast } from '../../../utils/toastHelpers'
import { logger } from '../../../utils/logger'
import { useLatestRef } from '../../../hooks/useLatestRef'
import { ACTION_NAMES, sendCapture, type SendAction } from './browserSend'
import { NOTE_TEXT } from './pickRow.logic'
import { guardBanner, preWarning, type TargetBanner, type TargetBannerAction } from '../../terminalTarget/targetWords'
import type { BrowserTarget } from './useBrowserTarget'

/** The Select menu and the prompt dialog: the surfaces that hold keyboard focus over the page. */
const PICK_SURFACE_SELECTOR = '.erf-brw-select-surface'

/** True when keyboard focus sits on nothing: the focused element was removed, so focus fell to the body. */
function focusFellToBody(): boolean {
  return document.activeElement === null || document.activeElement === document.body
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
  /** Start a new terminal when the target's shell has exited (**Open terminal**, 025-FR-061). */
  readonly startTerminal: () => void
}

/** "Sent {action} to {terminal}" for the tab's polite region, numbered so the same sentence twice is said twice. */
export interface SentAnnouncement {
  readonly text: string
  readonly seq: number
}

/** What the panel draws and wires. */
export interface BrowserPick {
  /** The tab's pick state without the hover label (the pick row reads that alone). */
  readonly tab: PickTabView
  /** `menu` or `dialog` while a capture is held, else `none`. */
  readonly surface: 'none' | 'menu' | 'dialog'
  /** The dialog's action; `explain` is the field-less form a guard opens after Explain (plan D31). */
  readonly dialogAction: SendAction | null
  readonly draft: string
  readonly busy: SendAction | null
  readonly banner: TargetBanner | null
  /**
   * Counts the guard's answers for the held capture: a repeated answer (Send, the guard again) is a new
   * answer even with the same words, so the dialog moves focus to the banner's button again.
   */
  readonly bannerAnswer: number
  readonly lastCapture: string | null
  readonly sent: SentAnnouncement | null
  readonly togglePick: () => void
  readonly close: (reason: ClosePickReason) => void
  /** A Select menu item: Explain sends at once, the others open the dialog (plan D8). */
  readonly choose: (action: SendAction) => void
  readonly setDraft: (text: string) => void
  readonly send: (action: SendAction) => void
  readonly bannerAction: (action: TargetBannerAction) => void
  readonly openCapture: (contextPath: string) => void
}

/** `tab` without its hover label and key outlines: neither changes anything the panel draws. */
function panelView(tab: BrowserPickTab): PickTabView {
  return {
    on: tab.on,
    note: tab.note,
    noteSeq: tab.noteSeq,
    capturing: tab.capturing,
    capture: tab.capture,
    frozen: tab.frozen,
    draft: tab.draft
  }
}

function warn(what: string): (error: unknown) => void {
  return error => logger.warn(what, { error: error instanceof Error ? error.message : String(error) })
}

function showTerminalPanel(): void {
  // Never moves keyboard focus: the browser tab keeps it (025-FR-060).
  useActivityBarStore.getState().setActivePanel('terminal', 'right')
}

/**
 * Runs Select mode and send for one panel.
 *
 * @param options - {@link UseBrowserPickOptions}
 * @returns {@link BrowserPick}
 */
export function useBrowserPick(options: UseBrowserPickOptions): BrowserPick {
  const { tabId, live, target, containerApi, projectPath, focusPage, startTerminal } = options
  // Shallow-compared without the label, so each hovered element does not re-render the whole panel (performance review).
  const tab = useBrowserPickStore(useShallow(s => panelView(tabId === null ? IDLE_PICK : (s.byTab.get(tabId) ?? IDLE_PICK))))
  const capture = tab.capture
  const captureId = capture?.captureId ?? null
  const [dialog, setDialog] = useState<{ captureId: string; action: SendAction } | null>(null)
  const [busy, setBusy] = useState<SendAction | null>(null)
  const [banner, setBanner] = useState<{ captureId: string; banner: TargetBanner | null; answer: number } | null>(null)
  const [lastCapture, setLastCapture] = useState<string | null>(null)
  const [sent, setSent] = useState<SentAnnouncement | null>(null)

  const dialogAction = dialog !== null && dialog.captureId === captureId ? dialog.action : null
  const afterNavigation = capture?.afterNavigation ?? null
  // After a page change only the dialog may stay; the menu is closing (025-FR-053).
  const surface = captureId === null ? 'none' : dialogAction !== null ? 'dialog' : afterNavigation !== null ? 'none' : 'menu'
  // The pre-warning shows as the dialog opens, until a send rewrites the slot (M-28).
  const shownBanner =
    captureId === null ? null : banner?.captureId === captureId ? banner.banner : preWarning(target.terminalName, target.status)
  const bannerAnswer = captureId !== null && banner?.captureId === captureId ? banner.answer : 0

  const setDraft = useCallback(
    (text: string) => {
      if (tabId !== null) useBrowserPickStore.getState().setDraft(tabId, text)
    },
    [tabId]
  )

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

  /** Close without sending; `keepDraft` keeps the typed instruction for the next dialog. */
  const closeWith = useCallback(
    (reason: ClosePickReason, keepDraft: boolean) => {
      if (tabId === null || captureId === null) return
      browserTabGateway.closePick({ tabId, captureId, reason }).catch(warn('Browser closePick failed'))
      drop(captureId)
      if (!keepDraft) setDraft('')
      if (reason === 'esc' || reason === 'cancel' || reason === 'clickOutside') focusPage()
    },
    [tabId, captureId, drop, setDraft, focusPage]
  )

  const close = useCallback(
    (reason: ClosePickReason) => {
      // The prompt is already in the terminal while a send waits for Enter: the user's own close cannot stop it,
      // so it does nothing until the send ends (round-3 UX review). A page change or a hidden tab still closes.
      if (busy !== null && USER_CLOSES.has(reason)) return
      // A hidden tab keeps the typed text for its next dialog (025-FR-052); every other close ends it.
      closeWith(reason, reason === 'tabHidden')
    },
    [busy, closeWith]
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
  useEffect(() => {
    if (afterNavigation === null || dialogAction !== null || tabId === null || captureId === null) return
    browserTabGateway.closePick({ tabId, captureId, reason: 'cancel' }).catch(warn('Browser closePick failed'))
    const store = useBrowserPickStore.getState()
    store.dropCapture(tabId, captureId)
    store.showNote(tabId, 'pageChanged')
    browserStill.release(tabId, PICK_STILL_HOLDER)
    if (focusInMenuRef.current && focusFellToBody()) focusPageRef.current()
    focusInMenuRef.current = false
  }, [afterNavigation, dialogAction, tabId, captureId, focusPageRef])

  // A capture main ended (navigation, crash, hidden tab) takes the still image with it.
  useEffect(() => {
    if (captureId === null && tabId !== null) browserStill.release(tabId, PICK_STILL_HOLDER)
  }, [captureId, tabId])

  // The dialog opens on a current status, so its pre-warning is right.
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

  /** Main hears the dialog before anything could close the menu's surface (plan D8). */
  const openDialog = useCallback(
    (action: SendAction) => {
      if (tabId === null || captureId === null) return
      browserTabGateway.pickSurface(tabId, captureId, 'dialog').catch(warn('Browser pickSurface failed'))
      setDialog({ captureId, action })
    },
    [tabId, captureId]
  )

  const sendWith = useCallback(
    (action: SendAction, sendAnyway: boolean) => {
      if (tabId === null || captureId === null || busy !== null) return
      const id = captureId
      const name = target.terminalName ?? 'the terminal'
      const refusedElsewhere = afterNavigation === 'elsewhere'
      setBusy(action)
      void sendCapture(
        {
          writeCapture: request => browserTabGateway.writeCapture({ ...request, tabId }),
          discardCaptureFiles: (t, c) => browserTabGateway.discardCaptureFiles(t, c),
          closeSent: (t, c) => browserTabGateway.closePick({ tabId: t, captureId: c, reason: 'sent' }),
          executePrompt: (promptId, variables, terminalId) =>
            executePromptTemplate(promptId, variables, { terminalId, openPanel: false, reveal: 'withoutFocus', showToast: false })
        },
        {
          tabId,
          captureId: id,
          terminalId: target.terminalId,
          terminalName: name,
          action,
          instruction: action === 'explain' ? '' : tab.draft,
          sendAnyway
        }
      ).then(outcome => {
        setBusy(null)
        if (outcome.kind === 'guard') {
          const answer = guardBanner(outcome.guard.kind, target.terminalName, outcome.guard.process)
          setBanner(prev => ({ captureId: id, banner: answer, answer: (prev?.captureId === id ? prev.answer : 0) + 1 }))
          // A guard after Explain: the field-less dialog carries the banner, the menu goes (plan D31).
          if (dialogAction === null) openDialog(action)
          return
        }
        if (outcome.kind === 'failed') {
          if (refusedElsewhere) {
            // Another address since the pick: nothing was written; the dialog goes, the text stays (plan D32).
            showErrorToast(SEND_FAILED_TITLE, `${NOTE_TEXT.pageChanged}. Nothing was sent, and your text is kept for the next dialog.`)
            closeWith('cancel', true)
            return
          }
          const rest =
            action !== 'explain'
              ? 'Nothing was sent, and your text is still in the dialog – press Send to try again.'
              : dialogAction === null
                ? 'Nothing was sent – choose Explain to try again.'
                : 'Nothing was sent – press Send to try again.'
          showErrorToast(SEND_FAILED_TITLE, `${outcome.reason}. ${rest}`)
          return
        }
        drop(id)
        setDraft('')
        setLastCapture(outcome.contextPath)
        setSent(prev => ({ text: sentAnnouncement(ACTION_NAMES[action], name), seq: (prev?.seq ?? 0) + 1 }))
        focusPage()
      })
    },
    [tabId, captureId, busy, target.terminalId, target.terminalName, afterNavigation, tab.draft, dialogAction, openDialog, closeWith, drop, setDraft, focusPage]
  )

  const send = useCallback((action: SendAction) => sendWith(action, false), [sendWith])

  const choose = useCallback(
    (action: SendAction) => {
      if (action === 'explain') sendWith('explain', false)
      else openDialog(action)
    },
    [sendWith, openDialog]
  )

  const bannerAction = useCallback(
    (action: TargetBannerAction) => {
      if (action === 'openTerminal') {
        // A new terminal in the terminal panel: showing the panel starts one when it has none, and one
        // whose shell exited is started again; the dialog stays, focus stays here (025-FR-061).
        showTerminalPanel()
        startTerminal()
        return
      }
      if (action === 'showTerminal') {
        // Start the agent there, or focus another terminal: the most recently focused one is the target.
        showTerminalPanel()
        return
      }
      sendWith(dialogAction ?? 'explain', true)
    },
    [startTerminal, sendWith, dialogAction]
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
      tab,
      surface,
      dialogAction,
      draft: tab.draft,
      busy,
      banner: shownBanner,
      bannerAnswer,
      lastCapture,
      sent,
      togglePick,
      close,
      choose,
      setDraft,
      send,
      bannerAction,
      openCapture
    }),
    [tab, surface, dialogAction, busy, shownBanner, bannerAnswer, lastCapture, sent, togglePick, close, choose, setDraft, send, bannerAction, openCapture]
  )
}
