// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The registry's `<webview>` guest expectations (engine plan A3): the attach guard expects, `web-contents-created` takes. */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { BrowserSessionRegistry } from './browserSessionRegistry'

let nextId = 1
function contents(session: object, type: string): { id: number; session: object; getType: () => string; isDestroyed: () => boolean; once: () => void; close: () => void; gone: boolean } {
  const c = { id: nextId++, session, getType: () => type, gone: false, isDestroyed: () => c.gone, once: () => undefined, close: () => undefined }
  return c
}

describe('BrowserSessionRegistry – webview guests', () => {
  let registry: BrowserSessionRegistry
  const browserSession = { name: 'browser' }
  beforeEach(() => {
    registry = new BrowserSessionRegistry()
    registry.registerSession(browserSession)
  })

  it('refuses a webview guest nobody expected', () => {
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('refused')
  })

  it('registers one expected guest as a browser view; the next is refused', () => {
    registry.expectWebview(browserSession)
    const guest = contents(browserSession, 'webview')
    expect(registry.classify(guest)).toBe('exempt')
    expect(registry.isRegisteredView(guest)).toBe(true)
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('refused')
  })

  it('needs the webview type, a live guest and the same session; a withdrawn expectation is gone', () => {
    const other = { name: 'other' }
    registry.registerSession(other)
    const withdraw = registry.expectWebview(browserSession)
    expect(registry.classify(contents(browserSession, 'window'))).toBe('refused')
    expect(registry.classify(contents(other, 'webview'))).toBe('refused')
    const gone = contents(browserSession, 'webview')
    gone.gone = true
    expect(registry.classify(gone)).toBe('refused')
    withdraw()
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('refused')
  })

  it('two attaches at once register two guests, one each', () => {
    registry.expectWebview(browserSession)
    registry.expectWebview(browserSession)
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('exempt')
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('exempt')
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('refused')
  })

  it('never takes a webview expectation for a page-opened window, or the other way round', () => {
    registry.expectWebview(browserSession)
    expect(registry.classify(contents(browserSession, 'window'))).toBe('refused')
    registry.expectPageWindow(browserSession)
    expect(registry.classify(contents(browserSession, 'window'))).toBe('exempt')
    expect(registry.classify(contents(browserSession, 'webview'))).toBe('exempt')
  })
})
