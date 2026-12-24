// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserPageInDom, browserPagesInDom, setBrowserPagesInDomForTests } from './pagesInDom'
import { pageHostLayer } from './pageHostLayer'

type Api = { api?: unknown }

function setEngine(engine: (() => string) | undefined): void {
  ;(window as unknown as Api).api = engine === undefined ? undefined : { browserTab: { engine } }
}

afterEach(() => {
  setBrowserPagesInDomForTests(null)
  delete (window as unknown as Api).api
})

describe('browserPagesInDom (engine plan A7)', () => {
  it('reads false with no bridge (a unit test, the menu-layer page) and asks again later', () => {
    setEngine(undefined)
    expect(browserPagesInDom()).toBe(false)
    setEngine(() => 'webview')
    expect(browserPagesInDom()).toBe(true)
  })

  it.each([
    ['webview', true],
    ['view', false]
  ])('reads the preload engine %s as %s', (engine, expected) => {
    setEngine(() => engine)
    expect(browserPagesInDom()).toBe(expected)
  })

  it('reads false for a bridge with no engine answer (a gateway mock) and does not keep it', () => {
    setEngine(() => undefined as unknown as string)
    expect(browserPagesInDom()).toBe(false)
    setEngine(() => 'webview')
    expect(browserPagesInDom()).toBe(true)
  })

  it('asks the preload once: the engine is fixed for the window', () => {
    const engine = vi.fn(() => 'webview')
    setEngine(engine)
    browserPagesInDom()
    browserPagesInDom()
    expect(engine).toHaveBeenCalledTimes(1)
  })
})

describe('browserPageInDom: one tab', () => {
  it('a tab a page opened is a native view in a <webview> window; a hosted tab and a panel with no tab yet are DOM', () => {
    setEngine(() => 'webview')
    const hosts = vi.spyOn(pageHostLayer, 'hosts').mockImplementation((tabId) => tabId === 'hosted')
    expect([browserPageInDom('hosted'), browserPageInDom('opened-by-page'), browserPageInDom(null)]).toEqual([true, false, true])
    hosts.mockRestore()
  })

  it('no tab is DOM in a native-view window', () => {
    setEngine(() => 'view')
    expect([browserPageInDom('hosted'), browserPageInDom(null)]).toEqual([false, false])
  })
})
