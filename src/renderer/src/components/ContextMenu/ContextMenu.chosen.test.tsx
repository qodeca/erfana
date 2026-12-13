// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * ContextMenu's `onChosen` (issue #509, plan D7): "an item was chosen" is a
 * separate callback from "the menu was closed", so the browser's Select menu
 * can open a dialog without running its close path. Without `onChosen` the
 * menu behaves as before: focus back to the opener, the action, then onClose.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'

describe('ContextMenu onChosen', () => {
  let opener: HTMLButtonElement

  beforeEach(() => {
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    opener = document.createElement('button')
    opener.textContent = 'opener'
    document.body.appendChild(opener)
    opener.focus()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('with onChosen, an item runs action then onChosen and never onClose', () => {
    const calls: string[] = []
    const action = vi.fn(() => calls.push('action'))
    const onChosen = vi.fn(() => calls.push('chosen'))
    const onClose = vi.fn()
    const item: ContextMenuItem = { label: 'Ask…', action }

    render(<ContextMenu x={10} y={10} items={[item]} onClose={onClose} onChosen={onChosen} />)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ask…' }))

    expect(calls).toEqual(['action', 'chosen'])
    expect(onChosen).toHaveBeenCalledTimes(1)
    expect(onChosen).toHaveBeenCalledWith(item)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('with onChosen, Enter on an item also runs action then onChosen and never onClose', () => {
    const action = vi.fn()
    const onChosen = vi.fn()
    const onClose = vi.fn()

    render(
      <ContextMenu x={10} y={10} items={[{ label: 'Explain', action }]} onClose={onClose} onChosen={onChosen} />
    )
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Explain' }), { key: 'Enter' })

    expect(action).toHaveBeenCalledTimes(1)
    expect(onChosen).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('focus is not moved to the opener before the action', () => {
    let focusedDuringAction: Element | null = null
    const action = vi.fn(() => {
      focusedDuringAction = document.activeElement
    })

    render(<ContextMenu x={10} y={10} items={[{ label: 'Ask…', action }]} onClose={vi.fn()} onChosen={vi.fn()} />)
    const item = screen.getByRole('menuitem', { name: 'Ask…' })
    expect(document.activeElement).toBe(item)

    fireEvent.click(item)

    expect(focusedDuringAction).toBe(item)
    expect(focusedDuringAction).not.toBe(opener)
    // The menu does not move focus after activation either: it stays mounted on the item.
    expect(document.activeElement).toBe(item)
  })

  it('unmount after a chosen item leaves focus where the action put it', () => {
    const field = document.createElement('textarea')
    document.body.appendChild(field)
    const action = vi.fn(() => field.focus())

    const { unmount } = render(
      <ContextMenu x={10} y={10} items={[{ label: 'Change…', action }]} onClose={vi.fn()} onChosen={vi.fn()} />
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change…' }))
    expect(document.activeElement).toBe(field)

    unmount()

    expect(document.activeElement).toBe(field)
  })

  it('unmount after a chosen item does not pull focus back to the opener even when it is still in the menu', () => {
    // The action moved nothing: the caller is expected to move focus before
    // unmounting, and the menu must not second-guess it by refocusing the opener.
    const { unmount } = render(
      <ContextMenu x={10} y={10} items={[{ label: 'Explain', action: vi.fn() }]} onClose={vi.fn()} onChosen={vi.fn()} />
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Explain' }))

    unmount()

    expect(document.activeElement).not.toBe(opener)
  })

  it('Esc still calls onClose and returns focus to the opener', () => {
    const onClose = vi.fn()
    const onChosen = vi.fn()
    render(
      <ContextMenu x={10} y={10} items={[{ label: 'Ask…', action: vi.fn() }]} onClose={onClose} onChosen={onChosen} />
    )

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onChosen).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(opener)
  })

  it('Tab still calls onClose', () => {
    const onClose = vi.fn()
    const onChosen = vi.fn()
    render(
      <ContextMenu x={10} y={10} items={[{ label: 'Ask…', action: vi.fn() }]} onClose={onClose} onChosen={onChosen} />
    )

    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Ask…' }), { key: 'Tab' })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onChosen).not.toHaveBeenCalled()
  })

  it('an outside click still calls onClose', () => {
    const onClose = vi.fn()
    const onChosen = vi.fn()
    render(
      <ContextMenu x={10} y={10} items={[{ label: 'Ask…', action: vi.fn() }]} onClose={onClose} onChosen={onChosen} />
    )

    fireEvent.mouseDown(document.body)

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onChosen).not.toHaveBeenCalled()
  })

  it('disabled items call neither', () => {
    const action = vi.fn()
    const onChosen = vi.fn()
    const onClose = vi.fn()
    render(
      <ContextMenu
        x={10}
        y={10}
        items={[{ label: 'Prompt…', action, disabled: true }]}
        onClose={onClose}
        onChosen={onChosen}
      />
    )
    const item = screen.getByRole('menuitem', { name: 'Prompt…' })

    fireEvent.click(item)
    fireEvent.keyDown(item, { key: 'Enter' })
    fireEvent.keyDown(item, { key: ' ' })

    expect(action).not.toHaveBeenCalled()
    expect(onChosen).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("without onChosen, behaviour is today's: restoreFocus before the action, onClose after", () => {
    const calls: string[] = []
    let focusedDuringAction: Element | null = null
    const action = vi.fn(() => {
      focusedDuringAction = document.activeElement
      calls.push('action')
    })
    const onClose = vi.fn(() => calls.push('close'))

    const { unmount } = render(<ContextMenu x={10} y={10} items={[{ label: 'Ask…', action }]} onClose={onClose} />)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ask…' }))

    expect(focusedDuringAction).toBe(opener)
    expect(calls).toEqual(['action', 'close'])
    unmount()
    expect(document.activeElement).toBe(opener)
  })
})
