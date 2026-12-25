// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's violet label in the browser tab (#530 "The violet label",
 * #browser-on, #browser-note, #browser-away, #browser-menu; QG M6): words per
 * place, the toolbar read as outside the page, no label while Select mode is
 * off or a dialog is open, the 4 s note, and the measured fit.
 */
import { act, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDLE_PICK, useBrowserPickStore, type BrowserPickTab, type PickSummary } from '../../../stores/useBrowserPickStore'
import { SelectLabelRow, type SelectLabelRowProps } from './SelectLabelRow'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { useMenuLayerStatus } from '../../../services/menuLayer/menuLayerStatus'
import { useOverlayOccluderStore } from '../../../stores/useOverlayOccluderStore'

const gateway = vi.hoisted(() => ({ selectLabel: vi.fn() }))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))

const TAB = 'browser-tab-1'
const ON: BrowserPickTab = { ...IDLE_PICK, on: true }
const SUMMARY: PickSummary = {
  name: 'article.card',
  size: '344 × 193',
  ancestors: ['html', 'article.card'],
  box: { x: 0, y: 0, width: 1, height: 1 },
  atTop: false,
  atStart: true,
  gone: false,
  changedAfterPick: false
}
const HELD: BrowserPickTab = {
  ...ON,
  capture: { captureId: 'a'.repeat(32), summary: SUMMARY, changedAt: null, afterNavigation: null, pickPoint: null, still: { data: new Uint8Array(4), width: 1, height: 1 } }
}
const CSS = readFileSync(join(__dirname, 'SelectLabelRow.css'), 'utf8')

/** The row's width in the test; 0 is "not laid out yet", where the longest form is drawn. */
let rowWidth = 0

function show(props: Partial<SelectLabelRowProps> & { tab?: BrowserPickTab; hover?: string | null } = {}): void {
  const { tab = ON, hover = null, ...rest } = props
  useBrowserPickStore.setState({ byTab: new Map([[TAB, { ...tab, label: hover }]]) })
  render(<SelectLabelRow tabId={TAB} pick={tab} place="page" {...rest} />)
}

const label = (): HTMLElement | null => screen.queryByTestId(BROWSER_TEST_IDS.SELECT_LABEL)

beforeEach(() => {
  rowWidth = 0
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('erf-brw-select-label-row') ? rowWidth : 0
  })
  // jsdom has no canvas: the fit measures one font size per character.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  gateway.selectLabel.mockReset()
  useMenuLayerStatus.setState({ menu: false, toast: false, label: false })
  vi.restoreAllMocks()
  vi.useRealTimers()
  useBrowserPickStore.setState({ byTab: new Map() })
  useOverlayOccluderStore.getState().reset()
})

