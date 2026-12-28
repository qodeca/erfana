// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A page's `alert` and `confirm` as a row of its browser tab (025-FR-058, DT-005).
 *
 * Electron answers its internal `-run-dialog` event with a native box on the window, which locks all of Erfana.
 * This class takes that listener's place: the page waits, the tab shows the `pageDialog` row, and the rest of
 * Erfana stays usable. `prompt()` never gets here: Electron refuses it in the page.
 *
 * - Every request is answered exactly once, or the page would hang: by the user, by `-cancel-dialogs` (the page
 *   went away), by a load or close the user starts, which a waiting page would hold up, or by {@link PageDialogRow.detach}.
 * - Frames can ask at the same time: one row shows, the rest wait in order.
 * - `-run-dialog` is internal to Electron. When it has no listener to replace, nothing is touched and the native
 *   box stays.
 */
import type { StripAnswer, StripEvent, StripRow } from '../../../../shared/ipc/browser-tab-schema'
import { BROWSER_TEXT_MAX_CHARS } from '../../../../shared/ipc/browser-tab-base-schema'
import type { Clock } from '../../../../shared/clock'
import { logger } from '../../LoggingService'
import type { AnswerResult } from '../permissions/tabStrip'
import { GuardedStripRow } from './guardedStripRow'

/** What Electron sends with `-run-dialog`. */
interface DialogInfo {
  readonly frame?: { readonly url?: string } | null
  readonly dialogType: string
  readonly messageText: string
}
type DialogCallback = (accepted: boolean, text: string) => void
type Listener = (...args: never[]) => void

/** The page `webContents` surface this class uses. */
export interface DialogContents {
  on(event: string, listener: Listener): unknown
  removeListener(event: string, listener: Listener): unknown
  rawListeners(event: string): unknown[]
  isDestroyed(): boolean
  isFocused(): boolean
}

export interface PageDialogRowDeps {
  readonly tabId: string
  readonly contents: DialogContents
  readonly clock: Pick<Clock, 'now'>
  readonly emit: (event: StripEvent) => void
  /** The origin line for the frame at `url`. */
  readonly requester: (url: string) => StripRow['requester']
  readonly newId?: () => string
}

interface Waiting {
  readonly info: DialogInfo
  readonly callback: DialogCallback
}

export class PageDialogRow {
  private readonly row: GuardedStripRow
  private waiting: Waiting[] = []
  private attached = false

  constructor(private readonly deps: PageDialogRowDeps) {
    this.row = new GuardedStripRow({ tabId: deps.tabId, clock: deps.clock, emit: deps.emit, newId: deps.newId })
    const { contents } = deps
    const native = contents.rawListeners('-run-dialog') as Listener[]
    if (native.length === 0) {
      logger.warn('Page message boxes stay native: the engine has no listener to replace')
      return
    }
    for (const listener of native) contents.removeListener('-run-dialog', listener)
    contents.on('-run-dialog', this.onRun as Listener)
    contents.on('-cancel-dialogs', this.dismiss as Listener)
    this.attached = true
  }

  /** A strip answer; `null` when `requestId` is not this row. */
  answer(requestId: string, answer: StripAnswer): AnswerResult | null {
    return this.row.answer(requestId, answer, (given) => {
      this.waiting.shift()?.callback(given === 'ok', '')
      this.showNext()
    })
  }

  /** Answer every waiting page with "closed": the page went away, or the user reloads, leaves or closes the tab. */
  readonly dismiss = (): void => {
    const gone = this.waiting
    this.waiting = []
    this.row.hide()
    for (const { callback } of gone) callback(false, '')
  }

  /** The tab closed: every waiting page gets its answer. */
  detach(): void {
    this.dismiss()
    if (!this.attached || this.deps.contents.isDestroyed()) return
    this.deps.contents.removeListener('-run-dialog', this.onRun as Listener)
    this.deps.contents.removeListener('-cancel-dialogs', this.dismiss as Listener)
    // A page that lives a moment longer must not wait for an answer that never comes.
    this.deps.contents.on('-run-dialog', ((_info: DialogInfo, callback: DialogCallback) => callback(false, '')) as Listener)
  }

  private readonly onRun = (info: DialogInfo, callback: DialogCallback): void => {
    this.waiting.push({ info, callback })
    if (this.waiting.length === 1) this.showNext()
  }

  private showNext(): void {
    const next = this.waiting[0]
    if (next === undefined) return
    this.row.show({
      kind: 'pageDialog',
      text: next.info.messageText.slice(0, BROWSER_TEXT_MAX_CHARS),
      answers: next.info.dialogType === 'confirm' ? ['ok', 'cancel'] : ['ok'],
      // Only when the user is in the page already (ADR 0011 decision 10).
      takesFocus: this.deps.contents.isFocused(),
      requester: this.deps.requester(next.info.frame?.url ?? '')
    })
  }
}
