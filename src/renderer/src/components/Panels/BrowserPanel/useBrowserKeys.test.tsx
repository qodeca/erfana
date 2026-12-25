// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { Fragment, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { DockviewApi } from 'dockview'
import { markLayerMenu, resetLayerMenusForTests } from '../../../services/menuLayer/layerMenuOpen'

const forwarded = vi.hoisted(() => ({
  listener: null as null | ((event: { tabId: string; action: string }) => void),
  focus: null as null | ((event: { tabId: string; pageFocused: boolean }) => void)
}))
const gateway = vi.hoisted(() => ({
  history: vi.fn(async () => undefined),
  devTools: vi.fn(async () => undefined),
  toolbarFocus: vi.fn(),
  elementFocus: vi.fn(),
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
  Pick<UseBrowserKeysOptions, 'tabId' | 'active' | 'focusAddress' | 'focusPageArea'>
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
 * A panel with every F6 zone: the toolbar (the navigation row and the second row, #508), the strip, a page-area
 * control and the dialog's place. `stop` gives the second row's Select mode the roving stop (`tabindex="0"`), as
 * `useRovingToolbar` does once it was focused. There is no status bar (#530).
 */
function ZonesHarness(
  props: Overrides &
    Pick<UseBrowserKeysOptions, 'pickSurface' | 'closeMenu'> & {
      readonly pick?: boolean
      readonly strip?: 'buttons' | 'empty' | 'none'
      readonly stop?: boolean
      /** Find bars drawn above a `<webview>` page, in the portal, by tab. */
      readonly findOver?: readonly string[]
    }
): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const keys = useBrowserKeys({
    tabId: props.tabId === undefined ? 'browser-tab-1' : props.tabId,
    panelId: 'browser-panel-1',
    active: props.active ?? true,
    openFind,
    api: makeGroup().api,
    containerApi: {} as DockviewApi,
    rootRef,
    navRef,
    focusAddress: props.focusAddress ?? vi.fn(),
    focusPageArea: props.focusPageArea ?? vi.fn(),
    pickSurface: props.pickSurface,
    closeMenu: props.closeMenu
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
            <button type="button" tabIndex={props.stop === true ? 0 : undefined}>
              Select mode
            </button>
            <button type="button" tabIndex={props.stop === true ? -1 : undefined}>
              Width
            </button>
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
      {props.findOver?.map(tab => (
        <Fragment key={tab}>
          <div data-testid="browser-find-row" />
          {createPortal(
            <div data-brw-find={tab}>
              <input aria-label={`Find in ${tab}`} />
              <button type="button">{`Close find in ${tab}`}</button>
            </div>,
            document.body
          )}
        </Fragment>
      ))}
      <button type="button">In page</button>
      <div className="erf-brw-select-surface">
        <button type="button">Explain</button>
      </div>
    </div>
  )
}

function Harness(props: Overrides & { api: UseBrowserKeysOptions['api'] }): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const keys = useBrowserKeys({
    tabId: props.tabId === undefined ? 'browser-tab-1' : props.tabId,
    panelId: 'browser-panel-1',
    active: props.active ?? true,
    openFind,
    api: props.api,
    containerApi: {} as DockviewApi,
    rootRef,
    navRef,
    focusAddress: props.focusAddress ?? vi.fn(),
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
    const { api, panels } = makeGroup()
    render(<Harness api={api} focusAddress={focusAddress} />)
    send('focusAddress')
    send('focusNextZone')
    send('focusAddress', 'browser-tab-2')
    expect(focusAddress).toHaveBeenCalledTimes(2)
    // Shift+F6 from the page: the last zone's last control – the toolbar's, here the field.
    send('focusPreviousZone')
    expect(screen.getByRole('textbox', { name: 'field' })).toHaveFocus()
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

  it('logs a failure that is not an Error by its text', async () => {
    gateway.history.mockRejectedValueOnce('gone')
    render(<Harness api={makeGroup().api} />)
    send('reload')
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledWith('Browser key action failed', { action: 'reload', error: 'gone' }))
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

  it('ends the report when another editor tab comes to the front and the focused button was removed', () => {
    const { api } = makeGroup()
    const { rerender } = render(<Harness api={api} />)
    const button = screen.getByRole('button', { name: 'Reload' })
    act(() => button.focus())
    // "Allow once" goes with its bar: the engine sends no blur for a removed button
    const noBlur = (event: Event): void => event.stopImmediatePropagation()
    window.addEventListener('focusout', noBlur, true)
    act(() => button.blur())
    window.removeEventListener('focusout', noBlur, true)
    expect(gateway.toolbarFocus.mock.calls).toEqual([['browser-tab-1', true]])

    rerender(<Harness api={api} active={false} />)
    expect(gateway.toolbarFocus.mock.calls.slice(1)).toEqual([['browser-tab-1', false]])

    // Back in front, its toolbar is reported as any other time
    rerender(<Harness api={api} active />)
    act(() => screen.getByRole('textbox', { name: 'field' }).focus())
    expect(gateway.toolbarFocus.mock.calls.at(-1)).toEqual(['browser-tab-1', true])
  })

  it('reports nothing for a tab that was never in front', () => {
    render(<Harness api={makeGroup().api} active={false} />)
    expect(gateway.toolbarFocus).not.toHaveBeenCalled()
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

  it('#530 D14: keeps toolbar focus while the menu layer holds the keys, and reports the leave once no layer menu is open', () => {
    render(<Harness api={makeGroup().api} />)
    const reload = screen.getByRole('button', { name: 'Reload' })
    act(() => reload.focus())
    markLayerMenu('menu-row', true)
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    try {
      // The layer's view took the keys: the window's element blurs to nothing.
      fireEvent.blur(reload, { relatedTarget: null })
      expect(gateway.toolbarFocus.mock.calls).toEqual([['browser-tab-1', true]])
      // No layer menu open: the same blur is focus leaving the tab.
      markLayerMenu('menu-row', false)
      fireEvent.blur(reload, { relatedTarget: null })
      expect(gateway.toolbarFocus.mock.calls.at(-1)).toEqual(['browser-tab-1', false])
    } finally {
      hasFocus.mockRestore()
      resetLayerMenusForTests()
    }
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

  it.each([
    ['this tab\u2019s own page: the page first, then the leave', 'browser-tab-1', [['page', 'browser-tab-1', true], ['toolbar', 'browser-tab-1', false]]],
    ['another tab\u2019s page: the leave alone', 'browser-tab-2', [['toolbar', 'browser-tab-1', false]]]
  ])('focus going straight into %s', (_name, tabId, expected) => {
    const clip = document.createElement('div')
    clip.className = 'erf-page-host__clip'
    clip.dataset.tabId = tabId
    const page = document.createElement('div')
    page.tabIndex = -1
    clip.appendChild(page)
    document.body.appendChild(clip)
    render(<Harness api={makeGroup().api} />)
    act(() => screen.getByRole('button', { name: 'Reload' }).focus())
    const order: unknown[] = []
    gateway.elementFocus.mockImplementation((...args: unknown[]) => order.push(['page', ...args]))
    gateway.toolbarFocus.mockImplementation((...args: unknown[]) => order.push(['toolbar', ...args]))
    act(() => page.focus())
    expect(order).toEqual(expected)
    gateway.elementFocus.mockReset()
    gateway.toolbarFocus.mockReset()
    clip.remove()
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
    render(<Harness api={makeGroup().api} focusAddress={focusAddress} focusPageArea={focusPageArea} />)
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

  // On the <webview> host the find bar is drawn above the page, outside the panel's root: F6 passed it by.
  it('F6 and Shift+F6 stop at this tab\'s find bar where it is drawn above the page, never at another tab\'s', () => {
    const focusPageArea = vi.fn()
    render(<ZonesHarness focusPageArea={focusPageArea} findOver={['browser-tab-2', 'browser-tab-1']} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'F6' })
    const field = screen.getByRole('textbox', { name: 'Find in browser-tab-1' })
    expect(field).toHaveFocus()
    fireEvent.keyDown(field, { key: 'F6' })
    expect(focusPageArea).toHaveBeenCalledOnce()
    send('focusPreviousZone')
    expect(screen.getByRole('button', { name: 'Close find in browser-tab-1' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'F6', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Block' })).toHaveFocus()
  })

  it('#530: with no status bar, F6 from the page – and main\'s forwarded F6 – goes round to the address bar', () => {
    const focusAddress = vi.fn()
    render(<ZonesHarness focusAddress={focusAddress} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6' })
    send('focusNextZone')
    expect(focusAddress).toHaveBeenCalledTimes(2)
  })

  it('#530: Shift+F6 into the toolbar lands on its current roving stop, not its last control', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    render(<ZonesHarness stop />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'F6', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Select mode' })).toHaveFocus()
    // F6 is keyboard navigation: the landing control gets the keyboard look (ring and app tooltip) even when the key
    // came from the native page and the renderer saw none.
    expect(focus).toHaveBeenLastCalledWith({ focusVisible: true })
    focus.mockRestore()
    // From the page with no strip control: main's forwarded Shift+F6 lands there too.
    act(() => screen.getByRole('button', { name: 'In page' }).focus())
    cleanup()
    render(<ZonesHarness stop strip="empty" />)
    send('focusPreviousZone')
    expect(screen.getByRole('button', { name: 'Select mode' })).toHaveFocus()
  })

  it('takes main\'s forwarded Shift+F6 to the last zone\'s last control', () => {
    render(<ZonesHarness />)
    act(() => forwarded.listener?.({ tabId: 'browser-tab-1', action: 'focusPreviousZone' }))
    expect(screen.getByRole('button', { name: 'Block' })).toHaveFocus()
  })

  it('with the Select menu open and no strip controls, Shift+F6 lands on the toolbar\'s current stop; without a second row F6 only closes', () => {
    const closeMenu = vi.fn()
    const { rerender } = render(<ZonesHarness pickSurface="menu" closeMenu={closeMenu} strip="empty" stop />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Select mode' })).toHaveFocus()
    rerender(<ZonesHarness pickSurface="menu" closeMenu={closeMenu} strip="none" pick={false} />)
    screen.getByRole('button', { name: 'Explain' }).focus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), { key: 'F6' })
    expect(closeMenu).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Explain' })).toHaveFocus()
  })

  it('moves nothing on Shift+F6 from the page area before the tab exists', () => {
    render(<ZonesHarness tabId={null} />)
    screen.getByRole('button', { name: 'In page' }).focus()
    fireEvent.keyDown(screen.getByRole('button', { name: 'In page' }), { key: 'F6', shiftKey: true })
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

  it('#530: with the modal dialog open the panel takes none of its keys – F6, Ctrl+Tab and Esc are the dialog\'s', () => {
    const closeMenu = vi.fn()
    const focusPageArea = vi.fn()
    const focusAddress = vi.fn()
    render(<ZonesHarness pickSurface="dialog" strip="none" closeMenu={closeMenu} focusPageArea={focusPageArea} focusAddress={focusAddress} />)
    // The dialog portals out of the panel, but React bubbles its keys here: they move nothing behind it.
    for (const init of [{ key: 'F6' }, { key: 'F6', shiftKey: true }, { key: 'Tab', ctrlKey: true }]) {
      const event = createEvent.keyDown(screen.getByRole('button', { name: 'Explain' }), init)
      fireEvent(screen.getByRole('button', { name: 'Explain' }), event)
      expect(event.defaultPrevented).toBe(false)
    }
    fireEvent.keyDown(screen.getByRole('button', { name: 'Width' }), { key: 'Escape' })
    expect(focusPageArea).not.toHaveBeenCalled()
    expect(focusAddress).not.toHaveBeenCalled()
    expect(closeMenu).not.toHaveBeenCalled()
  })

  it('QG-8 UX-02: Esc on a strip button is not taken: the strip keeps its own Esc', () => {
    const focusPageArea = vi.fn()
    render(<ZonesHarness strip="buttons" focusPageArea={focusPageArea} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Allow' }), { key: 'Escape' })
    expect(focusPageArea).not.toHaveBeenCalled()
  })
})
