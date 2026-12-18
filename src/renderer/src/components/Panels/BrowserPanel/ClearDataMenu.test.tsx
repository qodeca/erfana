// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ClearDataMenu, clearDataItems } from './ClearDataMenu'

let portalRoot: HTMLDivElement
beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
})
afterEach(() => {
  cleanup()
  portalRoot.remove()
})

describe('ClearDataMenu (#530 slice 10, frame #row2-clear)', () => {
  it('is an icon dropdown named Clear data – eraser and caret, no text – with the app tooltip, not a title', () => {
    render(<ClearDataMenu clearData={vi.fn()} forget={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Clear data' })
    expect(button).toHaveTextContent('')
    expect(button).toHaveClass('erf-brw-drop')
    expect(button.querySelector('svg.lucide-eraser')).not.toBeNull()
    expect(button.querySelector('svg.erf-brw-drop__caret')).not.toBeNull()
    expect(button).toHaveAttribute('data-tip', 'Clear data')
    expect(button).not.toHaveAttribute('title')
    expect(button).toHaveAttribute('aria-haspopup', 'menu')
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens two items, no "…" on either, the danger one last with trash-2; each opens its confirm dialog', () => {
    const clearData = vi.fn()
    const forget = vi.fn()
    render(<ClearDataMenu clearData={clearData} forget={forget} />)
    const button = screen.getByRole('button', { name: 'Clear data' })
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const items = screen.getAllByRole('menuitem')
    expect(items.map(item => item.textContent)).toEqual(['Clear browsing data', "Forget this project's browser data"])
    expect(items.every(item => !(item.textContent ?? '').includes('…'))).toBe(true)
    expect(items[1].querySelector('svg.lucide-trash-2, svg.lucide-trash2')).not.toBeNull()
    fireEvent.click(items[0])
    expect(clearData).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.keyDown(button, { key: 'ArrowDown' })
    fireEvent.click(screen.getByRole('menuitem', { name: "Forget this project's browser data" }))
    expect(forget).toHaveBeenCalledOnce()
  })

  it('marks the forget item as the danger item, last, for the "…" menu too', () => {
    const items = clearDataItems({ clearData: vi.fn(), forget: vi.fn() })
    expect(items.map(item => [item.label, item.danger === true])).toEqual([
      ['Clear browsing data', false],
      ["Forget this project's browser data", true]
    ])
  })

  it('opens over the still image and lets it go on close', () => {
    const still = { open: vi.fn((show: () => void) => show()), close: vi.fn() }
    render(<ClearDataMenu clearData={vi.fn()} forget={vi.fn()} still={still} />)
    const button = screen.getByRole('button', { name: 'Clear data' })
    fireEvent.click(button)
    expect(still.open).toHaveBeenCalledOnce()
    expect(screen.getByRole('menu', { name: 'Clear data' })).toBeInTheDocument()
    fireEvent.click(button)
    expect(still.close).toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
  })
})
