// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { IDockviewHeaderActionsProps, IDockviewPanelHeaderProps } from 'dockview'

vi.mock('./useTabContextMenu', () => ({ useTabContextMenu: () => [] }))
vi.mock('../ContextMenu/ContextMenu', () => ({ ContextMenu: () => <div data-testid="context-menu" /> }))
vi.mock('../../utils/platform', () => ({ isMacOS: () => true, isWindows: () => false }))
const lifecycle = vi.hoisted(() => ({
  requestBrowserPanelClose: vi.fn((_panelId: string, removePanel: () => void) => removePanel())
}))
vi.mock('../../services/browser/browserTabLifecycle', () => lifecycle)

import { BrowserTab } from './BrowserTab'
import { NewBrowserTabButton } from './NewBrowserTabButton'
import { APP_TOOLTIP_HOVER_DELAY_MS } from '../Tooltip/useAppTooltip'
import { useBrowserTabStore } from '../../stores/useBrowserTabStore'
import { useBrowserChromeStore } from '../../stores/useBrowserChromeStore'
import type { StripRow } from '../../../../shared/ipc/browser-tab-schema'
import type { BrowserPanelParams } from '../../utils/openBrowserTab'
import { browserState } from '../Panels/BrowserPanel/__test__/browserState'
import { fakeOriginLayout } from '../Panels/BrowserPanel/__test__/originFitLayout'

const project = vi.hoisted(() => ({ path: '/proj' as string | null }))
vi.mock('../../context/ProjectManagementContext', () => ({
  useProjectManagementContext: () => ({ projectPath: project.path })
}))
const openBrowserTab = vi.hoisted(() => vi.fn())
vi.mock('../../utils/openBrowserTab', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/openBrowserTab')>()),
  openBrowserTab
}))

const PANEL = 'browser-panel-1'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function renderTab(visibility: object = {}): { close: ReturnType<typeof vi.fn> } {
  const close = vi.fn()
  const props = { params: { panelId: PANEL }, api: { id: PANEL, close, ...visibility } } as unknown as IDockviewPanelHeaderProps<BrowserPanelParams>
  render(<BrowserTab {...props} />)
  return { close }
}

function host(patch: Parameters<typeof browserState>[0] = {}, icon?: Uint8Array): void {
  act(() => {
    useBrowserTabStore.getState().attach(PANEL, 'browser-tab-1')
    useBrowserTabStore.getState().applyState({ ...browserState(patch), ...(icon ? { icon } : {}) })
  })
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  project.path = '/proj'
  useBrowserTabStore.setState({ byTab: new Map(), tabByPanel: new Map(), unhosted: new Map() })
  useBrowserChromeStore.setState({ rows: new Map() })
})

describe('BrowserTab', () => {
  it('reads "New browser tab" before anything loads, with the fixed kind mark only', () => {
    renderTab()
    expect(screen.getByText('New browser tab')).toBeInTheDocument()
    expect(document.querySelector('.erf-brw-tab__kind svg')).not.toBeNull()
    expect(document.querySelector('img')).toBeNull()
  })

  it('shows the title in a bdi, the site icon after the kind mark, and the address in the tooltip', () => {
    renderTab()
    host({ title: 'Docs' }, PNG)
    const label = screen.getByText('Docs')
    expect(label.tagName).toBe('BDI')
    expect(label).toHaveAttribute('dir', 'auto')
    expect(document.querySelector('img.erf-brw-tab__icon')?.getAttribute('src')).toMatch(/^data:image\/png/)
    expect(document.querySelector('.erf-brw-tab')).toHaveAttribute('title', 'www.example.test/docs\nTitle: Docs')
    expect(screen.getByRole('button', { name: 'Close Docs' })).toHaveAttribute('title', 'Close (⌘W)')
  })

  it('shows the host while loading with no title', () => {
    renderTab()
    host({ title: '', loading: true })
    expect(screen.getByText('www.example.test')).toBeInTheDocument()
  })

  it('closes on the close button and on a middle click, and opens the tab menu on right click', () => {
    const { close } = renderTab()
    host()
    fireEvent.click(screen.getByRole('button', { name: 'Close Docs' }))
    const tab = document.querySelector('.erf-brw-tab') as HTMLElement
    fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, button: 2 }))
    expect(close).toHaveBeenCalledTimes(2)
    // Each close asked main first (025-FR-058).
    expect(lifecycle.requestBrowserPanelClose).toHaveBeenCalledTimes(2)
    expect(lifecycle.requestBrowserPanelClose).toHaveBeenCalledWith(PANEL, expect.any(Function))
    fireEvent.contextMenu(tab)
    expect(screen.getByTestId('context-menu')).toBeInTheDocument()
    fireEvent.dragStart(tab)
  })
})

