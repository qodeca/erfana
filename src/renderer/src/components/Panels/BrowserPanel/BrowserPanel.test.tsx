// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { IDockviewPanelProps } from 'dockview'

const gateway = vi.hoisted(() => ({
  navigate: vi.fn(),
  history: vi.fn(async () => undefined),
  devTools: vi.fn(async () => undefined),
  suggest: vi.fn(async (): Promise<{ rows: Array<{ url: string }> }> => ({ rows: [] })),
  toolbarFocus: vi.fn(),
  elementFocus: vi.fn(),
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
import { markLayerMenu, resetLayerMenusForTests } from '../../../services/menuLayer/layerMenuOpen'
import { APP_TOOLTIP_HOVER_DELAY_MS } from '../../Tooltip/useAppTooltip'
import { tooltipBubbleText } from '../../Tooltip/tooltipShortcut'

const PANEL = 'browser-panel-1'
const TAB = 'browser-tab-1'

function renderPanel(params: Partial<BrowserPanelParams> = {}, strict = false): {
  close: ReturnType<typeof vi.fn>
  setVisible: (isVisible: boolean) => void
  setActive: (isActive: boolean) => void
} {
  const close = vi.fn()
  const visibility = new Set<(event: { isVisible: boolean }) => void>()
  const activity = new Set<(event: { isActive: boolean }) => void>()
  const api = {
    id: PANEL,
    close,
    isVisible: true,
    isActive: true,
    onDidVisibilityChange: (listener: (event: { isVisible: boolean }) => void) => {
      visibility.add(listener)
      return { dispose: () => visibility.delete(listener) }
    },
    onDidActiveChange: (listener: (event: { isActive: boolean }) => void) => {
      activity.add(listener)
      return { dispose: () => activity.delete(listener) }
    },
    group: { panels: [], activePanel: undefined }
  }
  const props = {
    params: { panelId: PANEL, ...params },
    api,
    containerApi: {}
  } as unknown as IDockviewPanelProps<BrowserPanelParams>
  render(<BrowserPanel {...props} />, { wrapper: strict ? StrictMode : undefined })
  const setVisible = (isVisible: boolean): void => {
    api.isVisible = isVisible
    act(() => visibility.forEach(listener => listener({ isVisible })))
  }
  const setActive = (isActive: boolean): void => {
    api.isActive = isActive
    act(() => activity.forEach(listener => listener({ isActive })))
  }
  return { close, setVisible, setActive }
}

function host(patch: Parameters<typeof browserState>[0] = {}): void {
  act(() => {
    useBrowserTabStore.getState().attach(PANEL, TAB)
    useBrowserTabStore.getState().applyState(browserState(patch))
  })
}

/** The app's portal: the Select menu, the dialogs, the row-2 dropdowns and the app tooltip draw there (#530). */
let portal: HTMLDivElement

beforeEach(() => {
  portal = document.createElement('div')
  portal.id = 'portal-root'
  document.body.appendChild(portal)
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
  portal.remove()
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

  it('puts focus in the page of a tab a page opened, not in the address bar', async () => {
    renderPanel({ tabId: TAB, focusPage: true })
    expect(focusPage).not.toHaveBeenCalled()
    host()
    await act(async () => undefined)
    expect(focusPage).toHaveBeenCalledExactlyOnceWith(true)
    expect(screen.getByRole('combobox', { name: 'Address and search' })).not.toHaveFocus()
  })

  describe('the address bar focus of a new tab, one frame after it is drawn', () => {
    const frames = new Map<number, FrameRequestCallback>()
    let nextFrame = 0
    const runFrames = (): void => {
      const due = [...frames.values()]
      frames.clear()
      act(() => due.forEach(frame => frame(0)))
    }
    const addressField = (): HTMLElement => screen.getByRole('combobox', { name: 'Address and search' })

    beforeEach(() => {
      frames.clear()
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        frames.set(++nextFrame, cb)
        return nextFrame
      })
      vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
    })

    it('comes although StrictMode runs the effect twice', () => {
      renderPanel({ focusAddress: true }, true)
      runFrames()
      expect(addressField()).toHaveFocus()
    })

    it('comes once the tab is shown again when it hid before the frame', () => {
      const { setVisible } = renderPanel({ focusAddress: true })
      setVisible(false)
      runFrames()
      expect(addressField()).not.toHaveFocus()
      setVisible(true)
      runFrames()
      expect(addressField()).toHaveFocus()
    })

    it('comes only once: showing the tab again later leaves focus alone', () => {
      const { setVisible } = renderPanel({ focusAddress: true })
      runFrames()
      act(() => addressField().blur())
      setVisible(false)
      setVisible(true)
      runFrames()
      expect(addressField()).not.toHaveFocus()
    })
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

  it('returns focus to the address bar or the page when its editor tab is shown again (engine plan M4, W3)', async () => {
    const { setActive } = renderPanel()
    host()
    await act(async () => undefined)
    // Another editor tab's header: a click on it takes focus and hides this tab.
    const otherTab = document.createElement('div')
    otherTab.className = 'dv-tab'
    otherTab.tabIndex = 0
    document.body.appendChild(otherTab)
    const switchAwayAndBack = (): void => {
      act(() => otherTab.focus())
      act(() => useBrowserTabStore.getState().setPageFocused(TAB, false))
      setActive(false)
      setActive(true)
    }

    const field = screen.getByRole('combobox', { name: 'Address and search' })
    act(() => field.focus())
    switchAwayAndBack()
    expect(field).toHaveFocus()
    expect(focusPage).not.toHaveBeenCalled()

    act(() => useBrowserTabStore.getState().setPageFocused(TAB, true))
    switchAwayAndBack()
    expect(focusPage).toHaveBeenCalledTimes(1)
    expect(field).not.toHaveFocus()
    otherTab.remove()
  })

  describe('an Erfana page arriving after Enter in the address bar (025-AC-021 race)', () => {
    const certificate = { decisionId: 'd-1', host: 'selfsigned.test', code: -202, shownAt: 0 }
    const arrive = (): void => {
      act(() => useBrowserTabStore.getState().applyState(browserState({ erfanaPage: 'certificate', certificate })))
    }
    /** Enter sent focus to the page, which let go of the address field, then the page view went: focus is on the body. */
    async function pageTookFocusFromAddress(): Promise<void> {
      renderPanel()
      host()
      await act(async () => undefined)
      const field = screen.getByRole('combobox', { name: 'Address and search' })
      act(() => field.focus())
      act(() => useBrowserTabStore.getState().setPageFocused(TAB, true))
      act(() => useBrowserTabStore.getState().setPageFocused(TAB, false))
      expect(document.activeElement).toBe(document.body)
    }

    it('focuses Back to safety although the page lost focus and focus fell to the body', async () => {
      await pageTookFocusFromAddress()
      arrive()
      expect(screen.getByRole('button', { name: 'Back to safety' })).toHaveFocus()
    })

    it('focuses Back to safety when only main confirmed the focus request before the page went', async () => {
      renderPanel()
      host()
      await act(async () => undefined)
      act(() => screen.getByRole('combobox', { name: 'Address and search' }).focus())
      act(() => pageFocusOptions.onFocused?.())
      expect(document.activeElement).toBe(document.body)
      arrive()
      expect(screen.getByRole('button', { name: 'Back to safety' })).toHaveFocus()
    })

    // On the `<webview>` host the page is an element of the window. It can hold the focus before main has said so.
    it.each([
      { where: 'still on this tab\'s own page', owner: TAB, leaves: false, focused: true },
      { where: 'on the body, after this tab\'s own page had it', owner: TAB, leaves: true, focused: true },
      { where: 'on another tab\'s page', owner: 'browser-tab-2', leaves: false, focused: false }
    ])('with focus $where: Back to safety takes it = $focused', async ({ owner, leaves, focused }) => {
      renderPanel()
      host()
      await act(async () => undefined)
      const clip = document.createElement('div')
      clip.className = 'erf-page-host__clip'
      clip.dataset.tabId = owner
      const page = document.createElement('div')
      page.tabIndex = 0
      clip.appendChild(page)
      document.body.appendChild(clip)
      try {
        act(() => screen.getByRole('combobox', { name: 'Address and search' }).focus())
        act(() => pageFocusOptions.onFocused?.())
        act(() => page.focus())
        if (leaves) act(() => page.blur())
        arrive()
        const back = screen.getByRole('button', { name: 'Back to safety' })
        if (focused) expect(back).toHaveFocus()
        else expect(back).not.toHaveFocus()
      } finally {
        clip.remove()
      }
    })

    it('does not take focus another panel took after the page', async () => {
      await pageTookFocusFromAddress()
      const other = document.createElement('input')
      document.body.appendChild(other)
      try {
        act(() => other.focus())
        arrive()
        expect(other).toHaveFocus()
        // Focus falling to the body from the other panel is no longer this tab's.
        act(() => other.blur())
        act(() => useBrowserTabStore.getState().applyState(browserState({ erfanaPage: 'certificate', certificate: { ...certificate, decisionId: 'd-2' } })))
        expect(screen.getByRole('button', { name: 'Back to safety' })).not.toHaveFocus()
      } finally {
        other.remove()
      }
    })

    it("does not take focus another browser tab's page took", async () => {
      await pageTookFocusFromAddress()
      act(() => {
        useBrowserTabStore.getState().attach('browser-panel-2', 'browser-tab-2')
        useBrowserTabStore.getState().setPageFocused('browser-tab-2', true)
      })
      arrive()
      expect(screen.getByRole('button', { name: 'Back to safety' })).not.toHaveFocus()
      expect(document.activeElement).toBe(document.body)
    })

    it('does not take focus when this tab never held it', async () => {
      renderPanel()
      host()
      await act(async () => undefined)
      arrive()
      expect(screen.getByRole('button', { name: 'Back to safety' })).not.toHaveFocus()
    })
  })

  it('keeps focus on a toolbar control other than the address field when the page is focused', async () => {
    renderPanel()
    host()
    await act(async () => undefined)
    const devTools = screen.getByRole('button', { name: 'DevTools' })
    act(() => devTools.focus())
    act(() => useBrowserTabStore.getState().setPageFocused(TAB, true))
    expect(devTools).toHaveFocus()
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
    expect(alert).toHaveTextContent("Browser tabs can't open javascript: addresses.")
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
    // Wraps from the first control to the last: Zoom in, pinned at the second row's end (#530).
    expect(document.activeElement).toHaveAccessibleName('Zoom in')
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
        [
          'Back',
          'Forward',
          'Reload',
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
      )
      for (const button of buttons) {
        // The bubble draws a shortcut as a <kbd> chip, with no brackets.
        const words = tooltipBubbleText((button.dataset.tip ?? '').split('\n')[0])
        expect(words, button.getAttribute('aria-label') ?? '').not.toBe('')
        act(() => button.focus())
        expect(screen.getByRole('tooltip'), button.getAttribute('aria-label') ?? '').toHaveTextContent(words)
        act(() => button.blur())
        expect(screen.queryByRole('tooltip')).toBeNull()
        fireEvent.pointerOver(button)
        expect(screen.queryByRole('tooltip')).toBeNull()
        act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
        expect(screen.getByRole('tooltip'), button.getAttribute('aria-label') ?? '').toHaveTextContent(words)
        fireEvent.pointerOut(button, { relatedTarget: document.body })
        expect(screen.queryByRole('tooltip')).toBeNull()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('#530 has no status bar, More or in-row tooltip strip: every action sits on the second row', () => {
    renderPanel()
    host()
    expect(screen.queryByTestId('browser-status-bar')).toBeNull()
    expect(screen.queryByTestId('browser-toolbar-tooltip')).toBeNull()
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
  })

  it('025-AC-065 a hover-only tooltip on Select mode hides when the page\'s Esc ends Select mode', async () => {
    renderPanel()
    host()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    fireEvent.pointerOver(screen.getByRole('button', { name: 'Select mode' }))
    await act(async () => new Promise(resolve => setTimeout(resolve, APP_TOOLTIP_HOVER_DELAY_MS + 20)))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Select mode ⌘E')
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: false }))
    expect(screen.queryByRole('tooltip')).toBeNull()
    act(() => useBrowserPickStore.getState().forget(TAB))
  })

  it('shows Select mode\'s words in the violet label only, never in the toolbar (#530, plan D20)', () => {
    renderPanel()
    host()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    // #530: the label is the violet label above the page, by place (plan D20) – its one place; the toolbar holds none of it.
    expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL)).toHaveTextContent('Select mode · click the page to continue')
    expect(screen.getByRole('toolbar', { name: 'Browser toolbar' })).not.toHaveTextContent('Select mode')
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

  it('#530 leaving the tab ends Select mode: another editor tab hiding this one turns it off', () => {
    const { setVisible } = renderPanel()
    host()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    expect(gateway.pickMode).not.toHaveBeenCalled()
    setVisible(false)
    expect(gateway.pickMode).toHaveBeenCalledWith(TAB, false)
    act(() => useBrowserPickStore.getState().forget(TAB))
  })

  it('#530 Select mode off: no violet label and no frame; on: the label row above the page area', () => {
    renderPanel()
    host()
    expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_LABEL)).toBeNull()
    act(() => useBrowserPickStore.getState().apply({ tabId: TAB, kind: 'mode', on: true }))
    const label = screen.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL)
    const frame = screen.getByTestId(BROWSER_TEST_IDS.PAGE_PLACEHOLDER).parentElement as HTMLElement
    // The row sits directly before the page area.
    expect(label.parentElement?.nextElementSibling).toBe(frame)
    expect(frame).toHaveClass('erf-brw-frame--pick')
    act(() => useBrowserPickStore.getState().forget(TAB))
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
    afterEach(() => {
      act(() => {
        useBrowserPickStore.getState().forget(TAB)
        useBrowserStillStore.getState().clear(TAB)
      })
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
      fireEvent.blur(explain, { relatedTarget: screen.getByRole('menuitem', { name: 'Ask' }) })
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

    it('closes the menu when focus leaves the tab, and the violet label says how to continue', () => {
      renderPanel()
      host()
      captureHeld('b'.repeat(32))
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL)).toHaveTextContent('Esc closes the menu')
      const outside = document.createElement('button')
      document.body.appendChild(outside)
      fireEvent.blur(screen.getByRole('menuitem', { name: 'Explain' }), { relatedTarget: outside })
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: 'b'.repeat(32), reason: 'focusLeft' })
      expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_LABEL)).toHaveTextContent('Select mode · click the page to continue')
      outside.remove()
    })

    it.each([
      ['the tab\u2019s own page has not left the tab: the menu reports its own close', TAB, false],
      ['another tab\u2019s page has left it', 'browser-tab-99', true]
    ])('on the <webview> host, focus going into %s', (_name, pageTab, left) => {
      renderPanel()
      host()
      captureHeld('6'.repeat(32))
      const toolbarButton = screen.getByRole('button', { name: 'Reload' })
      act(() => toolbarButton.focus())
      const clip = document.createElement('div')
      clip.className = 'erf-page-host__clip'
      clip.dataset.tabId = pageTab
      const page = clip.appendChild(document.createElement('div'))
      document.body.appendChild(clip)
      fireEvent.blur(toolbarButton, { relatedTarget: page })
      const leave = { tabId: TAB, captureId: '6'.repeat(32), reason: 'focusLeft' }
      if (left) expect(gateway.closePick).toHaveBeenCalledWith(leave)
      else expect(gateway.closePick).not.toHaveBeenCalled()
      clip.remove()
    })

    it('#530 D14: the menu layer taking the keys (a blur to no element while a layer menu is open) keeps the menu and its capture', () => {
      renderPanel()
      host()
      captureHeld('7'.repeat(32))
      const toolbarButton = screen.getByRole('button', { name: 'Reload' })
      act(() => toolbarButton.focus())
      gateway.toolbarFocus.mockClear()
      markLayerMenu('menu-select', true)
      // The layer's own view takes the keys: this document loses focus.
      const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
      try {
        // Explain kept the menu open while it sends: main gives the layer the keys back, the window's element blurs.
        fireEvent.blur(toolbarButton, { relatedTarget: null })
        expect(gateway.closePick).not.toHaveBeenCalled()
        expect(gateway.toolbarFocus).not.toHaveBeenCalledWith(TAB, false)
        expect(screen.getByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toBeInTheDocument()
        // A real leave to another element of the window still closes it, layer or not.
        const outside = document.createElement('button')
        document.body.appendChild(outside)
        fireEvent.blur(toolbarButton, { relatedTarget: outside })
        expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: '7'.repeat(32), reason: 'focusLeft' })
        outside.remove()
      } finally {
        hasFocus.mockRestore()
        resetLayerMenusForTests()
      }
    })

    it('#530 D14: with a layer menu open, focus that only dropped to the body (its element went) is not the layer\'s – the menu closes', () => {
      renderPanel()
      host()
      captureHeld('9'.repeat(32))
      markLayerMenu('menu-select', true)
      try {
        fireEvent.blur(screen.getByRole('menuitem', { name: 'Explain' }), { relatedTarget: null })
        expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: '9'.repeat(32), reason: 'focusLeft' })
      } finally {
        resetLayerMenusForTests()
      }
    })

    it('with no layer menu open, a blur to no element is focus leaving the tab: the menu closes', () => {
      renderPanel()
      host()
      captureHeld('8'.repeat(32))
      fireEvent.blur(screen.getByRole('menuitem', { name: 'Explain' }), { relatedTarget: null })
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: '8'.repeat(32), reason: 'focusLeft' })
    })

    it('#530 slice 6: Ask opens the shared modal dialog – the panel takes none of its keys, and no Select label shows (QG M7)', async () => {
      renderPanel()
      host()
      captureHeld('9'.repeat(32))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Ask' }))
      await act(async () => undefined)
      const dialog = screen.getByRole('dialog', { name: 'Ask' })
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      // In the portal, not in the panel: the old in-panel host is gone.
      expect(screen.getByTestId(BROWSER_TEST_IDS.PANEL)).not.toContainElement(dialog)
      // #530 QG M7: a dialog has no label – the dialog's own Cancel and Esc are its words.
      expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_LABEL)).toBeNull()
      expect(screen.getByRole('toolbar', { name: 'Browser toolbar' })).not.toHaveTextContent('Select mode')
      // F6 from inside the dialog bubbles to the panel through React: it moves nothing.
      const field = within(dialog).getByRole('textbox', { name: 'Your question' })
      act(() => field.focus())
      fireEvent.keyDown(field, { key: 'F6' })
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
      expect(focusPage).not.toHaveBeenCalled()
      expect(gateway.closePick).not.toHaveBeenCalled()
    })

    it('plan D8: Change replaces the menu with the dialog on the same capture, without closing the pick', async () => {
      renderPanel()
      host()
      captureHeld('f'.repeat(32))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }))
      expect(gateway.pickSurface).toHaveBeenCalledWith(TAB, 'f'.repeat(32), 'dialog')
      await act(async () => undefined)
      expect(gateway.closePick).not.toHaveBeenCalled()
      expect(screen.queryByTestId(BROWSER_TEST_IDS.SELECT_MENU)).toBeNull()
      expect(screen.getByRole('dialog', { name: 'Change' })).toBeInTheDocument()
    })

    it('closes an open dialog without sending when another editor tab hides this one (025-FR-052)', async () => {
      const { setVisible } = renderPanel()
      host()
      captureHeld('c'.repeat(32))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }))
      await act(async () => undefined)
      expect(screen.getByRole('dialog', { name: 'Change' })).toBeInTheDocument()
      setVisible(false)
      expect(gateway.closePick).toHaveBeenCalledWith({ tabId: TAB, captureId: 'c'.repeat(32), reason: 'tabHidden' })
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})
