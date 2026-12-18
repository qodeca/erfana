// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { guardOf, verdictOfRead } from './promptGuard'

describe('promptGuard (#530 slice 4, QG A8)', () => {
  it('refuses a bare shell and no terminal only', () => {
    expect(guardOf({ kind: 'shell', process: 'zsh' })).toEqual({ kind: 'shell', process: 'zsh' })
    expect(guardOf({ kind: 'noTerminal' })).toEqual({ kind: 'noTerminal', process: null })
  })

  it('passes an agent, a wrapper and an unknown foreground (owner decision 2026-12-14, SEC-2)', () => {
    expect(guardOf({ kind: 'agent', process: 'qwen' })).toBeNull()
    for (const wrapper of ['ssh', 'sudo', 'tmux', 'screen']) expect(guardOf({ kind: 'wrapper', process: wrapper })).toBeNull()
    expect(guardOf({ kind: 'unknown', process: null })).toBeNull()
    expect(guardOf({ kind: 'unknown', process: null, fresh: false })).toBeNull()
  })

  it('reads a foreground into a verdict', () => {
    expect(verdictOfRead(null)).toEqual({ kind: 'noTerminal' })
    expect(verdictOfRead({ kind: 'shell', name: '-zsh' })).toEqual({ kind: 'shell', process: 'zsh' })
    expect(verdictOfRead({ kind: 'program', name: '/usr/local/bin/node' })).toEqual({ kind: 'agent', process: 'node' })
    // A shell that is not the terminal's own is still a shell by name (a bare nested shell)
    expect(verdictOfRead({ kind: 'program', name: 'bash' })).toEqual({ kind: 'shell', process: 'bash' })
    expect(verdictOfRead({ kind: 'program', name: 'tmux' })).toEqual({ kind: 'wrapper', process: 'tmux' })
    expect(verdictOfRead({ kind: 'program', name: ' ' })).toEqual({ kind: 'unknown', process: null })
    expect(verdictOfRead({ kind: 'unknown', fresh: false })).toEqual({ kind: 'unknown', process: null, fresh: false })
  })

  it('refuses the less common shells by name (#530 QG-7 S3)', () => {
    for (const shell of ['ash', 'mksh', 'yash', 'oksh', 'loksh', 'xonsh', 'elvish', 'busybox']) {
      const verdict = verdictOfRead({ kind: 'program', name: `/usr/bin/${shell}` })
      expect(verdict).toEqual({ kind: 'shell', process: shell })
      expect(guardOf(verdict)).toEqual({ kind: 'shell', process: shell })
    }
  })

  it('names the wider wrappers as wrappers by their foreground name, and still sends to them (#530 QG-7 S1)', () => {
    const wrappers = ['docker', 'podman', 'kubectl', 'mosh', 'mosh-client', 'su', 'doas', 'script', 'zellij', 'byobu', 'distrobox', 'distrobox-enter', 'vagrant', 'poetry']
    for (const name of wrappers) {
      const verdict = verdictOfRead({ kind: 'program', name: `/usr/local/bin/${name}` })
      expect(verdict).toEqual({ kind: 'wrapper', process: name })
      expect(guardOf(verdict)).toBeNull()
    }
  })
})
