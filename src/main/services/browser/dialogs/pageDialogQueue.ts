// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A page's `alert` and `confirm`, taken from Electron and answered by Erfana
 * (025-FR-058, DT-005). One queue serves a browser tab (as a strip row,
 * `pageDialogRow.ts`) and a popup window (as a box on that popup alone,
 * `popups/popupDialogBox.ts`); how a request looks is the
 * {@link PageDialogPresenter}'s. The HTML preview needs none: its sandbox
 * ignores both calls (`preview/previewCsp.ts`).
 *
 * Electron answers its internal `-run-dialog` event with a native box on the
 * window, which locks all of Erfana. This class takes that listener's place.
 *
 * - **One answer each.** Every request is answered exactly once, or the page
 *   would hang: by the user; when the page goes (`-cancel-dialogs`, a crash);
 *   by a load or close the user starts, which a waiting page would hold up; or
 *   by {@link PageDialogQueue.detach}.
 * - **One at a time.** Frames can ask together: the first shows, the rest wait.
 * - **No trap.** From the third request of a site ({@link STOP_OFFER_FROM})
 *   the user may stop them: later ones are answered at once. Each site keeps its
 *   count and its stop until a load the user starts, or a page that reloads
 *   itself, or two that send the user to each other, would never get there.
 * - **`prompt()`** is not supported (Electron refuses it in the page's main
 *   frame); one that gets here is answered as cancelled and never shown.
 * - **Internal to Electron.** With no listener to replace nothing is touched,
 *   and a request of a shape not known here goes to Electron's own listener:
 *   the native box is worse than the row, a page that hangs is worse still.
 *   `engineDialogContract.test.ts` watches the pinned engine for the names.
 */
import type { Clock } from '../../../../shared/clock'
import { BROWSER_TEXT_MAX_CHARS } from '../../../../shared/ipc/browser-tab-base-schema'
import { logger } from '../../LoggingService'

/** The request of one site from which the user may stop them. */
export const STOP_OFFER_FROM = 3
/** An answer given with the keyboard in the row still counts for this long. */
const RECENT_MS = 1_000
/** A load that has not begun after this time never will: a Reload of a form's answer, say. */
const LOAD_START_MS = 3_000

type Listener = (...args: never[]) => void
type DialogCallback = (accepted: boolean, text: string) => void

/** The page `webContents` surface the queue uses. */
export interface DialogContents {
  on(event: string, listener: Listener): unknown
  removeListener(event: string, listener: Listener): unknown
  rawListeners(event: string): unknown[]
  isDestroyed(): boolean
  isFocused(): boolean
  /** Whether the main frame is on its way to another document. */
  isLoadingMainFrame(): boolean
}

/** One request, as the presenter shows it. */
export interface PageDialogRequest {
  readonly type: 'alert' | 'confirm'
  readonly text: string
  /** The address of the frame that asked; empty when it is gone. */
  readonly frameUrl: string
  /** Offer to stop the page's later messages. */
  readonly offerStop: boolean
  /** The user is in the page, so the keyboard goes to the request (ADR 0011 decision 10). */
  readonly takesFocus: boolean
}

export interface PageDialogPresenter {
  show(request: PageDialogRequest): void
  /** Take the shown request away; also called when none is shown. */
  hide(): void
}

export interface PageDialogQueueDeps {
  readonly contents: DialogContents
  readonly clock: Pick<Clock, 'now'>
  readonly presenter: PageDialogPresenter
}

interface Waiting {
  readonly type: 'alert' | 'confirm'
  readonly text: string
  readonly frameUrl: string
  /** Its place among the requests of its site, from 1. */
  readonly place: number
  readonly callback: DialogCallback
}

/** What a site did since the last load the user started. */
interface SiteRecord {
  asked: number
  /** The user stopped its messages. */
  stopped: boolean
}

