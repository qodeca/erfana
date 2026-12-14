// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { TERMINAL_NAME, guardBanner, isGuardBanner, preWarning, targetView } from './targetWords'

describe('TERMINAL_NAME', () => {
  it('names the one terminal panel', () => {
    expect(TERMINAL_NAME).toBe('Terminal')
  })
})

describe('targetView', () => {
  it('reads no terminal, an unknown foreground, a bare shell and an agent', () => {
    expect(targetView(null, null)).toEqual({ text: 'No terminal open', name: 'No terminal open, target terminal', warn: true })
    expect(targetView('Terminal', null)).toEqual({
      text: '→ Terminal · …',
      name: 'Terminal, target terminal, process not known yet',
      warn: false
    })
    expect(targetView('Terminal', { kind: 'unknown', process: 'zsh' }).text).toBe('→ Terminal · …')
    expect(targetView('Terminal', { kind: 'agent', process: null }).text).toBe('→ Terminal · …')
    expect(targetView('Terminal', { kind: 'shell', process: 'zsh' })).toEqual({
      text: '→ Terminal · zsh',
      name: 'Terminal · zsh, target terminal, no agent running',
      warn: true
    })
    expect(targetView('Terminal', { kind: 'agent', process: 'claude' })).toEqual({
      text: '→ Terminal · claude',
      name: 'Terminal · claude, target terminal',
      warn: false
    })
  })
})

describe('preWarning (M-28)', () => {
  it('warns about no terminal and a bare shell only', () => {
    expect(preWarning(null, null)).toMatchObject({ kind: 'preWarnNoTerminal', action: 'openTerminal' })
    const shell = preWarning('Terminal', { kind: 'shell', process: 'zsh' })
    expect(shell).toMatchObject({ kind: 'preWarnShell', action: 'showTerminal' })
    // Shown in the dialog now (#509): no panel to leave, no pick to keep – the words name only what to do.
    expect(shell?.text).toBe('Terminal is running zsh, not an agent. Start your agent there before you send.')
    expect(preWarning(null, null)?.text).toBe('No terminal open. Open one and start your agent there before you send.')
    for (const text of [shell?.text, preWarning(null, null)?.text]) {
      expect(text).not.toMatch(/panel|pick/i)
      expect(text).not.toContain('another terminal')
    }
    expect(preWarning('Terminal', { kind: 'shell', process: null })?.text).toContain('running a shell')
    expect(preWarning('Terminal', { kind: 'agent', process: 'claude' })).toBeNull()
    expect(preWarning('Terminal', null)).toBeNull()
  })
})

describe('guardBanner (025-FR-061)', () => {
  it('maps each refusal to its words and button', () => {
    expect(guardBanner('noTerminal', 'Terminal', null)).toMatchObject({ kind: 'guardNoTerminal', action: 'openTerminal' })
    expect(guardBanner('shell', null, 'zsh')).toMatchObject({ kind: 'guardNoTerminal' })
    expect(guardBanner('shell', 'Terminal', 'zsh')).toEqual({
      kind: 'guardShell',
      text: 'No agent is running in Terminal – start your agent there, then send again.',
      action: 'showTerminal'
    })
    expect(guardBanner('wrapper', 'Terminal', 'npx')).toEqual({
      kind: 'sendAnyway',
      text: 'Terminal is running npx – it may not be your agent. Send anyway?',
      action: 'sendAnyway'
    })
    expect(guardBanner('wrapper', 'Terminal', null).text).toBe(
      "Erfana can't tell what Terminal is running – it may not be your agent. Send anyway?"
    )
    expect(guardBanner('unknown', 'Terminal', 'npx').kind).toBe('sendAnyway')
  })

  it('tells a guard (it takes focus) from a pre-warning (it does not)', () => {
    expect(isGuardBanner(guardBanner('shell', 'Terminal', 'zsh'))).toBe(true)
    expect(isGuardBanner(guardBanner('noTerminal', null, null))).toBe(true)
    expect(isGuardBanner(guardBanner('unknown', 'Terminal', null))).toBe(true)
    expect(isGuardBanner(preWarning(null, null)!)).toBe(false)
    expect(isGuardBanner(preWarning('Terminal', { kind: 'shell', process: 'zsh' })!)).toBe(false)
  })
})
