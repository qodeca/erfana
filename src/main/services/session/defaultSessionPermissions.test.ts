// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The global setup stubs senderValidation; this suite needs the real predicate.
vi.unmock('../../ipc/senderValidation')

const isDev = vi.hoisted(() => ({ value: false }))

vi.mock('@electron-toolkit/utils', () => ({
  is: {
    get dev() {
      return isDev.value
    }
  }
}))

import { installDefaultSessionPermissions, type DefaultSessionPermissionOptions } from './defaultSessionPermissions'
import { RENDERER_FILE_URL } from '../../ipc/senderValidation'
import { createAppSender, createFakeWebContents } from '../../ipc/__test-helpers__/appSender'

// electron-vite declares ELECTRON_RENDERER_URL read-only; this file sets and clears it.
const writableEnv: Record<string, string | undefined> = process.env

type RequestHandler = (
  wc: unknown,
  permission: string,
  callback: (granted: boolean) => void,
  details: Record<string, unknown>
) => void
type CheckHandler = (
  wc: unknown,
  permission: string,
  origin: string,
  details: Record<string, unknown>
) => boolean

function install(options: DefaultSessionPermissionOptions = {}): { request: RequestHandler; check: CheckHandler } {
  let request!: RequestHandler
  let check!: CheckHandler
  installDefaultSessionPermissions({
    setPermissionRequestHandler: (h: RequestHandler) => (request = h),
    setPermissionCheckHandler: (h: CheckHandler) => (check = h)
  } as never, options)
  return { request, check }
}

/** The main window's `webContents`, registered as an Erfana window. */
const APP_WEB_CONTENTS = createAppSender()

/**
 * Ask both handlers. `webContents` defaults to the main window; pass another
 * (or `null`, as Electron does for some checks) to test the identity rule.
 */
function ask(
  permission: string,
  details: Record<string, unknown>,
  webContents: unknown = APP_WEB_CONTENTS,
  options: DefaultSessionPermissionOptions = {}
): { request: boolean; check: boolean } {
  const { request, check } = install(options)
  let granted: boolean | undefined
  request(webContents, permission, (g) => (granted = g), details)
  // The sync check reports one kind per call; a mixed request has no single kind.
  const kinds = (details.mediaTypes as string[] | undefined) ?? []
  const mediaType = kinds.length === 1 ? kinds[0] : undefined
  return {
    request: granted === true,
    check: check(webContents, permission, 'x', {
      requestingUrl: details.requestingUrl,
      isMainFrame: details.isMainFrame,
      ...(mediaType ? { mediaType } : {})
    })
  }
}