export class PageDialogQueue {
  private native: Listener[] = []
  private readonly listeners: Array<[string, Listener]> = []
  private waiting: Waiting[] = []
  private readonly sites = new Map<string, SiteRecord>()
  /** The site of the page shown now. */
  private site = ''
  /** A load or close the user started waits for the page. */
  private leaving = false
  /** From when a leaving without a load under way counts as over; never for a close. */
  private leavingEndsAt = Infinity
  /** The next document comes from a load the user started. */
  private userLoad = false
  /** How many times the user started to leave. */
  private starts = 0
  private shownFocused = false
  private answeredFocusedAt = -Infinity

  constructor(private readonly deps: PageDialogQueueDeps) {
    const { contents } = deps
    this.native = contents.rawListeners('-run-dialog') as Listener[]
    if (this.native.length === 0) {
      logger.warn('Page message boxes stay native: the engine has no listener to replace')
      return
    }
    for (const listener of this.native) contents.removeListener('-run-dialog', listener)
    this.listen('-run-dialog', (...args) => this.onRun(args))
    this.listen('-cancel-dialogs', () => this.dismiss())
    this.listen('render-process-gone', () => this.dismiss())
    this.listen('did-navigate', (_event, url) => this.onNewDocument(url))
    this.listen('did-navigate-in-page', (_event, _url, isMainFrame) => this.onStepInPage(isMainFrame === true))
    // The load ended without a new document, or the page stays: it may speak again.
    this.listen('did-stop-loading', () => (this.leaving = false))
    this.listen('will-prevent-unload', (event) => {
      // Prevented means that the page goes: the user chose Leave (`leavePage.ts` listens before this queue)
      if ((event as { defaultPrevented?: boolean }).defaultPrevented !== true) this.leaving = false
    })
  }

  /** Whether a request waits for the user. */
  get isWaiting(): boolean {
    return this.waiting.length > 0
  }

  /** The user answered the shown request; `stop` refuses the later ones of its site. */
  answer(accepted: boolean, stop = false): void {
    const answered = this.waiting.shift()
    if (answered === undefined) return
    if (this.shownFocused) this.answeredFocusedAt = this.deps.clock.now()
    // Only what was offered counts, whatever the renderer sends.
    if (stop && answered.place >= STOP_OFFER_FROM) this.record().stopped = true
    settle(answered.callback, accepted)
    if (this.record().stopped) this.dismiss()
    else this.showNext()
  }

  /** Answer every waiting request with "closed". */
  dismiss(): void {
    const gone = this.waiting
    this.waiting = []
    this.deps.presenter.hide()
    for (const { callback } of gone) settle(callback, false)
  }

  /**
   * The user loads another page, reloads or closes: nothing the page asks may
   * hold that up, so requests are refused until the page went or stays.
   * Returns what takes this back, for a load that never starts. Without that
   * call such a load is given up after {@link LOAD_START_MS}; a close never is.
   */
  startLeaving(why: 'load' | 'close' = 'load'): () => void {
    this.leaving = true
    this.leavingEndsAt = why === 'load' ? this.deps.clock.now() + LOAD_START_MS : Infinity
    this.userLoad = true
    this.dismiss()
    const start = ++this.starts
    return () => {
      // A later load is on its way: this one has nothing to take back
      if (start !== this.starts) return
      this.leaving = false
      this.userLoad = false
    }
  }

  /** The surface goes: every waiting page gets its answer, and so does one that asks a moment later. */
  detach(): void {
    this.dismiss()
    const { contents } = this.deps
    if (this.listeners.length === 0 || contents.isDestroyed()) return
    for (const [event, listener] of this.listeners.splice(0)) contents.removeListener(event, listener)
    contents.on('-run-dialog', ((...args: unknown[]) => {
      if (typeof args[1] === 'function') settle(args[1] as DialogCallback, false)
    }) as Listener)
  }

  private onRun(args: unknown[]): void {
    const request = readRequest(args)
    if (request === null) {
      logger.warn('A page message box has an unknown shape: the engine shows its own')
      for (const listener of this.native) Reflect.apply(listener, this.deps.contents, args)
      return
    }
    if (request.type === 'prompt') {
      settle(request.callback, false)
      return
    }
    this.giveUpLoadThatNeverBegan()
    const record = this.record()
    record.asked += 1
    if (record.stopped || this.leaving) {
      settle(request.callback, false)
      return
    }
    this.waiting.push({ ...request, type: request.type, place: record.asked })
    if (this.waiting.length === 1) this.showNext()
  }

