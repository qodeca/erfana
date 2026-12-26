// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { terminalHover, type HoveredFile } from '../services/terminalHover'
import { createTerminalFileLink } from './terminalFileLink'

vi.mock('../utils/platform', () => ({ isMacOS: () => true }))

const range = { start: { x: 1, y: 1 }, end: { x: 4, y: 1 } }

describe('createTerminalFileLink', () => {
  it('opens on a click, and leaves a right-click to the menu', () => {
    const open = vi.fn()
    const link = createTerminalFileLink({ range, text: 'a.md', path: '/t/a.md', open })
    link.activate(new MouseEvent('mouseup', { button: 2 }), 'a.md')
    link.activate(new MouseEvent('mouseup', { ctrlKey: true }), 'a.md')
    expect(open).not.toHaveBeenCalled()
    link.activate(new MouseEvent('mouseup'), 'a.md')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('is what the menu sees while the pointer is on it', () => {
    const open = vi.fn()
    const link = createTerminalFileLink({ range, text: 'a.md', path: null, open })
    link.hover!(new MouseEvent('mousemove'), 'a.md')
    expect(terminalHover.current).toMatchObject({ kind: 'file', text: 'a.md', path: null })
    ;(terminalHover.current as HoveredFile).open()
    expect(open).toHaveBeenCalledTimes(1)
    link.leave!(new MouseEvent('mousemove'), 'a.md')
    expect(terminalHover.current).toBeNull()
  })
})
