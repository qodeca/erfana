// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * ContextMenu's `dismissible` (issue #509, plan D31): while the browser's
 * Explain sends from its Select menu, Escape, Tab and a click outside do
 * nothing and focus stays put; once the prop is back to true they close as
 * before. Without the prop the menu is dismissible as it always was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'

const ITEMS: ContextMenuItem[] = [{ label: 'Explain', action: vi.fn() }]

describe('ContextMenu dismissible', () => {
  let opener: HTMLButtonElement

  beforeEach(() => {
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('ignores Escape, Tab and a click outside while false, and leaves focus on the item', () => {
    const onClose = vi.fn()
    render(<ContextMenu x={10} y={10} items={ITEMS} onClose={onClose} onChosen={vi.fn()} dismissible={false} />)
    const item = screen.getByRole('menuitem', { name: 'Explain' })
    expect(item).toHaveFocus()

    fireEvent.keyDown(item, { key: 'Escape' })
    const tab = fireEvent.keyDown(item, { key: 'Tab' })
    fireEvent.mouseDown(document.body)

    expect(onClose).not.toHaveBeenCalled()
    // Tab is still consumed: it never walks out into the page behind the menu.
    expect(tab).toBe(false)
    expect(item).toHaveFocus()
    expect(opener).not.toHaveFocus()
  })

  it('closes again on each of them once it turns true', () => {
    const onClose = vi.fn()
    const { rerender } = render(<ContextMenu x={10} y={10} items={ITEMS} onClose={onClose} onChosen={vi.fn()} dismissible={false} />)
    rerender(<ContextMenu x={10} y={10} items={ITEMS} onClose={onClose} onChosen={vi.fn()} dismissible />)
    const item = screen.getByRole('menuitem', { name: 'Explain' })
    fireEvent.keyDown(item, { key: 'Escape' })
    fireEvent.keyDown(item, { key: 'Tab' })
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('defaults to dismissible: Escape closes and returns focus to the opener', () => {
    const onClose = vi.fn()
    render(<ContextMenu x={10} y={10} items={ITEMS} onClose={onClose} />)
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Explain' }), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
    expect(opener).toHaveFocus()
  })
})