  private giveUpLoadThatNeverBegan(): void {
    if (!this.leaving || this.deps.clock.now() < this.leavingEndsAt || this.deps.contents.isLoadingMainFrame()) return
    this.leaving = false
    this.userLoad = false
  }

  private showNext(): void {
    const next = this.waiting[0]
    if (next === undefined) return
    // The keyboard is still on its way back to the page after the last answer: the next request takes it too.
    this.shownFocused = this.deps.contents.isFocused() || this.deps.clock.now() - this.answeredFocusedAt < RECENT_MS
    this.deps.presenter.show({
      type: next.type,
      text: next.text,
      frameUrl: next.frameUrl,
      offerStop: next.place >= STOP_OFFER_FROM,
      takesFocus: this.shownFocused
    })
  }

  private onNewDocument(url: unknown): void {
    this.site = siteOf(url)
    this.endUserLoad()
  }

  /**
   * `history.pushState` or an anchor. While the load the user started is still
   * under way it is the page's own step, which must not end the leaving: a page
   * that loops it with `alert` would hold the load up. With no load under way it
   * is the user's own step (an anchor, Back within the page), which has no other end.
   */
  private onStepInPage(isMainFrame: boolean): void {
    if (this.leaving && isMainFrame && !this.deps.contents.isLoadingMainFrame()) this.endUserLoad()
  }

  /** The page the user asked for is there: every site starts again. */
  private endUserLoad(): void {
    if (this.userLoad) this.sites.clear()
    this.userLoad = false
    this.leaving = false
  }

  private record(): SiteRecord {
    const known = this.sites.get(this.site)
    if (known !== undefined) return known
    const record = { asked: 0, stopped: false }
    this.sites.set(this.site, record)
    return record
  }

  private listen(event: string, listener: (...args: unknown[]) => void): void {
    this.deps.contents.on(event, listener as Listener)
    this.listeners.push([event, listener as Listener])
  }
}

/** Answer the page; one that is already gone cannot take it, and must not keep the others waiting. */
function settle(callback: DialogCallback, accepted: boolean): void {
  try {
    callback(accepted, '')
  } catch (error) {
    logger.warn('A page message box could not be answered', { error: error instanceof Error ? error.name : typeof error })
  }
}

interface EngineRequest {
  readonly type: 'alert' | 'confirm' | 'prompt'
  readonly text: string
  readonly frameUrl: string
  readonly callback: DialogCallback
}

/** `-run-dialog`'s arguments, or `null` when they are not what this module knows. */
function readRequest([info, callback]: unknown[]): EngineRequest | null {
  if (typeof callback !== 'function' || typeof info !== 'object' || info === null) return null
  const { dialogType, messageText } = info as { dialogType?: unknown; messageText?: unknown }
  if (dialogType !== 'alert' && dialogType !== 'confirm' && dialogType !== 'prompt') return null
  if (typeof messageText !== 'string') return null
  return {
    type: dialogType,
    text: messageText.slice(0, BROWSER_TEXT_MAX_CHARS),
    frameUrl: frameUrlOf(info as { frame?: { url?: unknown } | null }),
    callback: callback as DialogCallback
  }
}

/** The asking frame's address. Reading a frame that is already gone throws in Electron. */
function frameUrlOf(info: { frame?: { url?: unknown } | null }): string {
  try {
    const url = info.frame?.url
    return typeof url === 'string' ? url : ''
  } catch {
    return ''
  }
}

/** Scheme, host and port; not `URL.origin`, which is "null" for every scheme of our own. */
function siteOf(url: unknown): string {
  if (typeof url !== 'string' || !URL.canParse(url)) return ''
  const { protocol, host } = new URL(url)
  return `${protocol}//${host}`
}
