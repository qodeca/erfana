// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import type { DockviewApi } from 'dockview'

const forwarded = vi.hoisted(() => ({
  listener: null as null | ((event: { tabId: string; action: string }) => void),
  focus: null as null | ((event: { tabId: string; pageFocused: boolean }) => void)
}))
const gateway = vi.hoisted(() => ({
  history: vi.fn(async () => undefined),
  devTools: vi.fn(async () => undefined),
  toolbarFocus: vi.fn(),
  onForwardedKey: vi.fn((listener: (event: { tabId: string; action: string }) => void) => {
    forwarded.listener = listener
    return () => (forwarded.listener = null)
  }),
  onFocus: vi.fn((listener: (event: { tabId: string; pageFocused: boolean }) => void) => {
    forwarded.focus = listener
    return () => (forwarded.focus = null)
  })
}))
const openBrowserTab = vi.hoisted(() => vi.fn())

vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../utils/openBrowserTab', () => ({ openBrowserTab }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }))
const lifecycle = vi.hoisted(() => ({
  requestBrowserPanelClose: vi.fn((_panelId: string, removePanel: () => void) => removePanel())
}))
vi.mock('../../../services/browser/browserTabLifecycle', () => lifecycle)
const openFind = vi.hoisted(() => vi.fn())

import { useBrowserKeys, type UseBrowserKeysOptions } from './useBrowserKeys'
import { logger } from '../../../utils/logger'

type Overrides = Partial<
  Pick<UseBrowserKeysOptions, 'tabId' | 'focusAddress' | 'focusLastTool' | 'focusPageArea'>
>

function makeGroup(): {
  api: UseBrowserKeysOptions['api']
  panels: Array<{ id: string; api: { setActive: ReturnType<typeof vi.fn> } }>
} {
  const panels = ['a', 'b', 'c'].map(id => ({ id, api: { setActive: vi.fn() } }))
  const api = {
    close: vi.fn(),
    group: { panels, activePanel: panels[0] }
  } as unknown as UseBrowserKeysOptions['api']
  return { api, panels }
}

/**
 * A panel with every F6 zone: the toolbar (the navigation row and the pick row, #508), the strip, a page-area
 * control, the dialog's place and the status bar's button cluster.
 */
