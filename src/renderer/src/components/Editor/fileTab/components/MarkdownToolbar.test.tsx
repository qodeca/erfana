// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The Markdown preview's toolbar: the comment tools, Find, Full width, Open as source and the exports – nothing that edits. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_IDS } from '../../../../constants/testids'
import { isMacOS } from '../../../../utils/platform'
import { MarkdownToolbar, type MarkdownToolbarProps } from './MarkdownToolbar'

vi.mock('../../../../utils/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../utils/platform')>()),
  isMacOS: vi.fn(() => true)
}))
const mockIsMacOS = vi.mocked(isMacOS)
const openSearch = vi.hoisted(() => vi.fn())
vi.mock('../../../../stores/useSearchStore', () => ({ useSearchStore: { getState: () => ({ openSearch }) } }))
vi.mock('../../../../utils/selectionHelpers', () => ({ getSelectedText: () => undefined }))

function createDefaultProps(overrides: Partial<MarkdownToolbarProps> = {}): MarkdownToolbarProps {
  return {
    isReloading: false,
    isExportingPdf: false,
    isExportingDocx: false,
    fullWidth: false,
    onToggleFullWidth: vi.fn(),
    onOpenAsSource: vi.fn(),
    onExportPdf: vi.fn(),
    onExportDocx: vi.fn(),
    ...overrides
  }
}

describe('MarkdownToolbar', () => {
  beforeEach(() => {
    openSearch.mockClear()
    mockIsMacOS.mockReturnValue(true)
  })
  afterEach(() => vi.restoreAllMocks())

  it('has no button that edits or shows the source in place', () => {
    render(<MarkdownToolbar {...createDefaultProps()} />)
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Find',
      'Full width',
      'Export to PDF',
      'Export to Word',
      'Open as source'
    ])
  })

  it.each([
    ['Full width', 'onToggleFullWidth'],
    ['Open as source', 'onOpenAsSource'],
    ['Export to PDF', 'onExportPdf'],
    ['Export to Word', 'onExportDocx']
  ] as const)('%s calls %s, once', (name, callback) => {
    const props = createDefaultProps()
    render(<MarkdownToolbar {...props} />)
    fireEvent.click(screen.getByRole('button', { name }))
    expect(props[callback]).toHaveBeenCalledOnce()
  })

  it('Find opens the search, and its tip has the shortcut of the platform (#143)', () => {
    mockIsMacOS.mockReturnValue(false)
    render(<MarkdownToolbar {...createDefaultProps()} />)
    const find = screen.getByRole('button', { name: 'Find' })
    expect(find).toHaveAttribute('data-tip', 'Find (Ctrl+F)')
    fireEvent.click(find)
    expect(openSearch).toHaveBeenCalledOnce()
  })

  it.each([
    ['Export to PDF', 'Export to Word', { isExportingPdf: true }],
    ['Export to Word', 'Export to PDF', { isExportingDocx: true }]
  ])('%s is off while it runs; %s stays on', (busy, other, state) => {
    render(<MarkdownToolbar {...createDefaultProps(state)} />)
    expect(screen.getByRole('button', { name: busy })).toBeDisabled()
    expect(screen.getByRole('button', { name: other })).toBeEnabled()
  })

  it('announces a reload in a live region that is always mounted (#70 / UX-1)', () => {
    const { rerender } = render(<MarkdownToolbar {...createDefaultProps()} />)
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()
    rerender(<MarkdownToolbar {...createDefaultProps({ isReloading: true })} />)
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toContainElement(screen.getByTestId(TEST_IDS.RELOAD_INDICATOR))
  })

  describe('#530 the app tooltip instead of a native title (audit A12)', () => {
    let portalRoot: HTMLElement
    beforeEach(() => {
      portalRoot = document.createElement('div')
      portalRoot.id = 'portal-root'
      document.body.appendChild(portalRoot)
      return () => portalRoot.remove()
    })

    it('no button carries a native title', () => {
      render(
        <MarkdownToolbar
          {...createDefaultProps({ commentTools: <button type="button" aria-label="Select mode" data-tip="Select mode (⌘E)" /> })}
        />
      )
      for (const button of screen.getAllByRole('button')) expect(button).not.toHaveAttribute('title')
    })

    it('shows a button’s tooltip on keyboard focus, in #portal-root', () => {
      vi.mocked(isMacOS).mockReturnValue(true)
      render(<MarkdownToolbar {...createDefaultProps()} />)
      act(() => screen.getByTestId(TEST_IDS.TOOLBAR_BTN_SEARCH).focus())
      const tip = screen.getByRole('tooltip')
      expect(tip).toHaveTextContent('Find ⌘F')
      expect(portalRoot).toContainElement(tip)
    })

    it('draws the tooltip for the preview’s comment tools, which sit in the row as pinned content', () => {
      render(
        <MarkdownToolbar
          {...createDefaultProps({ commentTools: <button type="button" aria-label="Select mode" data-tip="Select mode (⌘E)" /> })}
        />
      )
      act(() => screen.getByRole('button', { name: 'Select mode' }).focus())
      expect(screen.getByRole('tooltip')).toHaveTextContent('Select mode ⌘E')
    })

    it('in Select mode one Esc hides a focus tooltip and still reaches the panel', () => {
      const routed = vi.fn()
      render(
        <div onKeyDown={(event) => event.key === 'Escape' && !event.defaultPrevented && routed()}>
          <MarkdownToolbar {...createDefaultProps({ selectModeOn: true })} />
        </div>
      )
      const find = screen.getByTestId(TEST_IDS.TOOLBAR_BTN_SEARCH)
      act(() => find.focus())
      expect(screen.getByRole('tooltip')).toBeInTheDocument()
      fireEvent.keyDown(find, { key: 'Escape' })
      expect(screen.queryByRole('tooltip')).toBeNull()
      expect(routed).toHaveBeenCalledOnce()
    })
  })
})
