// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * `browser-tab:addComment` (#530 slice 13, plan T18, QG SEC-7): a new comment
 * on the held capture's element of a project page.
 *
 * As every `browser-tab:` handler: registered through `registry.ts`, then the
 * identity gate (`tabRequestGate.ts` – exact-URL trust, the strict
 * `AddCommentRequestSchema`, the window from the sender, a tab that window
 * owns), and never a throw. The capture must be the tab's held one. The
 * request names no path: `BrowserComments.add` takes the file from the
 * capture's record, re-derives it from the tab's document address now (its
 * last cross-document navigation, `BrowserTab.documentAddress`; the shown
 * address must not have moved in page either) and confines it again before
 * the one comment writer runs.
 */
import type { IpcMainInvokeEvent } from 'electron'
import { ErrorCode } from '../../../shared/errors'
import { BROWSER_TAB_CHANNELS } from '../../../shared/ipc/browser-tab-channels'
import { AddCommentRequestSchema, type AddCommentResponse } from '../../../shared/ipc/browser-tab-comment-schema'
import type { BrowserTab } from '../../services/browser/BrowserTab'
import type { BrowserComments } from '../../services/browser/comments/BrowserComments'
import type { BrowserPicks } from '../../services/browser/pick/BrowserPicks'
import { logger } from '../../services/LoggingService'
import { redactedLogError } from '../../utils/redactUserInput'
import { registerHandle, unregisterHandle } from '../registry'
import { isTrustedSender as defaultIsTrustedSender } from '../senderValidation'
import { createTabGate, resolveWindowId as defaultResolveWindowId } from './tabRequestGate'

export interface BrowserTabCommentHandlerDeps {
  readonly tabOf: (windowId: number, tabId: string) => BrowserTab | null
  readonly picks: Pick<BrowserPicks, 'forTab'>
  readonly comments: Pick<BrowserComments, 'add'>
  readonly isTrustedSender?: (event: IpcMainInvokeEvent) => boolean
  readonly resolveWindowId?: (event: IpcMainInvokeEvent) => number | null
}

const C = BROWSER_TAB_CHANNELS
const REFUSED: AddCommentResponse = { ok: false, code: ErrorCode.COMMENT_KEY_INVALID }

/** Register `browser-tab:addComment`; returns the function that removes it. */
export function registerBrowserTabCommentHandler(deps: BrowserTabCommentHandlerDeps): () => void {
  const { acceptTab } = createTabGate<IpcMainInvokeEvent, number, BrowserTab>({
    isTrusted: deps.isTrustedSender ?? defaultIsTrustedSender,
    resolveWindow: deps.resolveWindowId ?? defaultResolveWindowId,
    tabOf: deps.tabOf
  })

  registerHandle(C.addComment, async (event, arg: unknown): Promise<AddCommentResponse> => {
    const accepted = acceptTab(C.addComment, event, AddCommentRequestSchema, arg)
    const capture = accepted === null ? null : (deps.picks.forTab(accepted.tab)?.capture ?? null)
    if (accepted === null || capture === null || capture.id !== accepted.data.captureId) return REFUSED
    const { tab, data } = accepted
    try {
      if (tab.contents.isDestroyed()) return REFUSED
      const addresses = { documentUrl: tab.documentAddress.current(), shownUrl: tab.contents.getURL() }
      return await deps.comments.add(capture, addresses, tab.projectRoot, { text: data.text, ...(data.sel === undefined ? {} : { sel: data.sel }) })
    } catch (error) {
      logger.error('Browser tab request failed', redactedLogError(error), { channel: C.addComment })
      return { ok: false, code: ErrorCode.COMMENT_WRITE_FAILED }
    }
  })

  return () => unregisterHandle(C.addComment)
}
