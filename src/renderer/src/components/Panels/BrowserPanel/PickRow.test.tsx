// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The pick row, icons only (#507, #508). What it used to say – the mode
 * label, the hover label, "Capturing…", "Page paused", held requests and the
 * notes – is the status bar's now (BrowserStatusBar.test.tsx).
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { IDLE_PICK, type BrowserPickTab, type PickSummary } from '../../../stores/useBrowserPickStore'
import { PickRow, type PickRowProps } from './PickRow'
import { BROWSER_TEST_IDS } from './browserTestIds'

const SUMMARY: PickSummary = {
  name: 'button.cta',
  size: '176 × 32',
  ancestors: ['html', 'button.cta'],
  box: { x: 0, y: 0, width: 1, height: 1 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}
const HELD: BrowserPickTab = { ...IDLE_PICK, on: true, capture: { captureId: 'a'.repeat(32), summary: SUMMARY, changedAt: null, afterNavigation: null, pickPoint: null } }

function renderRow(overrides: Partial<PickRowProps> = {}) {
  const props: PickRowProps = { pick: IDLE_PICK, live: true, onToggle: vi.fn(), ...overrides }
  return { props, ...render(<PickRow {...props} />) }
}

/** The row's visible text, skipping the tooltip bubble (drawn in the row's band but not part of the row). */
function visibleText(row: HTMLElement): string {
  const copy = row.cloneNode(true) as HTMLElement
  for (const tip of copy.querySelectorAll('[role="tooltip"]')) tip.remove()
  return (copy.textContent ?? '').trim()
}

describe('PickRow (025-FR-025, #507, #508)', () => {
  it('is a zone with one icon toggle named Select mode, its key and its tooltip – no text label', () => {
    const { props } = renderRow()
    const row = screen.getByRole('group', { name: 'Select mode and page width' })
    expect(row).toHaveAttribute('data-brw-zone', 'pick')
    const button = screen.getByRole('button', { name: 'Select mode' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Meta+E')
    expect(button.querySelector('svg.lucide-square-mouse-pointer')).not.toBeNull()
    // The tooltip shows on focus and hover (ToolbarTooltip), never as a native title. Its words are the name
    // and the key, already read, so it adds no description: no double read (QG-8 UX-06).
    expect(button).not.toHaveAttribute('title')
    expect(button.dataset.tip).toBe('Select mode (⌘E)')
    expect(button).not.toHaveAttribute('aria-description')
    expect(button).toHaveAccessibleDescription('')
    fireEvent.click(button)
    expect(props.onToggle).toHaveBeenCalledOnce()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('#508 holds no text node: only icon buttons, whatever the Select mode state', () => {
    const { rerender, props } = renderRow({ widthPreset: <button type="button" aria-label="Page width: Full width"><svg /></button> })
    const row = screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
    expect(visibleText(row)).toBe('')
    for (const pick of [{ ...IDLE_PICK, on: true }, { ...HELD, frozen: true }, { ...IDLE_PICK, on: true, capturing: true }, { ...IDLE_PICK, note: 'loadAPage' as const, noteSeq: 1 }]) {
      rerender(<PickRow {...props} pick={pick} surface={pick.capture === null ? 'none' : 'menu'} />)
      expect(visibleText(row)).toBe('')
    }
    expect(row.querySelector('[data-testid="browser-pick-status"]')).toBeNull()
  })

  it('puts the width preset last, after the spacer, and marks Select mode on', () => {
    const { rerender, props } = renderRow({ widthPreset: <button type="button" aria-label="Page width: Full width" /> })
    const row = screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
    const names = Array.from(row.querySelectorAll('button')).map(b => b.getAttribute('aria-label'))
    expect(names).toEqual(['Select mode', 'Page width: Full width'])
    expect(row.querySelector('.erf-brw-spacer')?.nextElementSibling).toHaveAttribute('aria-label', 'Page width: Full width')
    expect(row).not.toHaveAttribute('data-picking')
    rerender(<PickRow {...props} pick={{ ...IDLE_PICK, on: true }} />)
    expect(row).toHaveAttribute('data-picking', 'true')
    expect(screen.getByRole('button', { name: 'Select mode' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('marks data-surface while the Select menu or the dialog is open', () => {
    const { rerender, props } = renderRow({ pick: HELD })
    const row = screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
    expect(row).not.toHaveAttribute('data-surface')
    rerender(<PickRow {...props} surface="menu" />)
    expect(row).toHaveAttribute('data-surface', 'menu')
    rerender(<PickRow {...props} surface="dialog" />)
    expect(row).toHaveAttribute('data-surface', 'dialog')
    rerender(<PickRow {...props} surface="none" />)
    expect(row).not.toHaveAttribute('data-surface')
  })

  it('draws the toolbar tooltip in its band', () => {
    renderRow({ tooltip: <span role="tooltip">Reload (⌘R)</span> })
    expect(screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)).toContainElement(screen.getByRole('tooltip'))
  })

  it('marks Select mode unavailable without a live page, the reason in its tooltip and description', () => {
    renderRow({ live: false })
    const button = screen.getByRole('button', { name: 'Select mode' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button.dataset.tip).toBe('Load a page to use Select mode')
    expect(button).toHaveAccessibleDescription('Load a page to use Select mode')
  })

  it('shows nothing after a send: the row has no notice, Show terminal or Open capture (plan D24)', () => {
    renderRow({ pick: { ...IDLE_PICK, on: true } })
    expect(screen.queryByText(/Sent/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show terminal' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open capture' })).toBeNull()
  })
})
