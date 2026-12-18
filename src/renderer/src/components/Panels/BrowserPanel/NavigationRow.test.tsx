// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { NavigationRow, type NavigationRowProps } from './NavigationRow'
import { browserState } from './__test__/browserState'
import type { BrowserTabState } from '../../../stores/useBrowserTabStore'

function props(
  state: BrowserTabState | null,
  patch: Partial<NavigationRowProps> = {}
): NavigationRowProps {
  return {
    state,
    addressRef: createRef<HTMLInputElement>(),
    onBack: vi.fn(),
    onForward: vi.fn(),
    onReload: vi.fn(),
    onStop: vi.fn(),
    onSubmitAddress: vi.fn(async () => true),
    onAddressEscape: vi.fn(),
    onAddressEdit: vi.fn(),
    errorId: null,
    ...patch
  }
}

afterEach(() => {
  cleanup()
})

describe('NavigationRow', () => {
  it('names the group; with no history Back and Forward are aria-disabled, not disabled, and their tooltip says why (QG-9 D-d)', () => {
    const p = props(null)
    render(<NavigationRow {...p} />)
    expect(screen.getByRole('group', { name: 'Navigation' })).not.toHaveAttribute('aria-describedby')
    const back = screen.getByRole('button', { name: 'Back' })
    const forward = screen.getByRole('button', { name: 'Forward' })
    for (const button of [back, forward]) {
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).not.toBeDisabled()
    }
    // Toolbar tooltips are the control's description and `data-tip`, never a native title (025-AC-065).
    expect(back).toHaveAttribute('data-tip', 'Back – no earlier page')
    expect(back).toHaveAccessibleDescription('Back – no earlier page')
    expect(forward).toHaveAccessibleDescription('Forward – no later page')
    expect(back).not.toHaveAttribute('title')
    // They keep focus, and a press does nothing.
    act(() => back.focus())
    expect(back).toHaveFocus()
    fireEvent.click(back)
    fireEvent.click(forward)
    expect(p.onBack).not.toHaveBeenCalled()
    expect(p.onForward).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Reload' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Meta+R'
    )
  })

  it('runs Back, Forward and Reload, and shows Stop while loading', () => {
    const p = props(browserState({ canGoBack: true, canGoForward: true }))
    const { rerender } = render(<NavigationRow {...p} />)
    expect(screen.getByRole('group', { name: 'Navigation' })).not.toHaveAttribute(
      'aria-describedby'
    )
    expect(screen.getByRole('button', { name: 'Back' })).toHaveAccessibleDescription('Back (⌘[)')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(
      [p.onBack, p.onForward, p.onReload].every(
        fn => vi.mocked(fn).mock.calls.length === 1
      )
    ).toBe(true)

    rerender(<NavigationRow {...p} state={browserState({ loading: true })} />)
    const stop = screen.getByRole('button', { name: 'Stop loading' })
    expect(stop).not.toHaveAttribute('aria-keyshortcuts')
    fireEvent.click(stop)
    expect(p.onStop).toHaveBeenCalledOnce()
  })

  it('keeps focus on Back when it disables itself – no hand-off, nothing drops to the document (QG-9 D-d)', () => {
    const p = props(browserState({ canGoBack: true, canGoForward: false }))
    const { rerender } = render(<NavigationRow {...p} />)
    act(() => screen.getByRole('button', { name: 'Back' }).focus())
    rerender(
      <NavigationRow {...p} state={browserState({ canGoBack: false, canGoForward: false })} />
    )
    const back = screen.getByRole('button', { name: 'Back' })
    expect(back).toHaveFocus()
    expect(back).toHaveAttribute('aria-disabled', 'true')
  })

  it('#530 UAT 5: holds Back, Forward, Reload and the address bar – nothing else, in that order', () => {
    render(<NavigationRow {...props(browserState({ canGoBack: true, canGoForward: true, devToolsOpen: true }))} />)
    const order = Array.from(screen.getByRole('group').querySelectorAll('button, input')).map(el =>
      el.getAttribute('aria-label')
    )
    expect(order).toEqual(['Back', 'Forward', 'Reload', 'Address and search'])
    for (const gone of ['Open in system browser', 'DevTools', 'Show DevTools', 'More', 'More actions']) {
      expect(screen.queryByRole('button', { name: gone }), gone).toBeNull()
    }
    // Nothing folds any more: the row carries no fold steps.
    expect(screen.getByRole('group', { name: 'Navigation' })).not.toHaveAttribute('data-fold')
    expect(document.querySelector('[data-fold-step]')).toBeNull()
  })
})

describe('NavigationRow – icons only (#508)', () => {
  it('shows no visible text besides the address field, and every button has an accessible name and a tooltip', () => {
    render(<NavigationRow {...props(browserState({ canGoBack: true, canGoForward: true, zoomPercent: 150 }))} />)
    const group = screen.getByRole('group', { name: 'Navigation' })
    const buttons = [...group.querySelectorAll('button')]
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) {
      // An icon only: its words are its name, never text drawn on it.
      expect(button.textContent, button.getAttribute('aria-label') ?? '').toBe('')
      expect(button).toHaveAccessibleName()
      expect(button.getAttribute('data-tip'), button.getAttribute('aria-label') ?? '').toBeTruthy()
    }
    // Zoom is on the second row; a blocked pop-up is its strip row (#530).
    expect(screen.queryByRole('button', { name: /zoom/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Pop-up/ })).toBeNull()
  })
})
