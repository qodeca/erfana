// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import type { PickSummary } from '../../../stores/useBrowserPickStore'
import { SELECTION_NAME_MAX, SelectMenu, selectMenuActions, selectMenuLabel, selectionName, type SelectMenuProps } from './SelectMenu'
import { BROWSER_TEST_IDS } from './browserTestIds'

const SUMMARY: PickSummary = {
  name: 'button.cta',
  size: '176 × 32',
  ancestors: ['html', 'button.cta'],
  box: { x: 10, y: 20, width: 176, height: 32 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}

function renderMenu(overrides: Partial<SelectMenuProps> = {}) {
  const props: SelectMenuProps = { summary: SUMMARY, busy: null, x: 100, y: 80, onChoose: vi.fn(), onClose: vi.fn(), ...overrides }
  return { props, ...render(<SelectMenu {...props} />) }
}
const menu = () => screen.getByRole('menu')
const item = (name: string) => screen.getByRole('menuitem', { name: new RegExp(`^${name}`) })

describe('SelectMenu (#509; plan D7, D8, D31, D34)', () => {
  beforeEach(() => {
    const root = document.createElement('div')
    root.id = 'portal-root'
    document.body.appendChild(root)
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('names itself with the element label, never page text (025-FR-036), and draws no header (#530)', () => {
    expect(selectMenuLabel(SUMMARY)).toBe('button.cta, 176 × 32')
    renderMenu()
    // QG-8 UX-07: the name says the size as speech does ("by").
    expect(menu()).toHaveAccessibleName('button.cta, 176 by 32')
    expect(screen.queryByText('button.cta, 176 × 32')).not.toBeInTheDocument()
    expect(document.querySelector('.context-menu-header')).toBeNull()
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toHaveClass('erf-brw-select-surface')
  })

  it('lists the four browser prompts in template order, with their icons, no "…", first item focused (#530 A1, A2)', () => {
    expect(selectMenuActions().map(a => a.action)).toEqual(['explain', 'ask', 'change', 'prompt'])
    renderMenu()
    const names = within(menu()).getAllByRole('menuitem').map(el => el.textContent)
    expect(names).toEqual(['Explain', 'Ask', 'Change', 'Prompt'])
    const icons = within(menu()).getAllByRole('menuitem').map(el => el.querySelector('svg')?.getAttribute('class'))
    expect(icons).toEqual([
      expect.stringContaining('lucide-lightbulb'),
      expect.stringContaining('lucide-message-circle-question-mark'),
      expect.stringContaining('lucide-pencil'),
      expect.stringContaining('lucide-square-terminal')
    ])
    expect(item('Explain')).toHaveFocus()
    for (const { action } of selectMenuActions()) expect(screen.getByTestId(`${BROWSER_TEST_IDS.SELECT_MENU}-${action}`)).toBeInTheDocument()
  })

  it('plan D34: Up, Down, Home, End and a letter move between items – nothing refines', () => {
    const { props } = renderMenu()
    fireEvent.keyDown(item('Explain'), { key: 'ArrowDown' })
    expect(item('Ask')).toHaveFocus()
    fireEvent.keyDown(item('Ask'), { key: 'End' })
    expect(item('Prompt')).toHaveFocus()
    fireEvent.keyDown(item('Prompt'), { key: 'Home' })
    expect(item('Explain')).toHaveFocus()
    fireEvent.keyDown(item('Explain'), { key: 'ArrowUp' })
    expect(item('Prompt')).toHaveFocus()
    fireEvent.keyDown(item('Prompt'), { key: 'c' })
    expect(item('Change')).toHaveFocus()
    expect(props.onChoose).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('plan D8: choosing Ask calls onChoose only – never the close path, focus not moved', () => {
    const { props } = renderMenu()
    fireEvent.keyDown(item('Explain'), { key: 'ArrowDown' })
    fireEvent.keyDown(item('Ask'), { key: 'Enter' })
    expect(props.onChoose).toHaveBeenCalledExactlyOnceWith('ask')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(item('Ask')).toHaveFocus()
  })

  it('closes without sending on Esc, Tab and a click outside', () => {
    const { props } = renderMenu()
    fireEvent.keyDown(item('Explain'), { key: 'Escape' })
    fireEvent.keyDown(item('Explain'), { key: 'Tab' })
    fireEvent.mouseDown(document.body)
    expect(props.onClose).toHaveBeenCalledTimes(3)
    expect(props.onChoose).not.toHaveBeenCalled()
  })

  it('UAT U16: while Explain sends, the menu looks unchanged, and a second choice, Esc, Tab and a click outside do nothing', () => {
    const { props, rerender } = renderMenu()
    const before = menu().innerHTML
    fireEvent.click(item('Explain'))
    expect(props.onChoose).toHaveBeenCalledExactlyOnceWith('explain')
    rerender(<SelectMenu {...props} busy="explain" />)
    // Static: no greyed item and no line under a label while the send runs.
    expect(menu().innerHTML).toBe(before)
    for (const el of within(menu()).getAllByRole('menuitem')) expect(el).not.toHaveAttribute('aria-disabled')
    expect(menu().querySelector('.context-menu-reason')).toBeNull()
    expect(item('Explain')).toHaveFocus()
    fireEvent.keyDown(item('Explain'), { key: 'Escape' })
    fireEvent.keyDown(item('Explain'), { key: 'Tab' })
    fireEvent.mouseDown(document.body)
    fireEvent.click(item('Ask'))
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onChoose).toHaveBeenCalledOnce()
  })

  it('plan D31: a failed send re-enables the menu with focus still on Explain', () => {
    const { props, rerender } = renderMenu({ busy: 'explain' })
    rerender(<SelectMenu {...props} busy={null} />)
    expect(item('Explain')).not.toHaveAttribute('aria-disabled')
    expect(item('Explain')).toHaveFocus()
    fireEvent.keyDown(item('Explain'), { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  describe('the comment item (#530; wired by slice 13)', () => {
    it('none by default: the menu starts with Explain, no separator', () => {
      renderMenu()
      expect(within(menu()).getAllByRole('menuitem')[0]).toHaveTextContent('Explain')
      expect(within(menu()).queryByRole('separator')).not.toBeInTheDocument()
    })

    it('enabled: Add comment leads, a separator, then the prompts', () => {
      const open = vi.fn()
      renderMenu({ comment: { state: 'enabled', open } })
      const parts = [...menu().children].map(el => (el.getAttribute('role') === 'separator' ? '|' : el.textContent))
      expect(parts).toEqual(['Add comment', '|', 'Explain', 'Ask', 'Change', 'Prompt'])
      expect(item('Add comment').querySelector('svg.lucide-message-square-plus')).toBeInTheDocument()
      fireEvent.click(item('Add comment'))
      expect(open).toHaveBeenCalledOnce()
    })

    it('unavailable: Add comment is greyed out, does nothing, and has no reason line (owner, 2026-12-14)', () => {
      const { props } = renderMenu({ comment: { state: 'unavailable' } })
      const add = item('Add comment')
      expect(add).toHaveAttribute('aria-disabled', 'true')
      expect(add).toHaveTextContent(/^Add comment$/)
      expect(add).not.toHaveAttribute('aria-describedby')
      expect(add.querySelector('.context-menu-reason')).toBeNull()
      fireEvent.click(add)
      expect(props.onChoose).not.toHaveBeenCalled()
      expect(props.onClose).not.toHaveBeenCalled()
    })

    it('UAT U16: while a send runs, Add comment looks the same and a press on it does nothing', () => {
      const open = vi.fn()
      renderMenu({ comment: { state: 'enabled', open }, busy: 'explain' })
      expect(item('Add comment')).not.toHaveAttribute('aria-disabled')
      fireEvent.click(item('Add comment'))
      expect(open).not.toHaveBeenCalled()
    })
  })
})

describe('a pick for a selection (#530 "Click and selection")', () => {
  it('names the menu by the selected text, on one line and cut at a whole character', () => {
    const summary: PickSummary = { ...SUMMARY, selection: 'Dark\n  mode' }
    expect(selectMenuLabel(summary)).toBe('Selected text “Dark mode”')
    const long = 'x'.repeat(SELECTION_NAME_MAX + 5)
    expect(selectionName(long)).toBe(`Selected text “${'x'.repeat(SELECTION_NAME_MAX)}…”`)
    expect(selectionName('😀'.repeat(SELECTION_NAME_MAX + 1))).toBe(`Selected text “${'😀'.repeat(SELECTION_NAME_MAX)}…”`)
  })
})
