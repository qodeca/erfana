// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { IDLE_PICK, type HeldCapture, type PickSummary } from '../../../stores/useBrowserPickStore'
import { menuAnchor, PickSurface } from './PickSurface'
import type { BrowserPick } from './useBrowserPick'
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
const CAPTURE: HeldCapture = { captureId: 'a'.repeat(32), summary: SUMMARY, changedAt: null, afterNavigation: null, pickPoint: null }

function pick(overrides: Partial<BrowserPick> = {}, capture: Partial<HeldCapture> = {}): BrowserPick {
  return {
    tab: { ...IDLE_PICK, on: true, capture: { ...CAPTURE, ...capture } },
    surface: 'menu',
    dialogAction: null,
    draft: '',
    busy: null,
    banner: null,
    bannerAnswer: 0,
    lastCapture: null,
    sent: null,
    togglePick: vi.fn(),
    close: vi.fn(),
    choose: vi.fn(),
    setDraft: vi.fn(),
    send: vi.fn(),
    bannerAction: vi.fn(),
    openCapture: vi.fn(),
    ...overrides
  }
}

const AREA = { left: 50, top: 100, width: 800, height: 600 } as DOMRect

function renderIn(value: BrowserPick, origin: { left: number; top: number } | null = null, visible = true) {
  return render(<PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => origin} visible={visible} />)
}

describe('menuAnchor (plan D12)', () => {
  it('a pointer confirm opens at the press point, from the page view origin', () => {
    expect(menuAnchor({ ...CAPTURE, pickPoint: { x: 30, y: 40 } }, AREA, 800, 100, { left: 60, top: 120 })).toEqual({ x: 90, y: 160 })
  })

  it('at a width preset narrower than the area, from the page view centred in it', () => {
    // A 400px page in the 800px area: the view starts 200px in.
    expect(menuAnchor({ ...CAPTURE, pickPoint: { x: 30, y: 40 } }, AREA, 400, 100, { left: 60, top: 120 })).toEqual({ x: 290, y: 160 })
  })

  it('without the view origin the page area stands in for it', () => {
    expect(menuAnchor({ ...CAPTURE, pickPoint: { x: 30, y: 40 } }, AREA, 800, 100, null)).toEqual({ x: 80, y: 140 })
  })

  it('a key confirm opens at the outline\'s lower-left corner on the still image', () => {
    // box 10,20 176×32 at 100 % on an 800px still filling the area: corner at (10, 52).
    expect(menuAnchor(CAPTURE, AREA, 800, 100, { left: 0, top: 0 })).toEqual({ x: 60, y: 152 })
  })

  it('scales the corner with the drawn zoom', () => {
    expect(menuAnchor(CAPTURE, AREA, 800, 50, null)).toEqual({ x: 55, y: 126 })
  })
})

describe('PickSurface', () => {
  beforeEach(() => {
    const root = document.createElement('div')
    root.id = 'portal-root'
    document.body.appendChild(root)
  })
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders nothing without a capture or a surface', () => {
    const { container } = renderIn(pick({ surface: 'none' }))
    expect(container).toBeEmptyDOMElement()
    renderIn(pick({ tab: { ...IDLE_PICK, on: true } }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens the Select menu for the held capture, routes a choice and closes on Esc', () => {
    const value = pick()
    renderIn(value, null)
    const menu = screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)
    expect(menu).toHaveAccessibleName('button.cta, 176 by 32')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Ask…' }))
    expect(value.choose).toHaveBeenCalledWith('ask')
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Explain' }), { key: 'Escape' })
    expect(value.close).toHaveBeenCalledWith('esc')
  })

  it('shows the dialog for a dialog action, and wires text, send and cancel', () => {
    const value = pick({ surface: 'dialog', dialogAction: 'change', draft: 'Blue' })
    renderIn(value)
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)).toBeInTheDocument()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Bluer' } })
    expect(value.setDraft).toHaveBeenCalledWith('Bluer')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(value.send).toHaveBeenCalledWith('change')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(value.close).toHaveBeenCalledWith('cancel')
  })

  it('passes the navigation since the pick to the dialog, and hides it with its tab', () => {
    const value = pick({ surface: 'dialog', dialogAction: 'ask' }, { afterNavigation: 'reload' })
    const { rerender } = renderIn(value)
    expect(screen.getByRole('status')).toHaveTextContent('The page reloaded')
    rerender(<PickSurface pick={value} image={null} zoomPercent={100} pageOrigin={() => null} visible={false} />)
    expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)).toBeNull()
  })
})
