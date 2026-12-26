// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one place a prompt is typed into a terminal (#530 slice 4, QG A13):
 * `terminal:sendPrompt`, for every prompt from every tab.
 *
 * Per send, one terminal at a time (a later send waits for the earlier one's
 * Enter, #449):
 *
 * 1. The foreground is read fresh (`readAtSend`) and judged by the one guard
 *    rule (`promptGuard.ts`). A bare shell or no terminal refuses with nothing
 *    written – there is no gap between the check and the write for another
 *    process to take the terminal.
 * 2. The prompt goes in as one bracketed paste, every control character
 *    stripped (`shared/terminal/bracketedPaste.ts`).
 * 3. With `submit`, Enter waits until the program has taken the paste – the
 *    PTY's output goes quiet (`shared/terminal/inputSettle.ts`) – then the
 *    foreground is read again. Enter goes only when the same program is still
 *    in front; otherwise, or when the Enter write fails, the answer is
 *    `pastedEnterFailed`: the text is in the terminal, so the caller never says
 *    "not sent" (QG L3).
 *
 * Every refusal logs one line – kind, process name, whether the start-up
 * window applied, platform – and never the prompt text (N2's fallback).
 */
import { platform as osPlatform } from 'os'
import { toBracketedPaste, stripControlCharacters } from '../../../shared/terminal/bracketedPaste'
import { minQuietFor, waitForInputToSettle, type InputSettleReason } from '../../../shared/terminal/inputSettle'
import type { SendPromptResponse } from '../../../shared/ipc/terminal-schema'
import type { ForegroundRead } from '../terminalForegroundRead'
import { guardOf, verdictOfRead, type TargetVerdict } from './promptGuard'
import { logger } from '../LoggingService'

/** What a prompt send needs from the terminal service. */
export interface PromptTerminals {
  /** The `webContents` that owns the terminal, or undefined for an unknown id. */
  getOwner(terminalId: string): number | undefined
  /** A fresh foreground read (on Windows a new snapshot, bounded); null for an unknown id. Never rejects. */
  getForegroundAtSend(terminalId: string): Promise<ForegroundRead | null>
  /** Whether the terminal is still in its start-up window; for the refusal's log line. */
  isStartingUp(terminalId: string): boolean
  /** Write to the PTY; false when the write failed. */
  write(terminalId: string, data: string): boolean
  /** When the terminal last printed output, or undefined. */
  lastOutputAt(terminalId: string): number | undefined
}

/** One prompt, as main received it. */
export interface PromptSendRequest {
  readonly terminalId: string
  readonly text: string
  readonly submit: boolean
}

export interface PromptSenderOptions {
  /** The wait before Enter; the real settle rule by default (tests pass their own). */
  readonly settle?: (lastOutputAt: () => number | undefined, writtenAt: number, minQuietMs: number) => Promise<InputSettleReason>
  readonly now?: () => number
  readonly platform?: () => NodeJS.Platform
}

/** Whether two reads name the same program: the kind and the process name. */
function sameTarget(before: TargetVerdict, after: TargetVerdict): boolean {
  if (before.kind === 'noTerminal' || after.kind === 'noTerminal') return before.kind === after.kind
  return before.kind === after.kind && before.process === after.process
}

function processOf(verdict: TargetVerdict): string | null {
  return verdict.kind === 'noTerminal' ? null : verdict.process
}

export class PromptSender {
  /** The send in progress per terminal; sends to one terminal run one at a time (#449). */
  private readonly queue = new Map<string, Promise<SendPromptResponse>>()
  private readonly settle: NonNullable<PromptSenderOptions['settle']>
  private readonly now: () => number
  private readonly platform: () => NodeJS.Platform

  constructor(
    private readonly terminals: PromptTerminals,
    options: PromptSenderOptions = {}
  ) {
    this.settle = options.settle ?? waitForInputToSettle
    this.now = options.now ?? Date.now
    this.platform = options.platform ?? osPlatform
  }

  /**
   * Type one prompt into a terminal `ownerWebContentsId` owns, behind any
   * other send to it. Never rejects.
   */
  send(ownerWebContentsId: number, request: PromptSendRequest): Promise<SendPromptResponse> {
    const { terminalId } = request
    const previous = this.queue.get(terminalId)
    const run = (): Promise<SendPromptResponse> => this.sendNow(ownerWebContentsId, request)
    const queued = previous ? previous.then(run, run) : run()
    this.queue.set(terminalId, queued)
    void queued.finally(() => {
      if (this.queue.get(terminalId) === queued) this.queue.delete(terminalId)
    })
    return queued
  }

  private async sendNow(owner: number, { terminalId, text, submit }: PromptSendRequest): Promise<SendPromptResponse> {
    try {
      const before = await this.readFor(owner, terminalId)
      const refusal = guardOf(before)
      if (refusal !== null) {
        logger.info('Prompt refused', {
          kind: refusal.kind,
          process: refusal.process,
          startingUp: refusal.kind === 'shell' && this.terminals.isStartingUp(terminalId),
          platform: this.platform()
        })
        return { outcome: refusal.kind === 'shell' ? 'refusedShell' : 'noTerminal', process: refusal.process }
      }
      const process = processOf(before)
      if (stripControlCharacters(text).trim() === '') return { outcome: 'failed', process }
      if (!this.terminals.write(terminalId, toBracketedPaste(text))) return { outcome: 'failed', process }
      if (!submit) return { outcome: 'sent', process }
      return await this.pressEnter(owner, terminalId, before, minQuietFor(this.platform(), Buffer.byteLength(text)))
    } catch (error) {
      logger.error('Prompt send failed', error instanceof Error ? error : undefined)
      return { outcome: 'failed', process: null }
    }
  }

  /** Enter after the paste is taken, only while the same program is in front. */
  private async pressEnter(owner: number, terminalId: string, before: TargetVerdict, minQuietMs: number): Promise<SendPromptResponse> {
    const process = processOf(before)
    const writtenAt = this.now()
    const reason = await this.settle(() => this.terminals.lastOutputAt(terminalId), writtenAt, minQuietMs)
    const after = await this.readFor(owner, terminalId)
    if (guardOf(after) !== null || !sameTarget(before, after)) {
      logger.info('Prompt pasted, Enter held back: the foreground changed', { before: before.kind, after: after.kind })
      return { outcome: 'pastedEnterFailed', process }
    }
    if (!this.terminals.write(terminalId, '\r')) return { outcome: 'pastedEnterFailed', process }
    logger.info(`Prompt sent: Enter (${reason}) ${this.now() - writtenAt} ms after the paste`)
    return { outcome: 'sent', process }
  }

  /** The verdict of a fresh read for a terminal `owner` owns; another window's terminal is no terminal. */
  private async readFor(owner: number, terminalId: string): Promise<TargetVerdict> {
    if (this.terminals.getOwner(terminalId) !== owner) return { kind: 'noTerminal' }
    const read = await this.terminals.getForegroundAtSend(terminalId)
    // The terminal may have closed, or changed hands, while the read waited.
    if (this.terminals.getOwner(terminalId) !== owner) return { kind: 'noTerminal' }
    return verdictOfRead(read)
  }
}
