// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser status bar (#508; design docs/designs/select-mode/README.md
 * § Browser status bar; Status bar card, proposed – interactive items). The
 * address chips' assertions moved here with their buttons (zoom, pop-up
 * blocked), and the pick row's status assertions with its words.
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))

import { IDLE_PICK, useBrowserPickStore, type BrowserPickTab, type PickSummary, type PickTabView } from '../../../stores/useBrowserPickStore'
import { BrowserStatusBar, POPUP_NAME, type BrowserStatusBarProps } from './BrowserStatusBar'
import { browserState } from './__test__/browserState'
import { BROWSER_TEST_IDS } from './browserTestIds'

const TAB = 'browser-tab-1'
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

function props(overrides: Partial<BrowserStatusBarProps> = {}): BrowserStatusBarProps {
  return {
    tabId: TAB,
    pick: IDLE_PICK,
    place: 'page',
    heldRequests: 0,
    state: browserState(),
    popupBlocked: false,
    addressRef: createRef(),
    onResetZoom: vi.fn(),
    onShowPopupRow: vi.fn(),
    ...overrides
  }
}

const bar = (): HTMLElement => screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)
const item = (id: string): HTMLElement | null => bar().querySelector<HTMLElement>(`[data-status-item="${id}"]`)
const shownIds = (): string[] => [...bar().querySelectorAll('[data-status-item]')].map(node => node.getAttribute('data-status-item') ?? '')
const hover = (label: string): void => act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'highlight', label }))

afterEach(() => {
  act(() => useBrowserPickStore.getState().forget(TAB))
})

