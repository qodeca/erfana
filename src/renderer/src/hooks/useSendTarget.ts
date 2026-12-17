// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The target line of a prompt dialog's context box (#530 slice 6): where Send
 * goes – "Sends to Terminal · claude" – or, with a bare shell or no terminal,
 * the pre-send warning (`sendWords.preWarning`), which is the target's state,
 * not a toast. A wrapper in front (`tmux`, `ssh`, `docker`, …) still gets the
 * prompt, and the line warns that Erfana cannot see inside it
 * (`sendWords.sendsToWrapper`, #530 QG-7 S1).
 *
 * Display only: the send never asks this – main reads the foreground itself
 * right before the paste (`terminal:sendPrompt`). The target is the most
 * recently focused terminal (`activeTerminalId`), read once as the dialog
 * opens and again when that terminal changes; a late answer for a terminal
 * that is no longer the target, or after unmount, is dropped.
 */
import { useEffect, useState } from 'react'
import { useTerminalStore } from '../stores/useTerminalStore'
import { terminalTargetStatus } from '../services/terminal/terminalTargetStatus'
import { preWarning, sendsTo, sendsToWrapper, TERMINAL_NAME, type TargetStatus } from '../services/prompts/sendWords'

/** The target line: its words and whether it warns. */
export interface SendTargetLine {
  readonly text: string
  readonly warn: boolean
}

/**
 * The words of the target line for one status.
 *
 * @param terminal - The target's name, or `null` with no terminal
 * @param status - Its foreground, or `null` while not read
 * @returns {@link SendTargetLine}
 */
export function sendTargetLine(terminal: string | null, status: TargetStatus): SendTargetLine {
  const warning = preWarning(terminal, status)
  if (warning !== null) return { text: warning.text, warn: true }
  if (status?.kind === 'wrapper' && status.process !== null) {
    return { text: sendsToWrapper(status.process, terminal ?? TERMINAL_NAME), warn: true }
  }
  const known = status !== null && status.kind !== 'unknown' ? status.process : null
  return { text: sendsTo(known, terminal ?? TERMINAL_NAME), warn: false }
}

/**
 * Reads the target while `enabled`.
 *
 * @param enabled - The dialog sends a prompt (a comment dialog has no target)
 * @returns The line, or `null` while disabled
 */
export function useSendTarget(enabled: boolean): SendTargetLine | null {
  const terminalId = useTerminalStore(s => s.activeTerminalId)
  const [status, setStatus] = useState<{ readonly id: string; readonly value: TargetStatus } | null>(null)

  useEffect(() => {
    if (!enabled || terminalId === null) return
    let live = true
    void terminalTargetStatus(terminalId).then(answer => {
      if (live) setStatus({ id: terminalId, value: { kind: answer.kind, process: answer.process } })
    })
    return () => {
      live = false
    }
  }, [enabled, terminalId])

  if (!enabled) return null
  const terminal = terminalId === null ? null : TERMINAL_NAME
  const current = terminalId !== null && status?.id === terminalId ? status.value : null
  return sendTargetLine(terminal, current)
}
