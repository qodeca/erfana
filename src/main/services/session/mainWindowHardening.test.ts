// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const warn = vi.fn()
vi.mock('../LoggingService', () => ({ logger: { warn: (...a: unknown[]) => warn(...a) } }))

import { MAIN_WINDOW_SECURITY_PREFERENCES, installMainWindowHardening, type HardenedContents } from './mainWindowHardening'
import type { AppWindowKind } from '../../ipc/appWebContents'

/** A navigation or attach event: records whether it was refused. */
function event(extra: Record<string, unknown> = {}): { refused: boolean; preventDefault(): void } & Record<string, unknown> {
  const e = {
    ...extra,
    refused: false,
    preventDefault() {
      e.refused = true
    }
  }
  return e
}

beforeEach(() => warn.mockClear())

describe('G-12: the renderer CSP has no sub-frames', () => {
  const html = readFileSync(join(process.cwd(), 'src/renderer/index.html'), 'utf8')
  const csp = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i.exec(html)?.[1]
  const directives = new Map(
    (csp ?? '')
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0] !== '')
      .map((d) => [d[0]!, d.slice(1)])
  )

  it('has exactly one CSP meta tag', () => {
    expect(html.match(/http-equiv="Content-Security-Policy"/gi)).toHaveLength(1)
  })

  it("sets frame-src 'none' and nothing else", () => {
    expect(directives.get('frame-src')).toEqual(["'none'"])
  })

  it("sets object-src 'self' explicitly – never 'none', which blanks every tab on the own engine", () => {
    expect(directives.get('object-src')).toEqual(["'self'"])
  })

  it('has no child-src that could widen frames', () => {
    expect(directives.has('child-src')).toBe(false)
  })
})

describe('G-14: the main window preferences are written out', () => {
  it('keeps the sandbox and context isolation on and Node off, sub-frames included', () => {
    expect(MAIN_WINDOW_SECURITY_PREFERENCES).toEqual({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false
    })
    expect(Object.isFrozen(MAIN_WINDOW_SECURITY_PREFERENCES)).toBe(true)
  })
})

/** The app with the hardening installed, and a way to create `webContents` of a kind. */
function setup(): { create(id: number): EventEmitter & HardenedContents; kinds: Map<number, AppWindowKind> } {
  const app = new EventEmitter()
  const kinds = new Map<number, AppWindowKind>()
  installMainWindowHardening(app, (c) => kinds.get(c.id) ?? null)
  return {
    kinds,
    create(id) {
      const contents = Object.assign(new EventEmitter(), { id, isDestroyed: () => false })
      app.emit('web-contents-created', {}, contents)
      return contents
    }
  }
}

describe('G-12: the main window refuses sub-frame navigation', () => {
  it('refuses a sub-frame of the main window and logs it without the URL', () => {
    const { create, kinds } = setup()
    const main = create(1)
    kinds.set(1, 'main') // registered after creation, as createWindow does
    const e = event({ isMainFrame: false, url: 'https://evil.test/x' })
    main.emit('will-frame-navigate', e)
    expect(e.refused).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(warn.mock.calls)).not.toContain('evil.test')
  })

  it("leaves the main window's main frame to its navigation lock", () => {
    const { create, kinds } = setup()
    const main = create(1)
    kinds.set(1, 'main')
    const e = event({ isMainFrame: true, url: 'file:///app/index.html' })
    main.emit('will-frame-navigate', e)
    expect(e.refused).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each<[string, AppWindowKind | null]>([
    ['a browser tab or preview (unregistered)', null],
    ['a browser popup window', 'browserPopup']
  ])("leaves the frames of %s to that surface's own guard", (_name, kind) => {
    const { create, kinds } = setup()
    const contents = create(5)
    if (kind !== null) kinds.set(5, kind)
    const e = event({ isMainFrame: false, url: 'https://site.test/frame' })
    contents.emit('will-frame-navigate', e)
    expect(e.refused).toBe(false)
  })
})

describe('the app-wide <webview> attach refusal', () => {
  it.each<[string, AppWindowKind | null]>([
    ['an unregistered webContents (a browser tab, preview, menu layer or guest)', null],
    ['a browser popup window', 'browserPopup'],
    ['the screenshot overlay', 'screenshotOverlay']
  ])('refuses %s', (_name, kind) => {
    const { create, kinds } = setup()
    const contents = create(7)
    if (kind !== null) kinds.set(7, kind)
    const e = event()
    contents.emit('will-attach-webview', e, {}, {})
    expect(e.refused).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('lets the main window through, reading its kind when the attach is asked for, not at creation', () => {
    const { create, kinds } = setup()
    const main = create(1)
    kinds.set(1, 'main')
    const e = event()
    main.emit('will-attach-webview', e, {}, {})
    expect(e.refused).toBe(false)
  })

  it('refuses again once the main window is no longer registered', () => {
    const { create, kinds } = setup()
    const main = create(1)
    kinds.set(1, 'main')
    kinds.delete(1)
    const e = event()
    main.emit('will-attach-webview', e, {}, {})
    expect(e.refused).toBe(true)
  })
})

describe('the default kind lookup', () => {
  it('uses the app window registry: an unregistered webContents is refused', () => {
    const app = new EventEmitter()
    installMainWindowHardening(app)
    const contents = Object.assign(new EventEmitter(), { id: 424_242, isDestroyed: () => false })
    app.emit('web-contents-created', {}, contents)
    const e = event()
    contents.emit('will-attach-webview', e, {}, {})
    expect(e.refused).toBe(true)
  })
})
