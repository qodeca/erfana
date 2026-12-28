// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A popup page's `alert` and `confirm` as a box that belongs to the popup's own
 * window (025-FR-011, 025-FR-058). It locks that popup and nothing else.
 *
 * A box, not the browser tab's row: the popup's window has only the read-only
 * origin strip above its page, and a renderer that may ask main almost nothing.
 * The order, the "stop" choice and every answer without the user are the tab's
 * (`dialogs/pageDialogQueue.ts`), and so are the words. Unlike Electron's own
 * box this one always names the popup as its parent, and it goes when the page
 * goes.
 */
import { STOP_DIALOGS_LABEL } from '../../../../shared/browser/pageDialogWords'
import { siteOrigin } from '../permissions/sitePermissions'
import { formatOrigin, type RegistrableDomainResolver } from '../../../../shared/browser/originFormat'
import type { Clock } from '../../../../shared/clock'
import { logger } from '../../LoggingService'
import { PageDialogQueue, type DialogContents, type PageDialogRequest } from '../dialogs/pageDialogQueue'

/** What the box shows (`popupWindowElectron.ts` draws it on the popup's window). */
export interface PopupBoxOptions {
  readonly title: string
  readonly text: string
  /** The buttons, the one that grants nothing first. */
  readonly buttons: readonly string[]
  /** The label of the "stop" checkbox, when the page may be stopped. */
  readonly checkbox?: string
  /** Closes the box without an answer. */
  readonly signal: AbortSignal
}

/** Shows one box; resolves with the pressed button's place and the checkbox. */
export type ShowPopupBox = (options: PopupBoxOptions) => Promise<{ readonly button: number; readonly checked: boolean }>

export interface PopupDialogBoxDeps {
  readonly contents: DialogContents
  readonly clock: Pick<Clock, 'now'>
  readonly resolveDomain: RegistrableDomainResolver
  readonly show: ShowPopupBox
}

/** Take over the popup page's message boxes; `detach` answers and closes what is open. */
export function attachPopupDialogBox(deps: PopupDialogBoxDeps): { detach(): void } {
  let open: AbortController | null = null
  const hide = (): void => {
    open?.abort()
    open = null
  }
  const show = (request: PageDialogRequest): void => {
    const box = new AbortController()
    open = box
    void deps.show(boxOptions(request, deps.resolveDomain, box.signal)).then(
      ({ button, checked }) => settle(box, request.type === 'confirm' && button === CONFIRM_BUTTON, checked),
      (error: unknown) => {
        logger.warn('A popup message box could not open', { error: error instanceof Error ? error.name : typeof error })
        settle(box, false, false)
      }
    )
  }
  const settle = (box: AbortController, accepted: boolean, stop: boolean): void => {
    // Closed by the queue: the page has its answer already.
    if (open !== box) return
    open = null
    queue.answer(accepted, stop)
  }
  const queue = new PageDialogQueue({ contents: deps.contents, clock: deps.clock, presenter: { show, hide } })
  return { detach: () => queue.detach() }
}

/** The place of **Confirm** among a confirm's buttons. */
const CONFIRM_BUTTON = 1

function boxOptions(request: PageDialogRequest, resolve: RegistrableDomainResolver, signal: AbortSignal): PopupBoxOptions {
  const origin = siteOrigin(request.frameUrl)
  const host = origin === null ? null : formatOrigin(origin, resolve)
  return {
    title: host === null ? 'The page says' : `${host} says`,
    text: request.text,
    buttons: request.type === 'confirm' ? ['Decline', 'Confirm'] : ['Close'],
    ...(request.offerStop ? { checkbox: STOP_DIALOGS_LABEL } : {}),
    signal
  }
}
