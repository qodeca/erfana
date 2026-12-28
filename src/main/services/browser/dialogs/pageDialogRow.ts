// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A page's `alert` and `confirm` as a row in its browser tab's strip
 * (025-FR-058, DT-005). The page waits; the rest of Erfana stays usable.
 *
 * What is asked, in which order, and when it is answered without the user is
 * `pageDialogQueue.ts`; the input guard and the row's ids are
 * `guardedStripRow.ts`. This class joins the two.
 */
import type { StripAnswer, StripEvent, StripRow } from '../../../../shared/ipc/browser-tab-schema'
import type { Clock } from '../../../../shared/clock'
import type { AnswerResult, StripFields } from '../permissions/tabStrip'
import { GuardedStripRow } from './guardedStripRow'
import { PageDialogQueue, type DialogContents, type PageDialogRequest } from './pageDialogQueue'

export type { DialogContents } from './pageDialogQueue'

export interface PageDialogRowDeps {
  readonly tabId: string
  readonly contents: DialogContents
  readonly clock: Pick<Clock, 'now'>
  readonly emit: (event: StripEvent) => void
  /** The origin line for the frame at `url`. */
  readonly requester: (url: string) => StripRow['requester']
  readonly newId?: () => string
}

export class PageDialogRow {
  private readonly row: GuardedStripRow
  private readonly queue: PageDialogQueue

  constructor(private readonly deps: PageDialogRowDeps) {
    this.row = new GuardedStripRow({ tabId: deps.tabId, clock: deps.clock, emit: deps.emit, newId: deps.newId })
    this.queue = new PageDialogQueue({
      contents: deps.contents,
      clock: deps.clock,
      presenter: { show: (request) => this.show(request), hide: () => this.row.hide() }
    })
  }

  /** A strip answer; `null` when `requestId` is not this row. */
  answer(requestId: string, answer: StripAnswer, fields?: StripFields): AnswerResult | null {
    return this.row.answer(requestId, answer, (given) => this.queue.answer(given === 'ok', fields?.suppressDialogs === true))
  }

  /** The user loads, reloads or closes: the page cannot hold that up. Returns what takes this back. */
  startLeaving(why?: 'load' | 'close'): () => void {
    return this.queue.startLeaving(why)
  }

  /** The tab closed: every waiting page gets its answer. */
  detach(): void {
    this.queue.detach()
  }

  private show(request: PageDialogRequest): void {
    this.row.show({
      kind: 'pageDialog',
      text: request.text,
      answers: request.type === 'confirm' ? ['cancel', 'ok'] : ['ok'],
      takesFocus: request.takesFocus,
      requester: this.deps.requester(request.frameUrl),
      ...(request.offerStop ? { offerStop: true } : {})
    })
  }
}