describe('BrowserTab – a page box waits (H-06)', () => {
  const ASKING = ', the page is asking something'
  const dot = (): Element | null => document.querySelector('.erf-brw-tab__waiting')
  const strip = (kind: StripRow['kind'], tabId = 'browser-tab-1'): void =>
    act(() => useBrowserChromeStore.getState().applyStrip({ tabId, op: 'add', row: { requestId: 'r1', kind, text: 'Hello', answers: ['ok'], takesFocus: false } }))

  it('marks a tab that is not in front, until the box is answered', () => {
    renderTab({ isVisible: false })
    host({ title: 'Docs' })
    expect(dot()).toBeNull()
    strip('pageDialog')
    expect(dot()).toHaveAttribute('aria-hidden', 'true')
    expect(document.querySelector('.erf-brw-tab')).toHaveTextContent(`Docs${ASKING}`)
    act(() => useBrowserChromeStore.getState().applyStrip({ tabId: 'browser-tab-1', op: 'withdraw', requestId: 'r1' }))
    expect(dot()).toBeNull()
    expect(document.querySelector('.erf-brw-tab')).not.toHaveTextContent(ASKING)
  })

  it('goes when the tab comes to the front: the row itself shows', () => {
    let report = (_event: { isVisible: boolean }): void => undefined
    renderTab({
      isVisible: false,
      onDidVisibilityChange: (listener: typeof report) => {
        report = listener
        return { dispose: vi.fn() }
      }
    })
    host()
    strip('pageDialog')
    expect(dot()).not.toBeNull()
    act(() => report({ isVisible: true }))
    expect(dot()).toBeNull()
  })

  it.each([
    ['another kind of row', () => strip('permission')],
    ['a box of another tab', () => strip('pageDialog', 'browser-tab-2')]
  ])('is not shown for %s', (_name, arrive) => {
    renderTab({ isVisible: false })
    host()
    arrive()
    expect(dot()).toBeNull()
  })
})

describe('NewBrowserTabButton', () => {
  it('opens a browser tab in its dockview', () => {
    const containerApi = {}
    render(<NewBrowserTabButton {...({ containerApi } as unknown as IDockviewHeaderActionsProps)} />)
    fireEvent.click(screen.getByRole('button', { name: 'New browser tab' }))
    expect(openBrowserTab).toHaveBeenCalledWith(containerApi)
  })

  it('is not shown without a project', () => {
    project.path = null
    render(<NewBrowserTabButton {...({ containerApi: {} } as unknown as IDockviewHeaderActionsProps)} />)
    expect(screen.queryByRole('button', { name: 'New browser tab' })).not.toBeInTheDocument()
    project.path = '/proj'
  })

  describe('#530 UAT 1 – globe with a plus, app tooltip (frames #newtab-rest / -hover / -focus)', () => {
    let portalRoot: HTMLElement
    beforeEach(() => {
      project.path = '/proj'
      portalRoot = document.createElement('div')
      portalRoot.id = 'portal-root'
      document.body.appendChild(portalRoot)
      return () => portalRoot.remove()
    })
    const button = (): HTMLElement => screen.getByRole('button', { name: 'New browser tab' })

    it('draws a globe with a small plus badge, both hidden from assistive tech', () => {
      render(<NewBrowserTabButton {...({ containerApi: {} } as unknown as IDockviewHeaderActionsProps)} />)
      expect(button().querySelector('svg.erf-brw-newtab__globe.lucide-globe')).not.toBeNull()
      const badge = button().querySelector('.erf-brw-newtab__badge')
      expect(badge).toHaveAttribute('aria-hidden', 'true')
      expect(badge?.querySelector('svg.erf-brw-newtab__plus.lucide-plus')).not.toBeNull()
      expect(button().querySelector('.lucide-globe')).toHaveAttribute('aria-hidden', 'true')
      // Icon only: no text in the button.
      expect(button()).toHaveTextContent('')
    })

    it('has its name, no native title, and the app tooltip instead', () => {
      render(<NewBrowserTabButton {...({ containerApi: {} } as unknown as IDockviewHeaderActionsProps)} />)
      expect(button()).not.toHaveAttribute('title')
      expect(button()).toHaveAttribute('data-tip', 'New browser tab')
      // The tooltip repeats the name, so nothing is read twice.
      expect(button()).not.toHaveAttribute('aria-description')
    })

    it('shows the tooltip on keyboard focus, in #portal-root', () => {
      render(<NewBrowserTabButton {...({ containerApi: {} } as unknown as IDockviewHeaderActionsProps)} />)
      act(() => button().focus())
      const tip = screen.getByRole('tooltip')
      expect(tip).toHaveTextContent('New browser tab')
      expect(portalRoot).toContainElement(tip)
    })

    it('shows the tooltip on hover after the delay', () => {
      vi.useFakeTimers()
      try {
        render(<NewBrowserTabButton {...({ containerApi: {} } as unknown as IDockviewHeaderActionsProps)} />)
        fireEvent.pointerOver(button())
        expect(screen.queryByRole('tooltip')).toBeNull()
        act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
        expect(screen.getByRole('tooltip')).toHaveTextContent('New browser tab')
      } finally {
        vi.useRealTimers()
      }
    })
  })
})

describe('BrowserTab – a long host as the label (attacker pass F1, issue #448)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('fits the host to the tab, keeping the registrable domain, and keeps the full name for Close', () => {
    fakeOriginLayout(8 * 14)
    renderTab()
    host({
      title: '',
      committedUrl: 'https://accounts.google.com.secure-login.evil.test/',
      origin: { kind: 'web', scheme: null, subdomain: 'accounts.google.com.secure-login.', registrableDomain: 'evil.test', port: null, punycode: false }
    })
    expect(document.querySelector('.erf-brw-tab__fitted')).toHaveTextContent(/^….evil\.test$/)
    // The whole host stays, hidden, to size the tab.
    expect(document.querySelector('.erf-brw-tab__sizer')).toHaveTextContent('accounts.google.com.secure-login.evil.test')
    expect(screen.getByRole('button', { name: 'Close accounts.google.com.secure-login.evil.test' })).toBeInTheDocument()
  })
})
