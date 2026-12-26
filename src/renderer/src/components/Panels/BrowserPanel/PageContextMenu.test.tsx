// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

const { gateway, warn } = vi.hoisted(() => ({
  gateway: { contextAction: vi.fn(async () => ({ ok: true })) },
  warn: vi.fn()
}))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../utils/logger', () => ({ logger: { warn, error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('../../../utils/platform', () => ({ isMacOS: () => false, isWindows: () => true }))
const still = vi.hoisted(() => ({ release: vi.fn() }))
const pageHost = vi.hoisted(() => ({ focus: vi.fn(() => true), shownRects: vi.fn(() => []) }))
vi.mock('../../../services/browser/pageHost/pageHostLayer', () => ({ pageHostLayer: pageHost }))
vi.mock('../../../services/browser/browserStill', () => ({ browserStill: still, CONTEXT_MENU_STILL_HOLDER: 'contextMenu' }))

import { menuPointInWindow, PageContextMenu } from './PageContextMenu'
import type { ContextAction } from './browserMenus.logic'
import { setBrowserPagesInDomForTests } from '../../../services/browser/pageHost/pagesInDom'
import { useBrowserChromeStore } from '../../../stores/useBrowserChromeStore'
import { useBrowserStillStore } from '../../../stores/useBrowserStillStore'
import type { OriginPartsPayload } from '../../../../../shared/ipc/browser-tab-schema'

const TAB = 'browser-tab-1'
let portalRoot: HTMLDivElement
beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
})

afterEach(() => {
  cleanup()
  portalRoot.remove()
  useBrowserChromeStore.setState({ menu: null })
  useBrowserStillStore.setState({ byTab: new Map() })
  vi.clearAllMocks()
})

function open(
  linkOrigin: OriginPartsPayload | null = { kind: 'nonWeb', scheme: 'mailto' },
  items: ContextAction[] = ['back', 'reload', 'openLinkInNewTab']
): void {
  act(() => {
    useBrowserChromeStore.getState().openMenu({
      tabId: TAB,
      menuId: 'm1',
      items,
      linkOrigin,
      at: { x: 40, y: 30 }
    })
  })
}

describe('PageContextMenu', () => {
  it('draws nothing without a menu for this tab', () => {
    const { container } = render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    open()
    const other = render(<PageContextMenu tabId="browser-tab-2" pageOrigin={() => null} onClosed={vi.fn()} />)
    expect(other.container).toBeEmptyDOMElement()
  })

  it.each([
    ['Copy', 'copy'],
    ['Paste', 'paste'],
    ['Select all', 'selectAll']
  ] as const)('%s gives the page the focus first: the engine edits only a page that has it', (label, action) => {
    render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={vi.fn()} />)
    open(null, [action])
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${label}`) }))
    expect(pageHost.focus).toHaveBeenCalledExactlyOnceWith(TAB)
    expect(gateway.contextAction).toHaveBeenCalledExactlyOnceWith({ tabId: TAB, menuId: 'm1', action })
    expect(pageHost.focus.mock.invocationCallOrder[0]).toBeLessThan(gateway.contextAction.mock.invocationCallOrder[0])
  })

  it('leaves the focus alone for an item that does not edit the page', () => {
    render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={vi.fn()} />)
    open(null, ['inspect'])
    fireEvent.click(screen.getByRole('menuitem', { name: /^Inspect/ }))
    expect(gateway.contextAction).toHaveBeenCalledTimes(1)
    expect(pageHost.focus).not.toHaveBeenCalled()
  })

  it('names a link menu by the link (no header line, #530), shows the keys, and sends the chosen action', () => {
    const onClosed = vi.fn()
    render(<PageContextMenu tabId={TAB} pageOrigin={() => ({ left: 100, top: 50, width: 600 })} onClosed={onClosed} />)
    open()
    const menu = screen.getByRole('menu', { name: 'mailto: link – opens your email app' })
    expect(menu).not.toHaveAttribute('aria-describedby')
    expect(document.querySelector('.context-menu-header')).toBeNull()
    expect(screen.getByText('Alt+←')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: /Reload/ }))
    expect(gateway.contextAction).toHaveBeenCalledWith({ tabId: TAB, menuId: 'm1', action: 'reload' })
    expect(useBrowserChromeStore.getState().menu).toBeNull()
    expect(onClosed).toHaveBeenCalled()
  })

  it('names a menu that is not about a link "Page actions"', () => {
    render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={vi.fn()} />)
    open(null)
    expect(screen.getByRole('menu', { name: 'Page actions' })).toBeInTheDocument()
  })

  it('opens at the clicked point of the page view, which a Phone width centres in the page area (plan D12)', () => {
    const area = { left: 100, top: 50, width: 600 }
    // A 390 px wide picture at device pixel ratio 1: the view sits 105 px in from the area's left edge.
    act(() => useBrowserStillStore.getState().set(TAB, { image: { data: new Uint8Array(0), width: 390, height: 700 }, source: 'page' }))
    render(<PageContextMenu tabId={TAB} pageOrigin={() => area} onClosed={vi.fn()} />)
    open()
    const menu = screen.getByRole('menu')
    // The anchor is 8 px up and left of the point and ContextMenu opens 8 px right of and below it: at the point.
    expect(menu.style.left).toBe(`${100 + 105 + 40}px`)
    expect(menu.style.top).toBe(`${50 + 30}px`)
  })

  it('at full width, or with no picture, the page view is the page area', () => {
    render(<PageContextMenu tabId={TAB} pageOrigin={() => ({ left: 100, top: 50, width: 600 })} onClosed={vi.fn()} />)
    open()
    expect(screen.getByRole('menu').style.left).toBe(`${100 + 40}px`)
  })

  it('logs a refused action', async () => {
    gateway.contextAction.mockRejectedValueOnce(new Error('stale'))
    render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={vi.fn()} />)
    open()
    fireEvent.click(screen.getByRole('menuitem', { name: /Back/ }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(warn).toHaveBeenCalledWith('Browser page menu action failed', { error: 'stale' })
  })

  it('lets the still image go as it closes (ADR 0011)', () => {
    const onClosed = vi.fn()
    render(<PageContextMenu tabId={TAB} pageOrigin={() => null} onClosed={onClosed} />)
    open()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(still.release).toHaveBeenCalledWith(TAB, 'contextMenu')
    expect(onClosed).toHaveBeenCalledOnce()
  })
})

describe('menuPointInWindow', () => {
  const origin = () => ({ left: 486, top: 190, width: 573 })

  it('places a native page view\'s point by the page area\'s origin', () => {
    expect(menuPointInWindow({ x: 40, y: 30 }, origin, null, false)).toEqual({ x: 526, y: 220 })
  })

  it('takes a <webview> page\'s point as it comes: Chromium reports it in the window already (engine plan A7)', () => {
    // Measured on the own engine: a right-click at window (773, 381) arrived as (773, 381).
    expect(menuPointInWindow({ x: 773, y: 381 }, origin, null, true)).toEqual({ x: 773, y: 381 })
  })

  it('opens the page menu at main\'s point on the <webview> engine', () => {
    setBrowserPagesInDomForTests(true)
    try {
      render(<PageContextMenu tabId={TAB} pageOrigin={() => ({ left: 100, top: 50, width: 600 })} onClosed={vi.fn()} />)
      open()
      const menu = screen.getByRole('menu')
      // ContextMenu draws 8px right of and below its anchor, which is 8px up-left of the point.
      expect(menu.style.left).toBe('40px')
      expect(menu.style.top).toBe('30px')
    } finally {
      setBrowserPagesInDomForTests(null)
    }
  })
})
