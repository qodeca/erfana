// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import type { PickSummary } from '../../../stores/useBrowserPickStore'
import { SelectMenu, selectMenuActions, selectMenuLabel, SENDING_REASON, type SelectMenuProps } from './SelectMenu'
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

  it('names itself and heads itself with the element label, never page text (025-FR-036)', () => {
    expect(selectMenuLabel(SUMMARY)).toBe('button.cta, 176 × 32')
    renderMenu()
    // QG-8 UX-07: the name says the size as speech does ("by"); the header still shows the ×.
    expect(menu()).toHaveAccessibleName('button.cta, 176 by 32')
    expect(screen.getByText('button.cta, 176 × 32')).toBeInTheDocument()
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toHaveTextContent('button.cta, 176 × 32')
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toHaveClass('erf-brw-select-surface')
  })

  it('lists the four browser prompts in template order, first item focused', () => {
    expect(selectMenuActions().map(a => a.action)).toEqual(['explain', 'ask', 'change', 'prompt'])
    renderMenu()
    const names = within(menu()).getAllByRole('menuitem').map(el => el.textContent)
    expect(names).toEqual(['Explain', 'Ask…', 'Change…', 'Prompt…'])
    expect(item('Explain')).toHaveFocus()
    for (const { action } of selectMenuActions()) expect(screen.getByTestId(`${BROWSER_TEST_IDS.SELECT_MENU}-${action}`)).toBeInTheDocument()
  })

  it('plan D34: Up, Down, Home, End and a letter move between items – nothing refines', () => {
    const { props } = renderMenu()
    fireEvent.keyDown(item('Explain'), { key: 'ArrowDown' })
    expect(item('Ask…')).toHaveFocus()
    fireEvent.keyDown(item('Ask…'), { key: 'End' })
    expect(item('Prompt…')).toHaveFocus()
    fireEvent.keyDown(item('Prompt…'), { key: 'Home' })
    expect(item('Explain')).toHaveFocus()
    fireEvent.keyDown(item('Explain'), { key: 'ArrowUp' })
    expect(item('Prompt…')).toHaveFocus()
    fireEvent.keyDown(item('Prompt…'), { key: 'c' })
    expect(item('Change…')).toHaveFocus()
    expect(props.onChoose).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('plan D8: choosing Ask… calls onChoose only – never the close path, focus not moved', () => {
    const { props } = renderMenu()
    fireEvent.keyDown(item('Explain'), { key: 'ArrowDown' })
    fireEvent.keyDown(item('Ask…'), { key: 'Enter' })
    expect(props.onChoose).toHaveBeenCalledExactlyOnceWith('ask')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(item('Ask…')).toHaveFocus()
  })

  it('closes without sending on Esc, Tab and a click outside', () => {
    const { props } = renderMenu()
    fireEvent.keyDown(item('Explain'), { key: 'Escape' })
    fireEvent.keyDown(item('Explain'), { key: 'Tab' })
    fireEvent.mouseDown(document.body)
    expect(props.onClose).toHaveBeenCalledTimes(3)
    expect(props.onChoose).not.toHaveBeenCalled()
  })

  it('plan D31: while Explain sends, every item is unavailable, Explain says why, and Esc, Tab and a click outside do nothing', () => {
    const { props, rerender } = renderMenu()
    fireEvent.click(item('Explain'))
    expect(props.onChoose).toHaveBeenCalledExactlyOnceWith('explain')
    rerender(<SelectMenu {...props} busy="explain" />)
    for (const el of within(menu()).getAllByRole('menuitem')) expect(el).toHaveAttribute('aria-disabled', 'true')
    expect(item('Explain')).toHaveTextContent(SENDING_REASON)
    expect(item('Ask…')).not.toHaveTextContent(SENDING_REASON)
    expect(item('Explain')).toHaveFocus()
    fireEvent.keyDown(item('Explain'), { key: 'Escape' })
    fireEvent.keyDown(item('Explain'), { key: 'Tab' })
    fireEvent.mouseDown(document.body)
    fireEvent.click(item('Ask…'))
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
})
