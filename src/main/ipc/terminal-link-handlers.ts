// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Hyperlinks a program set in the terminal (OSC 8).
 *
 * - `terminal:confirmHyperlink` - the native warning before the first web
 *   hyperlink of a session opens. It names the destination, which the link's
 *   text can hide (owner decision 2026-12-26).
 * - `terminal:resolveFileLink` - the local path a `file://` hyperlink names.
 *   It opens nothing: the path then goes through `file:useFromTerminal`, like a
 *   printed one.
 *
 * Both are sender-gated before the payload is parsed. No address is logged.
 */
import type { IpcMainInvokeEvent } from 'electron'
import { stat } from 'fs/promises'
import { hostname } from 'os'
import { TERMINAL_CHANNELS } from '../../shared/ipc/terminal-channels'
import {
  ConfirmHyperlinkRequestSchema,
  ResolveFileLinkRequestSchema,
  type ConfirmHyperlinkResult,
  type TerminalFileLink
} from '../../shared/ipc/terminal-link-schema'
import { logger } from '../services/LoggingService'
import { resolveTerminalFileUrl } from '../utils/terminalFileUrl'
import { askOncePerSession, nativeOpenQuestion, printable, shownAddress, type OpenQuestionText } from './openQuestion'
import { registerHandle } from './registry'
import { isTrustedSender } from './senderValidation'

/** What the warning says about an address: the real host on its own line, whatever stands before an `@`. */
function describeHyperlink(address: string): OpenQuestionText {
  const { host, href } = new URL(address)
  return {
    message: 'Open this link?',
    detail: `${shownAddress(href)}\n\nWebsite: ${printable(host)}\n\nThe text of a link can differ from where it goes. Erfana asks only once per session.`
  }
}

/** Whether the path names a file; asked only to tell a name that ends in `:12` from a place in a file. */
const isFile = async (path: string): Promise<boolean> => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

/** Register the hyperlink channels. */
export function registerTerminalLinkHandlers(): void {
  const confirm = askOncePerSession(nativeOpenQuestion(describeHyperlink))

  registerHandle(
    TERMINAL_CHANNELS.confirmHyperlink,
    async (event: IpcMainInvokeEvent, payload: unknown): Promise<ConfirmHyperlinkResult> => {
      if (!isTrustedSender(event)) return { status: 'refused' }
      const parsed = ConfirmHyperlinkRequestSchema.safeParse(payload)
      if (!parsed.success) {
        logger.warn('Terminal hyperlink refused')
        return { status: 'refused' }
      }
      return { status: (await confirm(event.sender, parsed.data.url)) ? 'accepted' : 'cancelled' }
    }
  )

  registerHandle(
    TERMINAL_CHANNELS.resolveFileLink,
    async (event: IpcMainInvokeEvent, payload: unknown): Promise<TerminalFileLink> => {
      if (!isTrustedSender(event)) return { refused: 'invalid' }
      const parsed = ResolveFileLinkRequestSchema.safeParse(payload)
      if (!parsed.success) return { refused: 'invalid' }
      return resolveTerminalFileUrl(parsed.data.url, { hostname: hostname(), platform: process.platform }, isFile)
    }
  )
}