function ZonesHarness(
  props: Overrides &
    Pick<UseBrowserKeysOptions, 'pickSurface' | 'closeMenu' | 'focusDialog'> & {
      readonly pick?: boolean
      readonly strip?: 'buttons' | 'empty' | 'none'
      readonly status?: boolean
    }
): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const keys = useBrowserKeys({
    tabId: props.tabId === undefined ? 'browser-tab-1' : props.tabId,
    panelId: 'browser-panel-1',
    openFind,
    api: makeGroup().api,
    containerApi: {} as DockviewApi,
    rootRef,
    navRef,
    focusAddress: props.focusAddress ?? vi.fn(),
    focusLastTool: props.focusLastTool ?? vi.fn(),
    focusPageArea: props.focusPageArea ?? vi.fn(),
    pickSurface: props.pickSurface,
    closeMenu: props.closeMenu,
    focusDialog: props.focusDialog
  })
  const strip = props.strip ?? 'buttons'
  return (
    <div ref={rootRef} onKeyDown={keys.onKeyDown}>
      <div data-brw-zone="toolbar" role="toolbar" aria-label="Browser toolbar">
        <div ref={navRef}>
          <button type="button">Reload</button>
        </div>
        {props.pick !== false && (
          <div data-brw-zone="pick">
            <button type="button">Select mode</button>
            <button type="button">Width</button>
          </div>
        )}
      </div>
      {strip !== 'none' && (
        <div data-testid="browser-strip">
          {strip === 'buttons' && (
            <>
              <button type="button">Allow</button>
              <button type="button">Block</button>
            </>
          )}
        </div>
      )}
      <button type="button">In page</button>
      <div className="erf-brw-select-surface">
        <button type="button">Explain</button>
      </div>
      {props.status === true && (
        <div className="erf-status-bar">
          <span data-brw-zone="status" role="toolbar" aria-label="Browser status">
            <button type="button" tabIndex={-1}>
              125%
            </button>
            <button type="button" tabIndex={0}>
              Pop-up blocked
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

function Harness(props: Overrides & { api: UseBrowserKeysOptions['api'] }): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const keys = useBrowserKeys({
    tabId: props.tabId === undefined ? 'browser-tab-1' : props.tabId,
    panelId: 'browser-panel-1',
    openFind,
    api: props.api,
    containerApi: {} as DockviewApi,
    rootRef,
    navRef,
    focusAddress: props.focusAddress ?? vi.fn(),
    focusLastTool: props.focusLastTool ?? vi.fn(),
    focusPageArea: props.focusPageArea ?? vi.fn()
  })
  return (
    <div>
      <div ref={rootRef} onKeyDown={keys.onKeyDown} onFocus={keys.onFocus} onBlur={keys.onBlur}>
        <div data-brw-zone="toolbar">
          <div ref={navRef}>
            <button type="button">Reload</button>
            <input aria-label="field" />
          </div>
        </div>
        <button type="button">In page</button>
      </div>
      <button type="button">Outside</button>
    </div>
  )
}

function send(action: string, tabId = 'browser-tab-1'): void {
  act(() => forwarded.listener?.({ tabId, action }))
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('useBrowserKeys – forwarded keys', () => {
  it('acts on this tab’s actions only', () => {
    const focusAddress = vi.fn()
    const focusLastTool = vi.fn()
    const { api, panels } = makeGroup()
    render(<Harness api={api} focusAddress={focusAddress} focusLastTool={focusLastTool} />)
    send('focusAddress')
    send('focusNextZone')
    send('focusAddress', 'browser-tab-2')
    expect(focusAddress).toHaveBeenCalledTimes(2)
    // Shift+F6 from the page: the last zone's last control – the toolbar's, here the field.
    send('focusPreviousZone')
    expect(screen.getByRole('textbox', { name: 'field' })).toHaveFocus()
    expect(focusLastTool).not.toHaveBeenCalled()
    send('reload')
    send('back')
    send('forward')
    expect(gateway.history.mock.calls).toEqual([
      ['browser-tab-1', 'reload'],
      ['browser-tab-1', 'back'],
      ['browser-tab-1', 'forward']
    ])
    send('devTools')
    expect(gateway.devTools).toHaveBeenCalledWith('browser-tab-1')
    send('closeTab')
    // The user's close asks main first (025-FR-058); the lifecycle removes the editor tab.
    expect(lifecycle.requestBrowserPanelClose).toHaveBeenCalledWith('browser-panel-1', expect.any(Function))
    expect(api.close).toHaveBeenCalledOnce()
    send('newTab')
    expect(openBrowserTab).toHaveBeenCalledOnce()
    send('nextEditorTab')
    expect(panels[1].api.setActive).toHaveBeenCalled()
    send('previousEditorTab')
    expect(panels[2].api.setActive).toHaveBeenCalled()
    send('find')
    expect(openFind).toHaveBeenCalledOnce()
    send('focusPanel')
    expect(logger.debug).toHaveBeenCalledTimes(1)
  })

  it('closes the open Select menu before Ctrl/Cmd+L moves to the address bar (025-FR-049)', () => {
    const closeMenu = vi.fn()
    const focusAddress = vi.fn()
    render(<ZonesHarness pickSurface="menu" closeMenu={closeMenu} focusAddress={focusAddress} />)
    send('focusAddress')
    expect(closeMenu).toHaveBeenCalledOnce()
    expect(focusAddress).toHaveBeenCalledOnce()
  })

  it('switches editor tabs on Ctrl+Tab and Ctrl+Shift+Tab from the tab’s own controls', () => {
    const { api, panels } = makeGroup()
    render(<Harness api={api} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'Tab', ctrlKey: true })
    expect(panels[1].api.setActive).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'Tab', ctrlKey: true, shiftKey: true })
    expect(panels[2].api.setActive).toHaveBeenCalledOnce()
  })

  it('logs a failed action, and does not switch tabs in a group of one', async () => {
    gateway.history.mockRejectedValueOnce(new Error('gone'))
    const panel = { id: 'a', api: { setActive: vi.fn() } }
    const api = {
      close: vi.fn(),
      group: { panels: [panel], activePanel: panel }
    } as unknown as UseBrowserKeysOptions['api']
    render(<Harness api={api} />)
    send('reload')
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalled())
    send('nextEditorTab')
    expect(panel.api.setActive).not.toHaveBeenCalled()
  })

  it('does not listen without a tab', () => {
    render(<Harness api={makeGroup().api} tabId={null} />)
    expect(gateway.onForwardedKey).not.toHaveBeenCalled()
  })
})

