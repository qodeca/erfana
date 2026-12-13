// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { IDockviewPanelProps } from 'dockview'

const gateway = vi.hoisted(() => ({
  navigate: vi.fn(),
  history: vi.fn(async () => undefined),
  devTools: vi.fn(async () => undefined),
  suggest: vi.fn(async (): Promise<{ rows: Array<{ url: string }> }> => ({ rows: [] })),
  toolbarFocus: vi.fn(),
  onForwardedKey: vi.fn(() => () => undefined),
  onFocus: vi.fn(() => () => undefined),
  pickMode: vi.fn(async () => undefined),
  closePick: vi.fn(async () => undefined),
  pickSurface: vi.fn(async () => undefined),
  targetStatus: vi.fn(async () => ({ kind: 'agent', process: 'claude', fresh: true }))
}))
const lifecycle = vi.hoisted(() => ({ ensureBrowserTab: vi.fn() }))
const focusPage = vi.hoisted(() => vi.fn())
const pageFocusOptions = vi.hoisted(() => ({ onFocused: undefined as undefined | (() => void) }))
const toast = vi.hoisted(() => vi.fn())

vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../services/browser/browserTabLifecycle', () => lifecycle)
vi.mock('./useBrowserBounds', () => ({ useBrowserBounds: () => ({ pushBounds: () => true }) }))
vi.mock('./useBrowserPageFocus', () => ({
  useBrowserPageFocus: (options: { onFocused?: () => void }) => {
    pageFocusOptions.onFocused = options.onFocused
    return focusPage
  }
}))
vi.mock('../../../utils/toastHelpers', () => ({ showErrorToast: toast, showInfoToast: vi.fn() }))
vi.mock('../../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))
vi.mock('../../../utils/logger', () => ({
  logger: { warn: vi.fn(), debug: vi.fn(), error: vi.fn(), info: vi.fn() }
}))

import { BrowserPanel } from './BrowserPanel'
import { useBrowserTabStore } from '../../../stores/useBrowserTabStore'
import { useBrowserPickStore, type PickSummary } from '../../../stores/useBrowserPickStore'
import { useBrowserStillStore } from '../../../stores/useBrowserStillStore'
import type { BrowserPanelParams } from '../../../utils/openBrowserTab'
import { browserState } from './__test__/browserState'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { TOOLTIP_HOVER_DELAY_MS } from './ToolbarTooltip'
import { ANNOUNCE_ON } from '../../../../../shared/selectMode/selectModeCopy'

const PANEL = 'browser-panel-1'
const TAB = 'browser-tab-1'

function renderPanel(params: Partial<BrowserPanelParams> = {}): {
  close: ReturnType<typeof vi.fn>
  setVisible: (isVisible: boolean) => void
} {
  const close = vi.fn()
  const visibility = new Set<(event: { isVisible: boolean }) => void>()
  const api = {
    id: PANEL,
    close,
    isVisible: true,
    onDidVisibilityChange: (listener: (event: { isVisible: boolean }) => void) => {
      visibility.add(listener)
      return { dispose: () => visibility.delete(listener) }
    },
    group: { panels: [], activePanel: undefined }
  }
  const props = {
    params: { panelId: PANEL, ...params },
    api,
    containerApi: {}
  } as unknown as IDockviewPanelProps<BrowserPanelParams>
  render(<BrowserPanel {...props} />)
  const setVisible = (isVisible: boolean): void => {
    api.isVisible = isVisible
    act(() => visibility.forEach(listener => listener({ isVisible })))
  }
  return { close, setVisible }
}

function host(patch: Parameters<typeof browserState>[0] = {}): void {
  act(() => {
    useBrowserTabStore.getState().attach(PANEL, TAB)
    useBrowserTabStore.getState().applyState(browserState(patch))
  })
}

beforeEach(() => {
  lifecycle.ensureBrowserTab.mockResolvedValue({ tabId: TAB })
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0)
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  // jsdom draws no canvas: the still image's picture is not under test here.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  useBrowserTabStore.setState({
    byTab: new Map(),
    tabByPanel: new Map(),
    unhosted: new Map(),
    closing: new Set(),
    localAddresses: []
  })
})

