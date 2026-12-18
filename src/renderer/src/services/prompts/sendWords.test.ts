// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The send words (#530 T1, T2, QG L3); moved from `components/terminalTarget/targetWords.test.ts`. */
import { describe, expect, it } from 'vitest'
import { TERMINAL_NAME, inlineSendError, preWarning, sendProblem, sendsTo, targetView } from './sendWords'

describe('TERMINAL_NAME', () => {
  it('names the one terminal panel', () => {
    expect(TERMINAL_NAME).toBe('Terminal')
  })
})

describe('targetView', () => {
  it('reads no terminal, an unknown foreground, a bare shell and an agent', () => {
    expect(targetView(null, null)).toEqual({ text: 'No terminal open', name: 'No terminal open, target terminal', warn: true })
    expect(targetView('Terminal', null)).toEqual({ text: '→ Terminal · …', name: 'Terminal, target terminal, process not known yet', warn: false })
    expect(targetView('Terminal', { kind: 'unknown', process: 'zsh' }).text).toBe('→ Terminal · …')
    expect(targetView('Terminal', { kind: 'agent', process: null }).text).toBe('→ Terminal · …')
    expect(targetView('Terminal', { kind: 'shell', process: 'zsh' })).toEqual({
      text: '→ Terminal · zsh',
      name: 'Terminal · zsh, target terminal, no agent running',
      warn: true
    })
    expect(targetView('Terminal', { kind: 'agent', process: 'claude' })).toEqual({ text: '→ Terminal · claude', name: 'Terminal · claude, target terminal', warn: false })
    // A wrapper is a target like any program: no warning (#530, SEC-2 accepted)
    expect(targetView('Terminal', { kind: 'wrapper', process: 'tmux' }).warn).toBe(false)
  })
})

describe('preWarning (M-28)', () => {
  it('warns about no terminal and a bare shell only', () => {
    expect(preWarning(null, null)).toMatchObject({ kind: 'preWarnNoTerminal', action: 'openTerminal' })
    const shell = preWarning('Terminal', { kind: 'shell', process: 'zsh' })
    expect(shell).toMatchObject({ kind: 'preWarnShell', action: 'showTerminal' })
    expect(shell?.text).toBe('Terminal is running zsh, not an agent. Start your agent there before you send.')
    expect(preWarning(null, null)?.text).toBe('No terminal open. Open one and start your agent there before you send.')
    expect(preWarning('Terminal', { kind: 'shell', process: null })?.text).toContain('running a shell')
    for (const status of [{ kind: 'agent', process: 'claude' }, { kind: 'wrapper', process: 'ssh' }, { kind: 'unknown', process: null }] as const) {
      expect(preWarning('Terminal', status)).toBeNull()
    }
    expect(preWarning('Terminal', null)).toBeNull()
  })
})

describe('sendsTo (#530 slice 6, context box)', () => {
  it('names the terminal and its program, or "…" while it is not known', () => {
    expect(sendsTo('claude')).toBe('Sends to Terminal · claude')
    expect(sendsTo(null)).toBe('Sends to Terminal · …')
    expect(sendsTo('qwen', 'Terminal 2')).toBe('Sends to Terminal 2 · qwen')
  })
})

describe('inlineSendError (#530 #dialog-send-error)', () => {
  it('words a refusal as one line under the field: the title, then what to do – no Send anyway', () => {
    expect(inlineSendError(sendProblem('refusedShell', 'Terminal 2')!)).toBe(
      'Prompt not sent. Terminal 2 shows a shell with nothing running. Start your agent there, then send again.'
    )
    expect(inlineSendError(sendProblem('noTerminal')!)).toBe('Prompt not sent. No terminal is open. Open one, start your agent, then send again.')
  })
})

describe('sendProblem', () => {
  it('says nothing for a sent prompt', () => {
    expect(sendProblem('sent')).toBeNull()
  })

  it('T1 and T2: "Prompt not sent", T2 with Open terminal', () => {
    expect(sendProblem('refusedShell', 'Terminal')).toEqual({
      type: 'error',
      title: 'Prompt not sent',
      message: 'Terminal shows a shell with nothing running. Start your agent there, then send again.'
    })
    expect(sendProblem('noTerminal')).toEqual({
      type: 'error',
      title: 'Prompt not sent',
      message: 'No terminal is open. Open one, start your agent, then send again.',
      action: 'openTerminal'
    })
  })

  it('QG L3: text in the terminal is never "not sent" – a warning that it was pasted', () => {
    const pasted = sendProblem('pastedEnterFailed', 'Terminal')
    expect(pasted).toEqual({
      type: 'warning',
      title: 'Prompt pasted, not sent',
      message: 'Terminal has the prompt, but Enter did not reach it. Press Enter in the terminal to send it.'
    })
    expect(pasted?.title).not.toBe('Prompt not sent')
  })

  it('a failed send says so, with the caller\'s reason when it has one', () => {
    expect(sendProblem('failed')).toMatchObject({ type: 'error', title: 'Prompt not sent' })
    expect(sendProblem('failed', 'Terminal', 'The prompt template was not found.')?.message).toBe('The prompt template was not found.')
  })

  it('never says "No agent running" or "Send anyway" (#530 N2)', () => {
    for (const outcome of ['refusedShell', 'noTerminal', 'pastedEnterFailed', 'failed'] as const) {
      const text = JSON.stringify(sendProblem(outcome))
      expect(text).not.toMatch(/no agent (is )?running|send anyway/i)
    }
  })
})
