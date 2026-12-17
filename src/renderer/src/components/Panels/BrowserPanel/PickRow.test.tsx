// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tab's second row (#530 slice 10; design § Row 2, frames
 * #browser-off, #row2-*): Select mode · Find in page, Page width ▾ · Open last
 * capture, DevTools, Open in system browser · Clear data ▾ · and Zoom − % +
 * pinned at the right end. jsdom does no layout, so the row never overflows
 * here; the "…" behaviour is ToolbarOverflow's own tests and the e2e.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { IDLE_PICK, type BrowserPickTab, type PickSummary } from '../../../stores/useBrowserPickStore'
import { NO_CAPTURE_REASON, NO_PAGE_REASON, PickRow, type PickRowActions, type PickRowProps } from './PickRow'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { browserState } from './__test__/browserState'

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
const HELD: BrowserPickTab = { ...IDLE_PICK, on: true, capture: { captureId: 'a'.repeat(32), summary: SUMMARY, changedAt: null, afterNavigation: null, pickPoint: null, still: { data: new Uint8Array(4), width: 1, height: 1 } } }

/** Every name on the row, in order (design § Routine choices "Row 2 order"). */
const ROW_ORDER = [
  'Select mode',
  'Find in page',
  'Page width: Full width',
  'Open last capture',
  'DevTools',
  'Open in system browser',
  'Clear data',
  'Zoom out',
  '100% zoom, reset to 100%',
  'Zoom in'
]

function actions(): PickRowActions {
  return {
    find: vi.fn(),
    widthPreset: vi.fn(),
    openLastCapture: vi.fn(),
    devTools: vi.fn(),
    openInSystemBrowser: vi.fn(async () => undefined),
    clearData: vi.fn(),
    forget: vi.fn(),
    zoom: vi.fn()
  }
}

function renderRow(overrides: Partial<PickRowProps> = {}) {
  const props: PickRowProps = { pick: IDLE_PICK, live: true, onToggle: vi.fn(), state: browserState(), actions: actions(), ...overrides }
  return { props, ...render(<PickRow {...props} />) }
}

const row = (): HTMLElement => screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
const names = (): Array<string | null> => [...row().querySelectorAll('button')].map(b => b.getAttribute('aria-label'))

let portalRoot: HTMLDivElement
beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
})
afterEach(() => portalRoot.remove())