describe('default session permissions', () => {
  const originalDevUrl = process.env['ELECTRON_RENDERER_URL']

  beforeEach(() => {
    isDev.value = false
    delete writableEnv.ELECTRON_RENDERER_URL
  })

  afterEach(() => {
    if (originalDevUrl === undefined) delete writableEnv.ELECTRON_RENDERER_URL
    else writableEnv.ELECTRON_RENDERER_URL = originalDevUrl
  })

  const app = { requestingUrl: RENDERER_FILE_URL, isMainFrame: true }

  it('installs both handlers', () => {
    const set = { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() }
    installDefaultSessionPermissions(set as never)
    expect(set.setPermissionRequestHandler).toHaveBeenCalledTimes(1)
    expect(set.setPermissionCheckHandler).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['camera from the bundled app page', 'media', { ...app, mediaTypes: ['video'] }, true],
    [
      'camera from the app page with a route hash',
      'media',
      { ...app, requestingUrl: `${RENDERER_FILE_URL}#/settings`, mediaTypes: ['video'] },
      true
    ],
    ['microphone', 'media', { ...app, mediaTypes: ['audio'] }, false],
    ['camera plus microphone', 'media', { ...app, mediaTypes: ['video', 'audio'] }, false],
    ['media with no kind given', 'media', { ...app, mediaTypes: [] }, false],
    [
      'camera from another file',
      'media',
      { requestingUrl: 'file:///tmp/other.html', isMainFrame: true, mediaTypes: ['video'] },
      false
    ],
    [
      'camera from a web page',
      'media',
      { requestingUrl: 'https://example.com/', isMainFrame: true, mediaTypes: ['video'] },
      false
    ],
    [
      'camera from a sub frame',
      'media',
      { ...app, isMainFrame: false, mediaTypes: ['video'] },
      false
    ],
    ['camera with no URL', 'media', { isMainFrame: true, mediaTypes: ['video'] }, false],
    ['screen capture', 'display-capture', app, false],
    ['geolocation', 'geolocation', app, false],
    ['notifications', 'notifications', app, false],
    ['clipboard read', 'clipboard-read', app, false],
    ['fullscreen', 'fullscreen', app, false],
    ['open external', 'openExternal', app, false],
    ['usb', 'usb', app, false]
  ])('%s', (_name, permission, details, expected) => {
    const result = ask(permission as string, details as Record<string, unknown>)
    expect(result.request).toBe(expected)
    expect(result.check).toBe(expected)
  })

  describe('webContents identity (025-NFR-001)', () => {
    const camera = { ...app, mediaTypes: ['video'] }

    it('denies the camera to the renderer URL in a webContents that is not an Erfana window', () => {
      expect(ask('media', camera, createFakeWebContents())).toEqual({ request: false, check: false })
    })

    it('denies the camera when Electron passes no webContents', () => {
      expect(ask('media', camera, null)).toEqual({ request: false, check: false })
    })

    it('denies the camera to an app window once its webContents is destroyed', () => {
      const closed = createAppSender()
      closed.destroy()
      expect(ask('media', camera, closed)).toEqual({ request: false, check: false })
    })

    it('denies the dev-server origin in an unregistered webContents', () => {
      isDev.value = true
      writableEnv.ELECTRON_RENDERER_URL = 'http://localhost:5173'
      const devCamera = { isMainFrame: true, mediaTypes: ['video'], requestingUrl: 'http://localhost:5173/' }
      expect(ask('media', devCamera, createFakeWebContents()).request).toBe(false)
    })
  })

  it('in dev, trusts the dev-server origin and still denies others', () => {
    isDev.value = true
    writableEnv.ELECTRON_RENDERER_URL = 'http://localhost:5173'
    const media = { isMainFrame: true, mediaTypes: ['video'] }

    expect(ask('media', { ...media, requestingUrl: 'http://localhost:5173/' }).request).toBe(true)
    expect(ask('media', { ...media, requestingUrl: 'http://localhost:9999/' }).request).toBe(false)
    expect(ask('media', { ...media, requestingUrl: RENDERER_FILE_URL }).request).toBe(false)
  })

  describe('page full screen on the <webview> host (engine plan A9, G-18, fix 6)', () => {
    const held = new Set<unknown>()
    const options: DefaultSessionPermissionOptions = { pageFullscreenHost: (wc) => held.has(wc) }

    beforeEach(() => held.clear())

    it('grants full screen and the automatic-fullscreen check to the app window only while one of its pages is in page full screen', () => {
      for (const permission of ['fullscreen', 'automatic-fullscreen']) {
        expect(ask(permission, app, APP_WEB_CONTENTS, options), `${permission} before`).toEqual({ request: false, check: false })
        held.add(APP_WEB_CONTENTS)
        expect(ask(permission, app, APP_WEB_CONTENTS, options), `${permission} held`).toEqual({ request: true, check: true })
        held.clear()
        expect(ask(permission, app, APP_WEB_CONTENTS, options), `${permission} after`).toEqual({ request: false, check: false })
      }
    })

    it('a held window gains nothing else: clipboard, pop-ups, microphone and the rest stay denied', () => {
      held.add(APP_WEB_CONTENTS)
      for (const permission of ['clipboard-read', 'clipboard-sanitized-write', 'openExternal', 'pointerLock', 'notifications', 'geolocation']) {
        expect(ask(permission, app, APP_WEB_CONTENTS, options), permission).toEqual({ request: false, check: false })
      }
      expect(ask('media', { ...app, mediaTypes: ['audio'] }, APP_WEB_CONTENTS, options)).toEqual({ request: false, check: false })
    })

    it('never grants full screen to a sub frame, another URL, a non-Erfana webContents or no webContents, held or not', () => {
      const stranger = createFakeWebContents()
      held.add(APP_WEB_CONTENTS)
      held.add(stranger)
      expect(ask('fullscreen', { ...app, isMainFrame: false }, APP_WEB_CONTENTS, options)).toEqual({ request: false, check: false })
      expect(ask('fullscreen', { requestingUrl: 'https://example.com/', isMainFrame: true }, APP_WEB_CONTENTS, options)).toEqual({ request: false, check: false })
      expect(ask('fullscreen', app, stranger, options)).toEqual({ request: false, check: false })
      expect(ask('fullscreen', app, null, options)).toEqual({ request: false, check: false })
    })

    it('without the option, full screen is denied even to the app window', () => {
      held.add(APP_WEB_CONTENTS)
      expect(ask('fullscreen', app)).toEqual({ request: false, check: false })
      expect(ask('automatic-fullscreen', app)).toEqual({ request: false, check: false })
    })
  })
})
