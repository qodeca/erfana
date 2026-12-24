// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The tab input factory wires each router event to the owning window and
 * gives the router a way to pull OS keyboard focus back to the window
 * (025-AC-071).
 *
 * @see tabInputFactory.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const captured = vi.hoisted(() => ({ deps: null as null | Record<string, unknown> }))
const send = vi.hoisted(() => vi.fn())

vi.mock('./BrowserTabInput', () => ({
  BrowserTabInput: class {
    constructor(deps: Record<string, unknown>) {
      captured.deps = deps
    }
  }
}))
vi.mock('../tabEventSend', () => ({ sendTabEvent: send }))

import { BROWSER_TAB_EVENTS } from '../../../../shared/ipc/browser-tab-channels'
import { FocusElementEventSchema } from '../../../../shared/ipc/browser-tab-schema'
import type { TabHost } from '../BrowserTab'
import { newTabInput } from './tabInputFactory'

let destroyed: boolean
let attached: boolean
let engine: 'view' | 'webview'
const focus = vi.fn()
const focusPage = vi.fn()
let windowHasKeys: boolean
const host = { isDestroyed: () => destroyed, webContents: { focus, isFocused: () => windowHasKeys } } as unknown as TabHost
const macAppKeys = { quit: vi.fn(), hide: vi.fn(), hideOthers: vi.fn(), minimize: vi.fn() }

function deps(): Record<string, unknown> {
  newTabInput(
    { id: 'browser-tab-1', contents: {}, isAttached: () => attached, focusPage, surface: { engine } } as never,
    host,
    { platform: 'darwin', clock: { now: () => 0 }, macAppKeys: () => macAppKeys },
    vi.fn()
  )
  return captured.deps!
}

beforeEach(() => {
  vi.clearAllMocks()
  destroyed = false
  attached = true
  engine = 'view'
  windowHasKeys = true
})

describe('newTabInput', () => {
  it('focusWindow gives the keyboard to the host window, and does nothing once the window is gone', () => {
    const { focusWindow } = deps() as { focusWindow: () => void }
    focusWindow()
    expect(focus).toHaveBeenCalledTimes(1)
    destroyed = true
    focusWindow()
    expect(focus).toHaveBeenCalledTimes(1)
  })

  it('pageInWindow answers whether the tab\'s page view is in its window now', () => {
    const { pageInWindow } = deps() as { pageInWindow: () => boolean }
    expect(pageInWindow()).toBe(true)
    attached = false
    expect(pageInWindow()).toBe(false)
  })

  it('pageElement is given on the <webview> host only: it lets the page have keys, then asks the window to focus the element', () => {
    expect((deps() as { pageElement?: unknown }).pageElement).toBeUndefined()
    engine = 'webview'
    const order: string[] = []
    send.mockImplementationOnce(() => order.push('send'))
    newTabInput(
      { id: 'browser-tab-1', contents: {}, isAttached: () => attached, focusPage, surface: { engine } } as never,
      host,
      { platform: 'darwin', clock: { now: () => 0 }, macAppKeys: () => macAppKeys },
      vi.fn(),
      undefined,
      () => order.push('release')
    )
    ;(captured.deps as { pageElement: { focus: () => void } }).pageElement.focus()
    expect(order).toEqual(['release', 'send'])
    expect(send).toHaveBeenCalledWith(host, BROWSER_TAB_EVENTS.focusElement, FocusElementEventSchema, { tabId: 'browser-tab-1' })
    // The window has the keyboard already: focusing it again would make it lose and regain focus.
    expect(focus).not.toHaveBeenCalled()
  })

  it('pageElement takes the keyboard to the window first when another view on it has it, and does nothing once the window is gone', () => {
    engine = 'webview'
    windowHasKeys = false
    const { pageElement } = deps() as { pageElement: { focus: () => void } }
    pageElement.focus()
    expect(focus).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(1)
    destroyed = true
    pageElement.focus()
    expect(focus).toHaveBeenCalledTimes(1)
  })

  it('refocusWhenShown asks the tab to focus its page, which waits until the page is shown again', () => {
    const { refocusWhenShown } = deps() as { refocusWhenShown: () => void }
    refocusWhenShown()
    expect(focusPage).toHaveBeenCalledTimes(1)
  })

  it('#530 the page press and the open-menu check ask this tab\'s window\'s menu layer, and answer "no menu" once the window is gone', () => {
    expect((deps() as { layerMenuPress?: unknown; layerMenuOpen?: unknown }).layerMenuOpen).toBeUndefined()
    const layer = { pagePress: vi.fn(() => true), isMenuOpen: vi.fn(() => true), menuKeySource: () => null }
    const menuLayer = vi.fn((of: TabHost) => (of === host ? layer : null))
    newTabInput(
      { id: 'browser-tab-1', contents: {}, isAttached: () => attached, focusPage, surface: { engine } } as never,
      host,
      { platform: 'darwin', clock: { now: () => 0 }, macAppKeys: () => macAppKeys, menuLayer },
      vi.fn()
    )
    const wired = captured.deps as { layerMenuPress: () => boolean; layerMenuOpen: () => boolean }
    expect([wired.layerMenuPress(), wired.layerMenuOpen()]).toEqual([true, true])
    expect(menuLayer).toHaveBeenCalledWith(host)
    // A closed window's webContents throws when read: neither asks the layer then.
    destroyed = true
    menuLayer.mockClear()
    expect([wired.layerMenuPress(), wired.layerMenuOpen()]).toEqual([false, false])
    expect(menuLayer).not.toHaveBeenCalled()
  })

  it('sends forwarded keys, page focus and pick events to the host window', () => {
    const { events, tabId, platform, macAppKeys: keys } = deps() as {
      events: { forwardedKey(a: string): void; pageFocus(f: boolean): void; pick(e: unknown): void }
      tabId: string
      platform: string
      macAppKeys: unknown
    }
    expect([tabId, platform, keys]).toEqual(['browser-tab-1', 'darwin', macAppKeys])
    events.forwardedKey('newTab')
    events.pageFocus(true)
    events.pick({ tabId: 'browser-tab-1', on: true })
    expect(send.mock.calls.map((call) => [call[0], call[1], call[3]])).toEqual([
      [host, BROWSER_TAB_EVENTS.forwardedKey, { tabId: 'browser-tab-1', action: 'newTab' }],
      [host, BROWSER_TAB_EVENTS.focus, { tabId: 'browser-tab-1', pageFocused: true }],
      [host, BROWSER_TAB_EVENTS.pick, { tabId: 'browser-tab-1', on: true }]
    ])
  })
})