describe('useBrowserKeys – toolbar focus and keys', () => {
  it('reports toolbar focus once on entering and once on leaving the panel', () => {
    render(<Harness api={makeGroup().api} />)
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    act(() => screen.getByRole('textbox', { name: 'field' }).focus())
    expect(gateway.toolbarFocus.mock.calls).toEqual([['browser-tab-1', true]])
    act(() => screen.getByRole('button', { name: 'Outside' }).focus())
    expect(gateway.toolbarFocus.mock.calls).toEqual([
      ['browser-tab-1', true],
      ['browser-tab-1', false]
    ])
  })

  it('reports toolbar focus again after main says the page took focus with no blur in the panel (025-AC-065)', () => {
    render(<Harness api={makeGroup().api} />)
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    // Another tab's page, and a page losing focus, change nothing.
    act(() => forwarded.focus?.({ tabId: 'browser-tab-2', pageFocused: true }))
    act(() => forwarded.focus?.({ tabId: 'browser-tab-1', pageFocused: false }))
    act(() => screen.getByRole('textbox', { name: 'field' }).focus())
    expect(gateway.toolbarFocus.mock.calls).toEqual([['browser-tab-1', true]])
    // The page took focus (the emptied strip focused it) while the panel's DOM saw no blur.
    act(() => forwarded.focus?.({ tabId: 'browser-tab-1', pageFocused: true }))
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    expect(gateway.toolbarFocus.mock.calls).toEqual([
      ['browser-tab-1', true],
      ['browser-tab-1', true]
    ])
    // Leaving still reports the end, once.
    act(() => screen.getByRole('button', { name: 'Outside' }).focus())
    expect(gateway.toolbarFocus.mock.calls.at(-1)).toEqual(['browser-tab-1', false])
    expect(gateway.toolbarFocus).toHaveBeenCalledTimes(3)
  })

  it('ignores a page focus before any toolbar focus was reported, and stops listening without a tab', () => {
    const { unmount } = render(<Harness api={makeGroup().api} />)
    act(() => forwarded.focus?.({ tabId: 'browser-tab-1', pageFocused: true }))
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    expect(gateway.toolbarFocus.mock.calls).toEqual([['browser-tab-1', true]])
    unmount()
    expect(forwarded.focus).toBeNull()
  })

  it('keeps toolbar focus while focus is in a menu the tab drew in the portal root (025-FR-030)', () => {
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    const item = document.createElement('div')
    item.tabIndex = -1
    item.setAttribute('role', 'menuitem')
    portalRoot.appendChild(item)
    document.body.appendChild(portalRoot)
    render(<Harness api={makeGroup().api} />)
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    act(() => item.focus())
    expect(gateway.toolbarFocus.mock.calls).toEqual([['browser-tab-1', true]])
    portalRoot.remove()
  })

  it('ends a reported toolbar focus on unmount', () => {
    const { unmount } = render(<Harness api={makeGroup().api} />)
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    unmount()
    expect(gateway.toolbarFocus).toHaveBeenLastCalledWith('browser-tab-1', false)
  })

  it('moves F6 between the toolbar and the page area, and Esc on a toolbar button to the page', () => {
    const focusAddress = vi.fn()
    const focusPageArea = vi.fn()
    const focusLastTool = vi.fn()
    render(
      <Harness api={makeGroup().api} focusAddress={focusAddress} focusPageArea={focusPageArea} focusLastTool={focusLastTool} />
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6' })
    expect(focusPageArea).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6' })
    expect(focusAddress).toHaveBeenCalledOnce()
    // Shift+F6 from the page area: the last zone's last control – here the toolbar's, the field (025-FR-047).
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), {
      key: 'F6',
      shiftKey: true
    })
    expect(screen.getByRole('textbox', { name: 'field' })).toHaveFocus()
    expect(focusLastTool).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6', shiftKey: true })
    expect(focusPageArea).toHaveBeenCalledTimes(2)
    focusPageArea.mockClear()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'Escape' })
    expect(focusPageArea).toHaveBeenCalledTimes(1)
    // Esc in the field is the address bar's own; Ctrl+F6 is not F6.
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'field' }), { key: 'Escape' })
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6', ctrlKey: true })
    expect(focusPageArea).toHaveBeenCalledTimes(1)
  })

  it('cycles F6 through the toolbar – one zone for both rows (#508) – and the strip, and Shift+F6 back (025-FR-047)', () => {
    const focusAddress = vi.fn()
    const focusPageArea = vi.fn()
    render(<ZonesHarness focusAddress={focusAddress} focusPageArea={focusPageArea} />)
    // From either row of the toolbar the next zone is the strip: the pick row is no zone of its own any more.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6' })
    expect(screen.getByRole('button', { name: 'Allow' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Select mode' }), { key: 'F6' })
    expect(screen.getByRole('button', { name: 'Allow' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'F6' })
    expect(focusPageArea).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'F6', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Width' })).toHaveFocus()
    // From the page: Shift+F6 lands on the strip's last control; Esc on a toolbar button returns to the page.
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Block' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Width' }), { key: 'Escape' })
    expect(focusPageArea).toHaveBeenCalledTimes(2)
    // F6 into the toolbar lands on the address bar.
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6' })
    expect(focusAddress).toHaveBeenCalledOnce()
  })

  it('#508 D14: F6 reaches the status bar after the page, on its current button, and wraps on to the toolbar', () => {
    const focusAddress = vi.fn()
    const focusPageArea = vi.fn()
    render(<ZonesHarness focusAddress={focusAddress} focusPageArea={focusPageArea} status />)
    const popup = screen.getByRole('button', { name: 'Pop-up blocked' })
    // From the page (and main's forwarded F6 from the page): the cluster's roving stop, not its first button.
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6' })
    expect(popup).toHaveFocus()
    act(() => screen.getByRole('button', { name: 'In page' }).focus())
    send('focusNextZone')
    expect(popup).toHaveFocus()
    // From the status bar: on round to the toolbar's address bar; back to the page.
    fireEvent.keyDown(popup, { key: 'F6' })
    expect(focusAddress).toHaveBeenCalledOnce()
    fireEvent.keyDown(popup, { key: 'F6', shiftKey: true })
    expect(focusPageArea).toHaveBeenCalledOnce()
    // Shift+F6 from the toolbar goes back round to the status bar.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6', shiftKey: true })
    expect(popup).toHaveFocus()
  })

  it('#508 D14: a status bar with no button is no stop: F6 from the page wraps to the address bar', () => {
    const focusAddress = vi.fn()
    render(<ZonesHarness focusAddress={focusAddress} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6' })
    expect(focusAddress).toHaveBeenCalledOnce()
  })

  it('takes main\'s forwarded Shift+F6 to the last zone\'s last control', () => {
    render(<ZonesHarness />)
    act(() => forwarded.listener?.({ tabId: 'browser-tab-1', action: 'focusPreviousZone' }))
    expect(screen.getByRole('button', { name: 'Block' })).toHaveFocus()
  })

  it('with the Select menu open and no strip controls, Shift+F6 lands on More; without a pick row F6 only closes', () => {
    const closeMenu = vi.fn()
    const focusLastTool = vi.fn()
    const { rerender } = render(<ZonesHarness pickSurface="menu" closeMenu={closeMenu} focusLastTool={focusLastTool} strip="empty" />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6', shiftKey: true })
    expect(focusLastTool).toHaveBeenCalledOnce()
    rerender(<ZonesHarness pickSurface="menu" closeMenu={closeMenu} focusLastTool={focusLastTool} strip="none" pick={false} />)
    screen.getByRole('button', { name: 'Explain' }).focus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6' })
    expect(closeMenu).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Explain' })).toHaveFocus()
  })

  it('moves nothing on Shift+F6 from the page area before the tab exists', () => {
    const focusLastTool = vi.fn()
    render(<ZonesHarness tabId={null} focusLastTool={focusLastTool} />)
    screen.getByRole('button', { name: 'In page' }).focus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6', shiftKey: true })
    expect(focusLastTool).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'In page' })).toHaveFocus()
  })

  it('with the Select menu open F6 closes it and lands on the toggle', () => {
    const closeMenu = vi.fn()
    render(<ZonesHarness pickSurface="menu" closeMenu={closeMenu} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6' })
    expect(closeMenu).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Select mode' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Block' })).toHaveFocus()
  })

  it('UX-02: with the dialog open F6 cycles toolbar → dialog → status bar, and Esc in the toolbar returns to the dialog', () => {
    const closeMenu = vi.fn()
    const focusDialog = vi.fn()
    const focusPageArea = vi.fn()
    const focusAddress = vi.fn()
    render(
      <ZonesHarness pickSurface="dialog" strip="none" status closeMenu={closeMenu} focusDialog={focusDialog} focusPageArea={focusPageArea} focusAddress={focusAddress} />
    )
    // The toolbar's next stop is the dialog, in the page's place.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload' }), { key: 'F6' })
    expect(focusDialog).toHaveBeenCalledOnce()
    // From the dialog: on to the status bar, then round to the toolbar.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6' })
    const popup = screen.getByRole('button', { name: 'Pop-up blocked' })
    expect(popup).toHaveFocus()
    fireEvent.keyDown(popup, { key: 'F6' })
    expect(focusAddress).toHaveBeenCalledOnce()
    // Backwards from the status bar: the dialog again.
    fireEvent.keyDown(popup, { key: 'F6', shiftKey: true })
    expect(focusDialog).toHaveBeenCalledTimes(2)
    // Esc on a toolbar button: back to the dialog, never the page.
    fireEvent.keyDown(screen.getByRole('button', { name: 'Width' }), { key: 'Escape' })
    expect(focusDialog).toHaveBeenCalledTimes(3)
    expect(focusPageArea).not.toHaveBeenCalled()
    expect(closeMenu).not.toHaveBeenCalled()
  })

  it('QG-8 UX-02: Esc on a status-bar button returns to the page, or to the dialog while it is open', () => {
    const focusPageArea = vi.fn()
    const focusDialog = vi.fn()
    const { rerender } = render(<ZonesHarness strip="none" status focusPageArea={focusPageArea} focusDialog={focusDialog} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Pop-up blocked' }), { key: 'Escape' })
    expect(focusPageArea).toHaveBeenCalledOnce()
    expect(focusDialog).not.toHaveBeenCalled()
    rerender(<ZonesHarness pickSurface="dialog" strip="none" status focusPageArea={focusPageArea} focusDialog={focusDialog} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '125%' }), { key: 'Escape' })
    expect(focusDialog).toHaveBeenCalledOnce()
    expect(focusPageArea).toHaveBeenCalledOnce()
  })

  it('QG-8 UX-02: Esc on a strip button is not taken: the strip keeps its own Esc', () => {
    const focusPageArea = vi.fn()
    render(<ZonesHarness strip="buttons" status focusPageArea={focusPageArea} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'Escape' })
    expect(focusPageArea).not.toHaveBeenCalled()
  })
})