describe('BrowserStatusBar (#508)', () => {
  it('is always rendered, empty at full height, with nothing focusable and no live role', () => {
    render(<BrowserStatusBar {...props()} />)
    expect(bar()).toHaveClass('erf-status-bar')
    expect(shownIds()).toEqual([])
    expect(bar().textContent).toBe('')
    expect(screen.queryByRole('toolbar')).toBeNull()
    expect(bar().querySelector('button, [tabindex]')).toBeNull()
    expect(bar()).not.toHaveAttribute('aria-live')
    expect(bar().querySelector('[aria-live], [role="status"], [role="log"], [role="alert"]')).toBeNull()
  })

  it('shows the Select label for where focus is, in browserSelectLabel\'s words (plan D20)', () => {
    const { rerender } = render(<BrowserStatusBar {...props({ pick: { ...IDLE_PICK, on: true } })} />)
    expect(item('select')).toHaveTextContent('Select mode · Esc to leave')
    for (const [place, words] of [
      ['toolbar', 'Esc returns to the page'],
      ['toolbarDialog', 'Esc returns to the dialog'],
      ['menu', 'Esc closes the menu'],
      ['dialog', 'Esc or Cancel closes the dialog'],
      ['out', 'Select mode · click the page to continue'],
      ['outMenuClosed', 'Select mode · click the page to continue'],
      ['outDialog', 'Select mode · click the page to continue']
    ] as const) {
      rerender(<BrowserStatusBar {...props({ pick: HELD, place })} />)
      expect(item('select'), place).toHaveTextContent(words)
    }
    rerender(<BrowserStatusBar {...props()} />)
    expect(item('select')).toBeNull()
  })

  it('shows the hover label in Select mode only, read from the store, and never says it', () => {
    const { rerender } = render(<BrowserStatusBar {...props({ pick: { ...IDLE_PICK, on: true } })} />)
    hover('a.link 40 × 12')
    expect(item('hover')).toHaveTextContent('a.link 40 × 12')
    expect(item('hover')).toHaveClass('erf-brw-statusbar__item--hover')
    rerender(<BrowserStatusBar {...props()} />)
    expect(item('hover')).toBeNull()
  })

  it('says Capturing… while a capture is taken and Page paused while the page is frozen – no "Still image"', () => {
    const { rerender } = render(<BrowserStatusBar {...props({ pick: { ...IDLE_PICK, on: true, capturing: true } })} />)
    expect(item('capture')).toHaveTextContent('Capturing…')
    rerender(<BrowserStatusBar {...props({ pick: { ...HELD, frozen: true }, place: 'menu' })} />)
    expect(item('capture')).toHaveTextContent('Page paused')
    rerender(<BrowserStatusBar {...props({ pick: HELD, place: 'menu' })} />)
    expect(item('capture')).toBeNull()
    expect(bar()).not.toHaveTextContent('Still image')
  })

  it('shows the waiting site requests, the width preset, the scale and Width only when each applies', () => {
    const { rerender } = render(<BrowserStatusBar {...props({ heldRequests: 1 })} />)
    expect(item('held')).toHaveTextContent('1 site request waiting')
    rerender(<BrowserStatusBar {...props({ heldRequests: 3, state: browserState({ widthPreset: 'phoneLandscape', fitScale: 0.72, deviceNote: 'widthOnly' }) })} />)
    expect(item('held')).toHaveTextContent('3 site requests waiting')
    expect(item('preset')).toHaveTextContent('Phone landscape, 844px')
    expect(item('scale')).toHaveTextContent('72%')
    expect(item('widthOnly')).toHaveTextContent('Width only')
    // Full width, not scaled, device mode running: none of the three.
    rerender(<BrowserStatusBar {...props()} />)
    expect(shownIds()).toEqual([])
  })

  it('shows a note for its time, then clears it in the store; the 4 s and 2 s timings are kept', () => {
    vi.useFakeTimers()
    try {
      act(() => useBrowserPickStore.getState().showNote(TAB, 'loadAPage'))
      const pick = (): PickTabView => useBrowserPickStore.getState().byTab.get(TAB) ?? IDLE_PICK
      const { rerender } = render(<BrowserStatusBar {...props({ pick: pick() })} />)
      expect(item('note')).toHaveTextContent('Load a page to use Select mode')
      act(() => vi.advanceTimersByTime(3999))
      expect(pick().note).toBe('loadAPage')
      act(() => vi.advanceTimersByTime(1))
      expect(pick().note).toBeNull()
      act(() => useBrowserPickStore.getState().showNote(TAB, 'pageMoved'))
      rerender(<BrowserStatusBar {...props({ pick: pick() })} />)
      expect(item('note')).toHaveTextContent('The page moved – click again')
      act(() => vi.advanceTimersByTime(2000))
      expect(pick().note).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows nothing after a send (plan D24)', () => {
    render(<BrowserStatusBar {...props({ pick: { ...IDLE_PICK, on: true } })} />)
    expect(bar()).not.toHaveTextContent('Sent')
  })
})

describe('BrowserStatusBar buttons (#508 D14, M10; moved from the address chips)', () => {
  it('zoom resets the zoom and names its key; pop-up blocked moves focus to the pop-up row', () => {
    const onResetZoom = vi.fn()
    const onShowPopupRow = vi.fn()
    render(<BrowserStatusBar {...props({ state: browserState({ zoomPercent: 150 }), popupBlocked: true, onResetZoom, onShowPopupRow })} />)
    const zoom = screen.getByRole('button', { name: '150% zoom, reset to 100%' })
    expect(zoom).toHaveTextContent('150%')
    expect(zoom).toHaveAttribute('aria-keyshortcuts', 'Meta+0')
    // QG-8 UX-06: the bubble shows the shortcut; the name and aria-keyshortcuts already say it, so no description.
    expect(zoom.dataset.tip).toBe('Reset zoom to 100% (⌘0)')
    expect(zoom).not.toHaveAttribute('aria-description')
    fireEvent.click(zoom)
    expect(onResetZoom).toHaveBeenCalledTimes(1)
    const popup = screen.getByRole('button', { name: POPUP_NAME })
    // The full form's visible words start the name, so speech input still matches it.
    expect(popup).toHaveTextContent('Pop-up blocked')
    expect(POPUP_NAME.startsWith('Pop-up blocked')).toBe(true)
    fireEvent.click(popup)
    expect(onShowPopupRow).toHaveBeenCalledTimes(1)
    // No camera, microphone or screen chip (025-FR-019).
    expect(screen.queryByText(/camera|microphone|screen|is using your/i)).toBeNull()
  })

  it('hides zoom on an Erfana page and at 100%', () => {
    const { rerender } = render(<BrowserStatusBar {...props({ state: browserState({ zoomPercent: 150, erfanaPage: 'crashed' }) })} />)
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<BrowserStatusBar {...props({ state: browserState({ zoomPercent: 100 }) })} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('puts the buttons in one toolbar named Browser status – one Tab stop, the arrows moving between them', async () => {
    render(<BrowserStatusBar {...props({ state: browserState({ zoomPercent: 150 }), popupBlocked: true })} />)
    await act(async () => undefined)
    const cluster = screen.getByRole('toolbar', { name: 'Browser status' })
    expect(cluster).toHaveAttribute('data-brw-zone', 'status')
    const zoom = screen.getByRole('button', { name: /zoom/ })
    const popup = screen.getByRole('button', { name: POPUP_NAME })
    expect([zoom.tabIndex, popup.tabIndex]).toEqual([0, -1])
    // Text items stay outside the cluster, as plain text.
    expect(cluster.querySelectorAll('[data-status-item]')).toHaveLength(2)
    act(() => zoom.focus())
    fireEvent.keyDown(zoom, { key: 'ArrowRight' })
    expect(popup).toHaveFocus()
    expect([zoom.tabIndex, popup.tabIndex]).toEqual([-1, 0])
    fireEvent.keyDown(popup, { key: 'ArrowRight' })
    expect(zoom).toHaveFocus()
    fireEvent.keyDown(zoom, { key: 'End' })
    expect(popup).toHaveFocus()
  })

  it('hands focus to the address field when a focused button goes, never to the page body', () => {
    const addressRef = createRef<HTMLInputElement>()
    const Host = ({ zoom }: { zoom: number }): JSX.Element => (
      <>
        <input ref={addressRef} aria-label="Address" />
        <BrowserStatusBar {...props({ addressRef, state: browserState({ zoomPercent: zoom }) })} />
      </>
    )
    const { rerender } = render(<Host zoom={150} />)
    act(() => screen.getByRole('button', { name: /zoom/ }).focus())
    rerender(<Host zoom={100} />)
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveFocus()
    expect(screen.queryByRole('toolbar')).toBeNull()
  })
})

describe('BrowserStatusBar fit – measured, not set by a width (#508 "Narrow tabs", M11)', () => {
  /** Laid out at 7px a character, gaps of 8px, 24px for an icon-only button and 24px of padding. */
  function contentWidth(node: HTMLElement): number {
    const items = [...node.querySelectorAll<HTMLElement>('[data-status-item]')]
    const widths = items.map(entry => (entry.getAttribute('data-icon-only') === 'true' ? 24 : (entry.textContent ?? '').length * 7))
    return widths.reduce((sum, width) => sum + width, 0) + Math.max(0, items.length - 1) * 8 + 24
  }
  let room = 1280
  let observers: Array<() => void> = []

  beforeEach(() => {
    room = 1280
    observers = []
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('erf-brw-statusbar') ? Math.max(room, contentWidth(this)) : 0
    })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('erf-brw-statusbar') ? room : 0
    })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observers.push(callback)
        }
        observe(): void {}
        disconnect(): void {}
      }
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const WORST: Partial<BrowserStatusBarProps> = {
    pick: { ...HELD, frozen: true, note: 'pageChanged', noteSeq: 1 },
    place: 'page',
    heldRequests: 2,
    state: browserState({ widthPreset: 'phoneLandscape', fitScale: 0.72, deviceNote: 'widthOnly', zoomPercent: 125 }),
    popupBlocked: true
  }
  const LONG_CLASSES = 'button.cta-primary-large.pricing-card__button.is-highlighted 120 × 40'

  it('shows every item in full where they fit (a wide tab)', () => {
    room = 1600
    render(<BrowserStatusBar {...props(WORST)} />)
    hover('button.cta 120 × 40')
    expect(shownIds()).toEqual(['select', 'note', 'hover', 'capture', 'held', 'preset', 'scale', 'widthOnly', 'zoom', 'popup'])
    expect(bar()).toHaveAttribute('data-fit-level', '0')
  })

  it('at 360px with a long-class element: the hover label sheds classes, the droppable items go, nothing is cut', () => {
    room = 360
    render(<BrowserStatusBar {...props({ ...WORST, heldRequests: 0, state: browserState(), popupBlocked: false, pick: { ...IDLE_PICK, on: true } })} />)
    hover(LONG_CLASSES)
    // Classes shed from the end until it fits; tag and size stay.
    expect(item('hover')).toHaveTextContent(/^button(\.[\w-]+)* 120 × 40$/)
    expect(item('hover')?.textContent?.length).toBeLessThan(LONG_CLASSES.length)
    expect(contentWidth(bar())).toBeLessThanOrEqual(room)
    // Every word shown is whole: each item reads one of its own forms, never a cut.
    expect(LONG_CLASSES.startsWith((item('hover')?.textContent ?? '').replace(' 120 × 40', ''))).toBe(true)
    expect(item('select')).toHaveTextContent('Select mode · Esc to leave')
  })

  it('at 400px in the worst case: everything droppable gone, pop-up an icon with its tooltip, short forms, hover label last', () => {
    room = 400
    render(<BrowserStatusBar {...props(WORST)} />)
    hover(LONG_CLASSES)
    expect(shownIds()).toEqual(['select', 'note', 'capture', 'popup'])
    expect(item('select')).toHaveTextContent('Select · Esc')
    expect(item('note')).toHaveTextContent('Page changed – select again')
    expect(item('capture')).toHaveTextContent('Paused')
    const popup = screen.getByRole('button', { name: POPUP_NAME })
    expect(popup).toHaveAttribute('data-icon-only', 'true')
    expect(popup).toHaveTextContent('')
    // The app tooltip repeats the name, so it adds no description (design § Pop-up blocked, icon only).
    expect(popup).toHaveAttribute('data-tip', POPUP_NAME)
    expect(popup).not.toHaveAttribute('aria-description')
    expect(contentWidth(bar())).toBeLessThanOrEqual(room)
  })

  it('undoes the steps in reverse when room comes back, the hover label first', () => {
    room = 400
    render(<BrowserStatusBar {...props(WORST)} />)
    hover('button.cta 120 × 40')
    expect(item('hover')).toBeNull()
    room = 1600
    act(() => observers.forEach(callback => callback()))
    expect(shownIds()).toEqual(['select', 'note', 'hover', 'capture', 'held', 'preset', 'scale', 'widthOnly', 'zoom', 'popup'])
    expect(bar()).toHaveAttribute('data-fit-level', '0')
  })

  it('hands focus to the address field when the focused zoom button drops for room', () => {
    const addressRef = createRef<HTMLInputElement>()
    render(
      <>
        <input ref={addressRef} aria-label="Address" />
        <BrowserStatusBar {...props({ ...WORST, addressRef })} />
      </>
    )
    act(() => screen.getByRole('button', { name: /zoom/ }).focus())
    room = 400
    act(() => observers.forEach(callback => callback()))
    expect(screen.queryByRole('button', { name: /zoom/ })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Address' })).toHaveFocus()
  })
})