describe('PickRow – the second row (#530 slice 10, UAT 5)', () => {
  it('holds every page action in the design’s order, Select mode first and the zoom trio last', () => {
    renderRow()
    expect(screen.getByRole('group', { name: 'Page tools' })).toBe(row())
    expect(row()).toHaveAttribute('data-brw-zone', 'pick')
    expect(names()).toEqual(ROW_ORDER)
  })

  it('separates the groups – Select mode · Find, width · capture, DevTools, system browser · Clear data – and pins zoom after a spacer', () => {
    renderRow()
    const separated = [...row().querySelectorAll('.erf-toolbar-overflow__slot--separated button')].map(b => b.getAttribute('aria-label'))
    expect(separated).toEqual(['Find in page', 'Open last capture', 'Clear data'])
    const zoom = row().querySelector('[data-overflow-id="zoom"]')
    expect(zoom).toHaveAttribute('data-overflow-kind', 'pinned')
    expect(zoom?.previousElementSibling).toHaveAttribute('data-overflow-kind', 'spacer')
  })

  it('#530 UAT 4: draws no text but the zoom percent; every button carries the app tooltip, never a native title', () => {
    renderRow({ pick: { ...HELD, frozen: true }, surface: 'menu', state: browserState({ widthPreset: 'phone', fitScale: 0.5, zoomPercent: 125 }) })
    const copy = row().cloneNode(true) as HTMLElement
    copy.querySelector('.erf-brw-zoom__pct')?.remove()
    expect((copy.textContent ?? '').trim()).toBe('')
    for (const button of row().querySelectorAll('button')) {
      expect(button, button.getAttribute('aria-label') ?? '').not.toHaveAttribute('title')
      expect(button.getAttribute('data-tip'), button.getAttribute('aria-label') ?? '').toBeTruthy()
    }
  })

  it('toggles Select mode with its key named, and marks it on', () => {
    const { props, rerender } = renderRow()
    const button = screen.getByRole('button', { name: 'Select mode' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Meta+E')
    expect(button.querySelector('svg.lucide-square-mouse-pointer')).not.toBeNull()
    // Its words are the name and the key, already read: no double read (QG-8 UX-06).
    expect(button.dataset.tip).toBe('Select mode (⌘E)')
    expect(button).toHaveAccessibleDescription('')
    fireEvent.click(button)
    expect(props.onToggle).toHaveBeenCalledOnce()
    expect(row()).not.toHaveAttribute('data-picking')
    rerender(<PickRow {...props} pick={{ ...IDLE_PICK, on: true }} />)
    expect(row()).toHaveAttribute('data-picking', 'true')
    expect(screen.getByRole('button', { name: 'Select mode' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('without a page: Select mode, Find, the system browser and zoom wait with their reasons, still reached by the keyboard', () => {
    const { props } = renderRow({ live: false, state: browserState({ erfanaPage: 'empty', committedUrl: null, origin: null }) })
    const select = screen.getByRole('button', { name: 'Select mode' })
    expect(select).toHaveAttribute('aria-disabled', 'true')
    expect(select).toHaveAccessibleDescription('Load a page to use Select mode')
    // Its press still reaches the toggle, which shows "Load a page to use Select mode".
    fireEvent.click(select)
    expect(props.onToggle).toHaveBeenCalledOnce()
    for (const name of ['Find in page', 'Open in system browser']) {
      const button = screen.getByRole('button', { name })
      expect(button, name).toHaveAttribute('aria-disabled', 'true')
      expect(button, name).not.toBeDisabled()
      expect(button.dataset.tip, name).toContain(NO_PAGE_REASON)
      fireEvent.click(button)
    }
    expect(props.actions.find).not.toHaveBeenCalled()
    expect(props.actions.openInSystemBrowser).not.toHaveBeenCalled()
  })

  it('Open last capture waits with its reason until the first send, then opens that capture', () => {
    const { props, rerender } = renderRow()
    const capture = screen.getByRole('button', { name: 'Open last capture' })
    expect(capture).toHaveAttribute('aria-disabled', 'true')
    expect(capture).toHaveAccessibleDescription(`Open last capture – ${NO_CAPTURE_REASON}`)
    expect(capture.querySelector('svg.lucide-history')).not.toBeNull()
    fireEvent.click(capture)
    expect(props.actions.openLastCapture).not.toHaveBeenCalled()
    rerender(<PickRow {...props} lastCapture="/captures/ctx.md" />)
    expect(screen.getByRole('button', { name: 'Open last capture' })).not.toHaveAttribute('aria-disabled')
    fireEvent.click(screen.getByRole('button', { name: 'Open last capture' }))
    expect(props.actions.openLastCapture).toHaveBeenCalledWith('/captures/ctx.md')
  })

  it('runs Find and DevTools, and names DevTools "Show DevTools" while it is open', () => {
    const { props, rerender } = renderRow()
    fireEvent.click(screen.getByRole('button', { name: 'Find in page' }))
    expect(props.actions.find).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Find in page' })).toHaveAccessibleDescription('Find in page (⌘F)')
    fireEvent.click(screen.getByRole('button', { name: 'DevTools' }))
    expect(props.actions.devTools).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'DevTools' })).toHaveAccessibleDescription('DevTools (F12)')
    rerender(<PickRow {...props} state={browserState({ devToolsOpen: true })} />)
    expect(screen.getByRole('button', { name: 'Show DevTools' })).toHaveAccessibleDescription('Show DevTools (F12)')
  })

  it('Open in system browser is busy while main answers, then ready again', async () => {
    let answer: () => void = () => undefined
    const acts = { ...actions(), openInSystemBrowser: vi.fn(() => new Promise<void>(resolve => (answer = resolve))) }
    renderRow({ actions: acts })
    const button = screen.getByRole('button', { name: 'Open in system browser' })
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(button)
    expect(acts.openInSystemBrowser).toHaveBeenCalledOnce()
    await act(async () => answer())
    expect(screen.getByRole('button', { name: 'Open in system browser' })).not.toHaveAttribute('aria-busy')
  })

  it('marks data-surface while the Select menu or the dialog is open, and the width dropdown says why it waits', () => {
    const { rerender, props } = renderRow({ pick: HELD })
    expect(row()).not.toHaveAttribute('data-surface')
    rerender(<PickRow {...props} surface="menu" />)
    expect(row()).toHaveAttribute('data-surface', 'menu')
    expect(screen.getByRole('button', { name: /^Page width: / })).toHaveAttribute('aria-disabled', 'true')
    rerender(<PickRow {...props} surface="dialog" />)
    expect(row()).toHaveAttribute('data-surface', 'dialog')
    rerender(<PickRow {...props} surface="none" />)
    expect(row()).not.toHaveAttribute('data-surface')
    expect(screen.getByRole('button', { name: /^Page width: / })).not.toHaveAttribute('aria-disabled')
  })

  it('opens Clear data under its button and each item opens its confirm dialog', () => {
    const { props } = renderRow()
    fireEvent.click(screen.getByRole('button', { name: 'Clear data' }))
    fireEvent.click(screen.getByRole('menuitem', { name: "Forget this project's browser data" }))
    expect(props.actions.forget).toHaveBeenCalledOnce()
  })

  it('zooms from the trio at the right end', () => {
    const { props } = renderRow({ state: browserState({ zoomPercent: 125 }) })
    fireEvent.click(screen.getByRole('button', { name: '125% zoom, reset to 100%' }))
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(vi.mocked(props.actions.zoom).mock.calls.map(c => c[0])).toEqual(['reset', 'in'])
  })

  it('shows nothing after a send: the row has no notice, Show terminal or Open capture (plan D24)', () => {
    renderRow({ pick: { ...IDLE_PICK, on: true } })
    expect(screen.queryByText(/Sent/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show terminal' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open capture' })).toBeNull()
  })
})