describe('BrowserPanel', () => {
  it('opens its tab and, as a new tab, shows the empty page with the address bar focused', async () => {
    renderPanel({ focusAddress: true })
    expect(lifecycle.ensureBrowserTab).toHaveBeenCalledWith(PANEL, undefined)
    host({ erfanaPage: 'empty', committedUrl: null, origin: null, title: '' })
    await act(async () => undefined)
    expect(screen.getByRole('combobox', { name: 'Address and search' })).toHaveFocus()
    expect(screen.getByText(/Load your app, then click/)).toBeInTheDocument()
    expect(screen.getByTestId(BROWSER_TEST_IDS.PANEL)).toHaveAttribute('data-browser-tab-id', TAB)
  })

  it('lets go of the address field once the page has focus, so its formatted display shows', async () => {
    renderPanel()
    host()
    await act(async () => undefined)
    const field = screen.getByRole('combobox', { name: 'Address and search' })
    act(() => field.focus())
    expect(field).toHaveFocus()
    act(() => useBrowserTabStore.getState().setPageFocused(TAB, true))
    expect(field).not.toHaveFocus()
    expect(document.querySelector('.erf-brw-address__display')).not.toBeNull()

    // Main reporting the focus it was asked for (after Enter or Esc) releases the field too.
    act(() => useBrowserTabStore.getState().setPageFocused(TAB, false))
    act(() => field.focus())
    act(() => pageFocusOptions.onFocused?.())
    expect(field).not.toHaveFocus()
  })

  it('keeps focus on a toolbar control other than the address field when the page is focused', async () => {
    renderPanel()
    host()
    await act(async () => undefined)
    const more = screen.getByRole('button', { name: 'More' })
    act(() => more.focus())
    act(() => useBrowserTabStore.getState().setPageFocused(TAB, true))
    expect(more).toHaveFocus()
  })

  it('adopts a page-opened tab', () => {
    renderPanel({ tabId: 'browser-tab-5' })
    expect(lifecycle.ensureBrowserTab).toHaveBeenCalledWith(PANEL, 'browser-tab-5')
  })

  it('closes itself with a toast when main refuses the tab', async () => {
    lifecycle.ensureBrowserTab.mockResolvedValue({ error: 'No project is open' })
    const { close } = renderPanel()
    await act(async () => undefined)
    expect(toast).toHaveBeenCalledWith("Browser tab couldn't open", 'No project is open')
    expect(close).toHaveBeenCalled()
  })

  it('loads typed text and moves focus to the page once it shows', async () => {
    gateway.navigate.mockResolvedValue({ ok: true })
    renderPanel()
    host({ erfanaPage: 'empty', committedUrl: null })
    const field = screen.getByRole('combobox', { name: 'Address and search' })
    fireEvent.change(field, { target: { value: 'localhost:5173' } })
    await act(async () => fireEvent.keyDown(field, { key: 'Enter' }))
    expect(gateway.navigate).toHaveBeenCalledWith({
      tabId: TAB,
      input: 'localhost:5173',
      source: 'address'
    })
    expect(focusPage).toHaveBeenCalledWith(true)
  })

  it('shows a refusal under the row, linked to the field, until the next edit', async () => {
    gateway.navigate.mockResolvedValue({ refused: 'scheme' })
    renderPanel()
    host()
    const field = screen.getByRole('combobox', { name: 'Address and search' })
    fireEvent.change(field, { target: { value: 'javascript:alert(1)' } })
    await act(async () => fireEvent.keyDown(field, { key: 'Enter' }))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("Error: Browser tabs can't open javascript: addresses.")
    expect(field).toHaveAccessibleDescription(/can't open javascript:/)
    fireEvent.change(field, { target: { value: 'javascript:alert(2)' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    [{ error: 'The address could not be opened' }, 'The address could not be opened'],
    ['reject', 'The browser tab did not answer.']
  ] as const)('toasts a navigation that failed (%#)', async (answer, message) => {
    if (answer === 'reject') gateway.navigate.mockRejectedValue(new Error('gone'))
    else gateway.navigate.mockResolvedValue(answer)
    renderPanel()
    host()
    const field = screen.getByRole('combobox', { name: 'Address and search' })
    fireEvent.change(field, { target: { value: 'example.test' } })
    await act(async () => fireEvent.keyDown(field, { key: 'Enter' }))
    expect(toast).toHaveBeenCalledWith("Couldn't open the address", message)
  })

  it('runs the toolbar buttons against its tab', () => {
    renderPanel()
    host({ canGoBack: true, canGoForward: true })
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    fireEvent.click(screen.getByRole('button', { name: 'DevTools' }))
    expect(gateway.history.mock.calls).toEqual([
      [TAB, 'back'],
      [TAB, 'forward'],
      [TAB, 'reload']
    ])
    expect(gateway.devTools).toHaveBeenCalledWith(TAB)
    host({ loading: true })
    fireEvent.click(screen.getByRole('button', { name: 'Stop loading' }))
    expect(gateway.history).toHaveBeenLastCalledWith(TAB, 'stop')
  })

  it('returns focus to a live page on Esc in the field, and on F6 from anywhere in the toolbar – one zone now (#508)', () => {
    renderPanel()
    host()
    const field = screen.getByRole('combobox', { name: 'Address and search' })
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(focusPage).toHaveBeenCalledTimes(1)
    // The navigation row and the pick row are one toolbar zone, so F6 from either goes on to the page (025-FR-047).
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6' })
    expect(focusPage).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Select mode' }), { key: 'F6' })
    expect(focusPage).toHaveBeenCalledTimes(3)
  })

  it('#508 wraps both rows in one toolbar with one Tab stop, the arrow keys walking every control', async () => {
    renderPanel()
    host({ canGoBack: true })
    // The toolbar re-reads its controls when its DOM changes (a mutation observer's microtask).
    await act(async () => undefined)
    const toolbar = screen.getByRole('toolbar', { name: 'Browser toolbar' })
    expect(toolbar).toContainElement(screen.getByRole('group', { name: 'Navigation' }))
    expect(toolbar).toContainElement(screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW))
    const stops = [...toolbar.querySelectorAll('button, input')].filter(control => (control as HTMLElement).tabIndex === 0)
    expect(stops).toEqual([screen.getByRole('button', { name: 'Back' })])
    const back = screen.getByRole('button', { name: 'Back' })
    act(() => back.focus())
    fireEvent.keyDown(back, { key: 'ArrowLeft' })
    // Wraps from the first control to the last: the width preset at the pick row's end.
    expect(document.activeElement).toHaveAccessibleName(/^Page width: /)
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' })
    expect(back).toHaveFocus()
    expect(back.tabIndex).toBe(0)
  })

  it('#508 every toolbar button shows its app tooltip on focus at once and on hover after the delay', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      renderPanel()
      host({ canGoBack: true, canGoForward: true })
      const toolbar = screen.getByRole('toolbar', { name: 'Browser toolbar' })
      const buttons = [...toolbar.querySelectorAll<HTMLButtonElement>('button')]
      expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual(
        expect.arrayContaining(['Back', 'Forward', 'Reload', 'Open in system browser', 'DevTools', 'More', 'Select mode'])
      )
      for (const button of buttons) {
        const words = (button.dataset.tip ?? '').split('\n')[0]
        expect(words, button.getAttribute('aria-label') ?? '').not.toBe('')
        act(() => button.focus())
        expect(screen.getByRole('tooltip'), button.getAttribute('aria-label') ?? '').toHaveTextContent(words)
        act(() => button.blur())
        expect(screen.queryByRole('tooltip')).toBeNull()
        fireEvent.pointerOver(button)
        expect(screen.queryByRole('tooltip')).toBeNull()
        act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
        expect(screen.getByRole('tooltip'), button.getAttribute('aria-label') ?? '').toHaveTextContent(words)
        fireEvent.pointerOut(button, { relatedTarget: document.body })
        expect(screen.queryByRole('tooltip')).toBeNull()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('#508 keeps the status bar under the page area at every state, with no live role of its own', () => {
    renderPanel()
    host()
    const bar = screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)
    const area = screen.getByTestId(BROWSER_TEST_IDS.PAGE_PLACEHOLDER).parentElement as HTMLElement
    expect(area.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(bar).not.toHaveAttribute('aria-live')
    expect(bar.querySelector('[aria-live]')).toBeNull()
    host({ erfanaPage: 'empty', committedUrl: null })
    expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).toBeInTheDocument()
  })

  it('#508 a user\'s width, scale or zoom change is not announced by any region of the tab', () => {
    renderPanel()
    host()
    const regions = (): string[] => [...document.querySelectorAll('[aria-live]')].map(region => region.textContent ?? '')
    const before = regions()
    host({ widthPreset: 'phoneLandscape', fitScale: 0.72 })
    host({ widthPreset: 'phone', fitScale: 0.5, zoomPercent: 125 })
    host({ widthPreset: 'tablet', deviceNote: 'widthOnly', zoomPercent: 100 })
    expect(regions()).toEqual(before)
    expect(screen.queryByTestId(BROWSER_TEST_IDS.WIDTH_ANNOUNCER)).toBeNull()
    // The status bar shows them instead.
    expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).toHaveTextContent('Tablet width, 768px')
  })

  it('moves F6 into an Erfana page instead of the native page', async () => {
    renderPanel()
    host({ erfanaPage: 'crashed' })
    act(() => screen.getByRole('combobox', { name: 'Address and search' }).focus())
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Address and search' }), { key: 'F6' })
    // The crash page's own Reload, not the navigation row's (whose tooltip text is its description).
    const erfanaPage = document.querySelector<HTMLElement>('.erf-brw-frame__erfana')
    expect(erfanaPage).not.toBeNull()
    const pageReload = within(erfanaPage as HTMLElement).getByRole('button', { name: 'Reload' })
    expect(pageReload).not.toHaveAttribute('data-tip')
    expect(document.activeElement).toBe(pageReload)
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('wraps F6 to the address bar from the last zone on a first-run empty tab, where the page has nothing to focus', async () => {
    gateway.suggest.mockResolvedValue({ rows: [] })
    renderPanel()
    host({ erfanaPage: 'empty', committedUrl: null })
    await act(async () => undefined)
    const address = screen.getByRole('combobox', { name: 'Address and search' })
    act(() => address.focus())
    fireEvent.keyDown(address, { key: 'F6' })
    expect(address).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Select mode' }), { key: 'F6' })
    expect(address).toHaveFocus()
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('025-AC-065 the first Esc on a focused toolbar control only hides its tooltip; the second returns focus to the page', () => {
    renderPanel()
    host()
    const reload = screen.getByRole('button', { name: 'Reload' })
    act(() => reload.focus())
    const tooltip = screen.getByRole('tooltip')
    expect(tooltip).toHaveTextContent('Reload (⌘R)')
    // Drawn inside the pick row's band (design R2-H5).
    expect(screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)).toContainElement(tooltip)
    fireEvent.keyDown(reload, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(reload).toHaveFocus()
    expect(focusPage).not.toHaveBeenCalled()
    fireEvent.keyDown(reload, { key: 'Escape' })
    expect(focusPage).toHaveBeenCalled()
  })

  it('QG-4b M12 in Select mode one Esc on a focused toolbar control hides its tooltip and returns focus to the page', () => {
    renderPanel()
    host()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    const reload = screen.getByRole('button', { name: 'Reload' })
    act(() => reload.focus())
    expect(screen.getByRole('tooltip')).toHaveTextContent('Reload (⌘R)')
    fireEvent.keyDown(reload, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    expect(focusPage).toHaveBeenCalledTimes(1)
    act(() => useBrowserPickStore.getState().forget(TAB))
  })

  it('025-AC-065 a hover-only tooltip on Select mode hides when the page\'s Esc ends Select mode', async () => {
    renderPanel()
    host()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    fireEvent.pointerOver(screen.getByRole('button', { name: 'Select mode' }))
    await act(async () => new Promise(resolve => setTimeout(resolve, TOOLTIP_HOVER_DELAY_MS + 20)))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Select mode (⌘E)')
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: false }))
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => useBrowserPickStore.getState().forget(TAB))
  })

  it('has one hidden polite region for Select mode and send, and the visible status bar is not live (M-45, plan D15)', () => {
    renderPanel()
    host()
    expect(screen.getByTestId(BROWSER_TEST_IDS.PICK_ANNOUNCER)).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).not.toHaveAttribute('aria-live')
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    expect(screen.getByTestId(BROWSER_TEST_IDS.PICK_ANNOUNCER)).toHaveTextContent(ANNOUNCE_ON)
    // The label is in the status bar, by place (plan D20).
    expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).toHaveTextContent('Select mode · click the page to continue')
    act(() => useBrowserPickStore.getState().forget(TAB))
  })

  it('loads an empty-tab row as a history navigation', async () => {
    gateway.navigate.mockResolvedValue({ ok: true })
    gateway.suggest.mockResolvedValue({ rows: [{ url: 'https://recent.test/' }] })
    renderPanel()
    host({ erfanaPage: 'empty', committedUrl: null })
    fireEvent.click(await screen.findByRole('button', { name: 'recent.test' }))
    await act(async () => undefined)
    expect(gateway.navigate).toHaveBeenCalledWith({
      tabId: TAB,
      input: 'https://recent.test/',
      source: 'history'
    })
  })

  it('draws the page-focus ring only around a live page', () => {
    renderPanel()
    host()
    act(() => useBrowserTabStore.getState().setPageFocused(TAB, true))
    expect(
      screen.getByTestId(BROWSER_TEST_IDS.PAGE_PLACEHOLDER).parentElement?.className
    ).toContain('erf-brw-frame--focused')
  })

  it('reserves the pick row under the navigation row and toggles Select mode from it (025-FR-025)', () => {
    renderPanel()
    host()
    const row = screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW)
    expect(row).toHaveAttribute('data-brw-zone', 'pick')
    fireEvent.click(screen.getByRole('button', { name: 'Select mode' }))
    expect(gateway.pickMode).toHaveBeenCalledWith(TAB, true)
  })

  describe('the Select menu and the prompt dialog (#509)', () => {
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
    let portal: HTMLDivElement

    beforeEach(() => {
      portal = document.createElement('div')
      portal.id = 'portal-root'
      document.body.appendChild(portal)
    })
    afterEach(() => {
      act(() => {
        useBrowserPickStore.getState().forget(TAB)
        useBrowserStillStore.getState().clear(TAB)
      })
      portal.remove()
    })

    function captureHeld(captureId: string): void {
      act(() => {
        useBrowserStillStore.getState().set(TAB, { image: { data: new Uint8Array(4), width: 1, height: 1 }, source: 'pick' })
        useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true })
        useBrowserPickStore
          .getState()
          .apply({ tabId: TAB, kind: 'captured', captureId, still: new Uint8Array(4), stillWidth: 1, stillHeight: 1, summary: SUMMARY })
      })
    }

    it('opens the Select menu over the still image on a capture, named by the element, and closes it on Esc', () => {
      renderPanel()
      host()
      captureHeld('a'.repeat(32))
      expect(screen.getByTestId(BROWSER_TEST_IDS.STILL)).toBeInTheDocument()
      const menu = screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)
      expect(portal).toContainElement(menu)
      expect(screen.getByRole('menu')).toHaveAccessibleName('button.cta, 176 by 32')
      const explain = screen.getByRole('menuitem', { name: 'Explain' })
      expect(explain).toHaveFocus()
      fireEvent.keyDown(explain, { key: 'Escape' })
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: 'a'.repeat(32), reason: 'esc' })
      expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toBeNull()
      expect(focusPage).toHaveBeenCalled()
    })

    it('focus moving inside the portal (the menu itself) has not left the tab', () => {
      renderPanel()
      host()
      captureHeld('e'.repeat(32))
      const explain = screen.getByRole('menuitem', { name: 'Explain' })
      fireEvent.blur(explain, { relatedTarget: screen.getByRole('menuitem', { name: 'Ask…' }) })
      expect(gateway.closePick).not.toHaveBeenCalled()
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toBeInTheDocument()
    })

    it('keeps the menu open when the address field lets go because the page took focus', () => {
      renderPanel()
      host()
      captureHeld('d'.repeat(32))
      const field = screen.getByRole('combobox', { name: 'Address and search' })
      act(() => field.focus())
      act(() => pageFocusOptions.onFocused?.())
      expect(field).not.toHaveFocus()
      expect(gateway.closePick).not.toHaveBeenCalled()
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toBeInTheDocument()
    })

    it('closes the menu when focus leaves the tab, and the status bar says how to continue', () => {
      renderPanel()
      host()
      captureHeld('b'.repeat(32))
      expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).toHaveTextContent('Esc closes the menu')
      const outside = document.createElement('button')
      document.body.appendChild(outside)
      fireEvent.blur(screen.getByRole('menuitem', { name: 'Explain' }), { relatedTarget: outside })
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: 'b'.repeat(32), reason: 'focusLeft' })
      expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).toHaveTextContent('Select mode · click the page to continue')
      outside.remove()
    })

    it('UX-02: with the dialog open the toolbar stays reachable – Tab out of the dialog, F6 back, Esc in the toolbar back', async () => {
      renderPanel()
      host()
      captureHeld('9'.repeat(32))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Ask…' }))
      await act(async () => undefined)
      const dialog = screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)
      const toolbar = screen.getByRole('toolbar', { name: 'Browser toolbar' })
      expect(toolbar.closest('[inert]')).toBeNull()
      // The rows are no longer made inert while the dialog is open (they were, before UX-02).
      expect(screen.getByTestId(BROWSER_TEST_IDS.PICK_ROW).inert).not.toBe(true)
      expect(screen.getByRole('group', { name: 'Navigation' }).inert).not.toBe(true)
      // Tab past the dialog's last control lands on the toolbar's one stop; the dialog stays open.
      const buttons = within(dialog).getAllByRole('button')
      const last = buttons[buttons.length - 1]
      act(() => last.focus())
      fireEvent.keyDown(last, { key: 'Tab' })
      const stop = document.activeElement as HTMLElement
      expect(toolbar).toContainElement(stop)
      expect(stop.tabIndex).toBe(0)
      expect(screen.getByTestId(BROWSER_TEST_IDS.STATUS_BAR)).toHaveTextContent('Esc returns to the dialog')
      // Esc on a toolbar button returns to the dialog, not to the page.
      const reload = screen.getByRole('button', { name: 'Reload' })
      act(() => reload.focus())
      fireEvent.keyDown(reload, { key: 'Escape' })
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
      expect(focusPage).not.toHaveBeenCalled()
      // F6 from the toolbar comes round to the dialog, which takes the page's place in the cycle.
      act(() => reload.focus())
      fireEvent.keyDown(reload, { key: 'F6' })
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)).toBeInTheDocument()
      expect(gateway.closePick).not.toHaveBeenCalled()
    })

    it('plan D8: Change… replaces the menu with the dialog on the same capture, without closing the pick', () => {
      renderPanel()
      host()
      captureHeld('f'.repeat(32))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Change…' }))
      expect(gateway.pickSurface).toHaveBeenCalledWith(TAB, 'f'.repeat(32), 'dialog')
      expect(gateway.closePick).not.toHaveBeenCalled()
      expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toBeNull()
      const dialog = screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)
      expect(dialog).toHaveAccessibleName('Change this element')
      // Hosted in the panel, never in the portal (plan D9).
      expect(screen.getByTestId(BROWSER_TEST_IDS.PANEL)).toContainElement(dialog)
    })

    it('closes an open dialog without sending when another editor tab hides this one (025-FR-052)', () => {
      const { setVisible } = renderPanel()
      host()
      captureHeld('c'.repeat(32))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Change…' }))
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)).toBeInTheDocument()
      setVisible(false)
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: 'c'.repeat(32), reason: 'tabHidden' })
      expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_DIALOG)).toBeNull()
    })
  })
})
