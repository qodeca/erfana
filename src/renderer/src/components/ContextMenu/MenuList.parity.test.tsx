// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Parity (#530 plan slice 12, QG F13): one menu drawn by the DOM host and by
 * the menu layer's page from its model has the same roles, names, states,
 * shortcuts, icons and test ids – so a menu over a live page reads and
 * behaves as the same menu anywhere else.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Eraser, Smartphone, Trash2 } from 'lucide-react'
import { DomMenuHost } from './DomMenuHost'
import type { ContextMenuItem } from './contextMenuTypes'
import { toMenuModel } from './menuModel'
import { MenuSurfaceView } from '../../menuLayer/MenuSurface'

const ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const

const ITEMS: ContextMenuItem[] = [
  { label: 'Clear browsing data', icon: <Eraser {...ICON} />, iconName: 'eraser', action: vi.fn(), shortcut: '⌘⇧⌫', testId: 'clear' },
  { label: 'Phone landscape', icon: <Smartphone {...ICON} />, iconName: 'smartphone', iconTurned: true, action: vi.fn(), checked: true, checkKind: 'radio', radioMark: 'check' },
  { label: '', action: () => undefined, separator: true },
  { label: 'Disabled', action: vi.fn(), disabled: true, reason: 'Not while sending' },
  { label: 'Forget', icon: <Trash2 {...ICON} />, iconName: 'trash-2', action: vi.fn(), danger: true }
]

/** What a reader and a test see of a menu: roles, names, states, hints, test ids, icon presence and size. */
function surfaceOf(menu: HTMLElement): unknown {
  return {
    role: menu.getAttribute('role'),
    label: menu.getAttribute('aria-label'),
    items: Array.from(menu.children).map((item) => ({
      role: item.getAttribute('role'),
      text: item.querySelector('.context-menu-label')?.textContent ?? null,
      checked: item.getAttribute('aria-checked'),
      disabled: item.getAttribute('aria-disabled'),
      shortcut: item.querySelector('.context-menu-shortcut')?.textContent ?? null,
      reason: item.querySelector('.context-menu-reason')?.textContent ?? null,
      testId: item.getAttribute('data-testid'),
      className: item.className.replace(/\s+/g, ' ').trim(),
      icon: item.querySelector('.context-menu-icon svg')?.getAttribute('width') ?? null
    }))
  }
}

beforeEach(() => {
  const portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('menu parity: DOM host and layer page', () => {
  it('draw the same menu from the same items', () => {
    const dom = render(<DomMenuHost x={10} y={10} items={ITEMS} onClose={vi.fn()} ariaLabel="Page width" containerTestId="width-menu" />)
    const domSurface = surfaceOf(screen.getByRole('menu'))
    dom.unmount()

    const model = toMenuModel(ITEMS, { revision: 3, ariaLabel: 'Page width', initialFocus: 'first', dismissible: true, containerTestId: 'width-menu' })
    expect(model).not.toBeNull()
    if (model === null) return
    render(<MenuSurfaceView model={model} report={vi.fn()} />)
    expect(surfaceOf(screen.getByRole('menu'))).toEqual(domSurface)
  })

  it('the layer turns a landscape preset’s icon', () => {
    const model = toMenuModel(ITEMS, { revision: 0, initialFocus: 'first', dismissible: true })
    if (model === null) throw new Error('model')
    render(<MenuSurfaceView model={model} report={vi.fn()} />)
    const turned = within(screen.getByRole('menu')).getAllByRole('menuitemradio')[0].querySelector('svg')
    expect(turned).toHaveClass('erf-menu-layer__icon--turned')
  })

  it('the layer page reports its size for the revision, then an item, Escape and Tab – never runs an action', () => {
    const report = vi.fn()
    const model = toMenuModel(ITEMS, { revision: 5, initialFocus: 'first', dismissible: true })
    if (model === null) throw new Error('model')
    render(<MenuSurfaceView model={model} report={report} />)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ kind: 'size', revision: 5 }))
    fireEvent.click(screen.getByText('Forget'))
    expect(report).toHaveBeenLastCalledWith({ kind: 'chosen', revision: 5, index: 4 })
    fireEvent.click(screen.getByText('Disabled'))
    expect(report).toHaveBeenLastCalledWith({ kind: 'chosen', revision: 5, index: 4 })
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(report).toHaveBeenLastCalledWith({ kind: 'dismissed', revision: 5, reason: 'escape' })
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' })
    expect(report).toHaveBeenLastCalledWith({ kind: 'dismissed', revision: 5, reason: 'tab' })
    for (const item of ITEMS.filter((entry) => entry.separator !== true)) expect(item.action).not.toHaveBeenCalled()
  })

  it('a menu that may not be dismissed reports no Escape', () => {
    const report = vi.fn()
    const model = toMenuModel(ITEMS, { revision: 1, initialFocus: 'first', dismissible: false })
    if (model === null) throw new Error('model')
    render(<MenuSurfaceView model={model} report={report} />)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(report).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'dismissed' }))
  })
})