describe('SelectLabelRow', () => {
  it('draws nothing while Select mode is off', () => {
    show({ tab: IDLE_PICK, hover: 'article.card 344 × 193' })
    expect(label()).toBeNull()
    expect(document.querySelector('.erf-brw-select-label-row')).toBeNull()
  })

  it('names the outlined element in the browser\'s words and the key that gets out (#browser-on)', () => {
    show({ hover: 'article.card 344 × 193' })
    expect(label()).toHaveTextContent('Select mode · article.card 344 × 193 · Esc to leave')
  })

  it('says "Esc closes the menu" with the Select menu open – one label, not two (#browser-menu, N1)', () => {
    show({ tab: HELD, place: 'menu', hover: 'article.card 344 × 193' })
    expect(label()).toHaveTextContent(/^Esc closes the menu$/)
    expect(screen.getAllByText(/Esc/)).toHaveLength(1)
  })

  it('has no label while a dialog is open; its row keeps its height so the page does not move', () => {
    show({ tab: HELD, place: 'dialog' })
    expect(label()).toBeNull()
    expect(document.querySelector('.erf-brw-select-label--none')).toHaveAttribute('aria-hidden', 'true')
  })

  it.each(['out', 'toolbar', 'outMenuClosed'] as const)('says "click the page to continue" with focus at %s (#browser-away, QG M6)', place => {
    show({ place, hover: 'article.card 344 × 193' })
    expect(label()).toHaveTextContent(/^Select mode · click the page to continue$/)
  })

  it('a note takes the target\'s place for 4 s, then the target comes back (#browser-note)', () => {
    vi.useFakeTimers()
    const tab = { ...ON, note: 'pageMoved' as const, noteSeq: 1 }
    useBrowserPickStore.setState({ byTab: new Map([[TAB, { ...tab, label: 'article.card 344 × 193' }]]) })
    const view = render(<SelectLabelRow tabId={TAB} pick={tab} place="page" />)
    expect(label()).toHaveTextContent('Select mode · the page moved – click again · Esc to leave')
    act(() => vi.advanceTimersByTime(3999))
    expect(useBrowserPickStore.getState().byTab.get(TAB)?.note).toBe('pageMoved')
    act(() => vi.advanceTimersByTime(1))
    const after = useBrowserPickStore.getState().byTab.get(TAB) ?? IDLE_PICK
    expect(after.note).toBeNull()
    view.rerender(<SelectLabelRow tabId={TAB} pick={after} place="page" />)
    expect(label()).toHaveTextContent('Select mode · article.card 344 × 193 · Esc to leave')
  })

  it('says "Capturing…" while a capture is taken', () => {
    show({ tab: { ...ON, capturing: true } })
    expect(label()).toHaveTextContent('Select mode · capturing… · Esc to leave')
  })

  it('says "Page paused" for 4 s as the page freezes, once per Select session, like "Capturing…" (QG-9 D-c)', () => {
    vi.useFakeTimers()
    try {
      useBrowserPickStore.setState({ byTab: new Map([[TAB, { ...HELD, label: 'article.card 344 × 193' }]]) })
      const view = render(<SelectLabelRow tabId={TAB} pick={HELD} place="page" />)
      const frozen = { ...HELD, frozen: true }
      view.rerender(<SelectLabelRow tabId={TAB} pick={frozen} place="page" />)
      expect(label()).toHaveTextContent('Select mode · page paused · Esc to leave')
      act(() => vi.advanceTimersByTime(3999))
      expect(label()).toHaveTextContent('page paused')
      act(() => vi.advanceTimersByTime(1))
      expect(label()).toHaveTextContent('Select mode · article.card 344 × 193 · Esc to leave')
      // A second freeze in the same session says nothing in the label.
      view.rerender(<SelectLabelRow tabId={TAB} pick={HELD} place="page" />)
      view.rerender(<SelectLabelRow tabId={TAB} pick={frozen} place="page" />)
      expect(label()).not.toHaveTextContent('page paused')
      // A new session shows it again; the page running again takes it away at once.
      view.rerender(<SelectLabelRow tabId={TAB} pick={{ ...HELD, on: false, capture: null }} place="page" />)
      view.rerender(<SelectLabelRow tabId={TAB} pick={HELD} place="page" />)
      view.rerender(<SelectLabelRow tabId={TAB} pick={frozen} place="page" />)
      expect(label()).toHaveTextContent('page paused')
      view.rerender(<SelectLabelRow tabId={TAB} pick={HELD} place="page" />)
      expect(label()).not.toHaveTextContent('page paused')
    } finally {
      vi.useRealTimers()
    }
  })

  it('with the menu open, the label stays "Esc closes the menu" while the page is paused – one label (N1)', () => {
    show({ tab: { ...HELD, frozen: true }, place: 'menu' })
    expect(label()).toHaveTextContent(/^Esc closes the menu$/)
  })

  it('drops whole items when the row is narrow – classes first, "Esc to leave" never – and never cuts a word', () => {
    // 16px per character (jsdom's default font size); the gutter and the padding are tokens jsdom does not resolve.
    const fits = (text: string): number => text.length * 16 + 2
    rowWidth = fits('Select mode · article 344 × 193 · Esc to leave')
    show({ hover: 'article.card 344 × 193' })
    // New forms are measured against the laid-out row: the id and the classes leave, the tag and size stay.
    act(() => useBrowserPickStore.setState({ byTab: new Map([[TAB, { ...ON, label: 'article#a.card 344 × 193' }]]) }))
    expect(label()?.textContent).toBe('Select mode · article 344 × 193 · Esc to leave')
    expect(label()?.textContent).toMatch(/Esc to leave$/)
  })

  it('is the previews\' label: UI font, violet-active fill, square, display only', () => {
    const rule = CSS.slice(CSS.indexOf('.erf-brw-select-label {'))
    expect(rule).toContain('font-family: var(--font-sans)')
    expect(rule).toContain('background-color: var(--color-brand-violet-active)')
    expect(rule).toContain('pointer-events: none')
    expect(rule).toContain('white-space: nowrap')
    expect(CSS).not.toMatch(/--font-mono/)
  })

  describe('over the page (#530 slice 12 step 10, D14)', () => {
    describe('a menu open in the label\'s place', () => {
      const LABEL_PLACE = { left: 580, top: 150, width: 200, height: 14 }
      const WORDS = 'Select mode · Esc to leave'
      /** Menus register and leave through the store, which tells its readers on the next microtask. */
      const menus = async (change: (store: ReturnType<typeof useOverlayOccluderStore.getState>) => void): Promise<void> => {
        await act(async () => change(useOverlayOccluderStore.getState()))
      }
      beforeEach(() => {
        useMenuLayerStatus.setState({ menu: true, toast: true, label: true })
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: LABEL_PLACE.left, y: LABEL_PLACE.top, width: LABEL_PLACE.width, height: LABEL_PLACE.height }))
        show()
        expect(gateway.selectLabel).toHaveBeenLastCalledWith(TAB, WORDS)
      })

      it('takes the label away while the menu lies over it, and puts it back when the menu closes', async () => {
        let menu = 0
        await menus((store) => (menu = store.register('menu', { left: 544, top: 145, width: 268, height: 185 })))
        expect(gateway.selectLabel).toHaveBeenLastCalledWith(TAB, null)
        await menus((store) => store.release(menu))
        expect(gateway.selectLabel).toHaveBeenLastCalledWith(TAB, WORDS)
      })

      it('keeps the label under a menu that opens elsewhere or only touches its edge', async () => {
        await menus((store) => {
          store.register('menu', { left: 620, top: 335, width: 140, height: 90 })
          store.register('menu', { left: 580, top: 164, width: 140, height: 90 })
        })
        expect(gateway.selectLabel).toHaveBeenCalledTimes(1)
      })
    })

    beforeEach(() => {
      useMenuLayerStatus.setState({ menu: true, toast: true, label: true })
    })

    it('sends the fitted words to main and keeps a hidden row of no height', () => {
      rowWidth = 900
      show({ hover: 'article.card 344 × 193' })
      expect(gateway.selectLabel).toHaveBeenLastCalledWith(TAB, 'Select mode · article.card 344 × 193 · Esc to leave')
      const row = screen.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL_ROW)
      expect(row).toHaveClass('erf-brw-select-label-row--over')
      expect(row).toHaveAttribute('aria-hidden', 'true')
      expect(CSS).toMatch(/\.erf-brw-select-label-row--over\s*\{[^}]*block-size:\s*0/)
    })

    it('takes the label away while a dialog is open, and when the row goes', () => {
      rowWidth = 900
      show({ tab: HELD, place: 'dialog' })
      expect(gateway.selectLabel).toHaveBeenLastCalledWith(TAB, null)
    })

    it('sends nothing while the layer cannot place a label: the row is drawn as before', () => {
      useMenuLayerStatus.setState({ menu: false, toast: false, label: false })
      rowWidth = 900
      show({ hover: 'article.card 344 × 193' })
      expect(gateway.selectLabel).not.toHaveBeenCalled()
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL_ROW)).not.toHaveClass('erf-brw-select-label-row--over')
    })
  })
})
