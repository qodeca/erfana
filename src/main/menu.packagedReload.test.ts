// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Cmd/Ctrl+R in a packaged build (`watchPackagedShortcuts` and the View menu's
 * reload items in `menu.ts`): it reaches Erfana's page, where the active HTML
 * preview reloads, and never reloads the window. `menu.test.ts` covers the same
 * items in a development build.
 */
import type { WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BrowserKeyInput } from '../shared/browser/browserKeys'
import { AppWindowBrowserKeys } from './services/browser/input/appWindowBrowserKeys'
import type { PreventableEvent } from './services/browser/input/browserKeyRouter'

const { electron, kindOf } = vi.hoisted(() => ({
  electron: {
    app: { name: 'ERFANA', isPackaged: true },
    Menu: { buildFromTemplate: (template: unknown) => ({ template }) },
    BrowserWindow: { getFocusedWindow: vi.fn() }
  },
  kindOf: vi.fn<() => string | null>()
}))
vi.mock('electron', () => electron)
vi.mock('./utils/spawnNewInstance', () => ({ spawnNewInstance: vi.fn() }))
vi.mock('./ipc/appWebContents', () => ({ appWebContentsKind: kindOf }))

import { createApplicationMenu, setPreviewReloadHandler, watchPackagedShortcuts } from './menu'

interface Key {
  type?: string
  key: string
  code: string
  control?: boolean
  meta?: boolean
  shift?: boolean
  alt?: boolean
}
const CMD_R: Key = { key: 'r', code: 'KeyR', meta: true }
const CTRL_R: Key = { key: 'r', code: 'KeyR', control: true }

/** A window's `webContents`: its keys, and whether its keys may run the menu. */
function watched() {
  const listeners: Array<(event: PreventableEvent, input: BrowserKeyInput) => void> = []
  const contents = {
    menuIgnored: false,
    setIgnoreMenuShortcuts(ignore: boolean) {
      contents.menuIgnored = ignore
    },
    on: (_event: string, listener: (typeof listeners)[number]) => listeners.push(listener),
    removeListener: vi.fn()
  }
  watchPackagedShortcuts(contents as unknown as WebContents)
  /** Press a key; whether the page gets it, and whether the menu may then act on it. */
  const press = (key: Key): { page: boolean; menu: boolean } => {
    const event = { preventDefault: vi.fn() }
    for (const listener of listeners) {
      listener(event, { type: 'keyDown', control: false, meta: false, shift: false, alt: false, isAutoRepeat: false, ...key })
    }
    const page = event.preventDefault.mock.calls.length === 0
    return { page, menu: page && !contents.menuIgnored }
  }
  return { contents, press }
}

beforeEach(() => {
  electron.app.isPackaged = true
  kindOf.mockReturnValue('main')
})

afterEach(() => {
  setPreviewReloadHandler(null)
  vi.clearAllMocks()
})

describe('watchPackagedShortcuts', () => {
  it.each([
    ['Cmd+R', CMD_R],
    ['Cmd+Shift+R', { ...CMD_R, key: 'R', shift: true }],
    ['Ctrl+R', CTRL_R],
    ['Ctrl+Shift+R', { ...CTRL_R, key: 'R', shift: true }],
    ['Cmd+R on a layout with R on another key', { ...CMD_R, code: 'KeyO' }],
    ['Ctrl and the R key with a Cyrillic layout', { ...CTRL_R, key: 'к' }]
  ])("%s reaches Erfana's page, so the preview can reload, and never the menu", (_name, key) => {
    expect(watched().press(key)).toEqual({ page: true, menu: false })
  })

  it('gives the menu its keys back with the next key, and not before: a modifier comes up while the page still answers', () => {
    const { contents, press } = watched()
    press(CMD_R)
    press({ type: 'keyUp', key: 'r', code: 'KeyR', meta: false })
    press({ key: 'Shift', code: 'ShiftLeft', meta: true, shift: true })
    expect(contents.menuIgnored).toBe(true)
    expect(press({ key: 't', code: 'KeyT', meta: true })).toEqual({ page: true, menu: true })
  })

  it.each(['browserPopup', 'screenshotOverlay', null])('stays blocked in a window that is not the main one (%s)', kind => {
    kindOf.mockReturnValue(kind)
    expect(watched().press(CMD_R).page).toBe(false)
  })

  it.each([
    ['Cmd+Minus', { key: '-', code: 'Minus', meta: true }, false],
    ['Ctrl+Minus', { key: '-', code: 'Minus', control: true }, false],
    ['Cmd+Shift+Equal', { key: '+', code: 'Equal', meta: true, shift: true }, false],
    ['Cmd+Equal', { key: '=', code: 'Equal', meta: true }, true],
    ['a plain minus', { key: '-', code: 'Minus' }, true],
    ['a plain r', { key: 'r', code: 'KeyR' }, true]
  ])('%s: as the toolkit helper has it', (_name, key, passes) => {
    expect(watched().press(key).page).toBe(passes)
  })

  it("leaves Cmd+R to a browser tab whose toolbar has the focus: it reloads its page once, and Erfana's page hears nothing", () => {
    const { contents, press } = watched()
    const keys = new AppWindowBrowserKeys(contents, 'darwin')
    const toolbarBrowserKey = vi.fn(() => true)
    keys.setTarget({ toolbarBrowserKey })
    expect(press(CMD_R)).toEqual({ page: false, menu: false })
    expect(toolbarBrowserKey).toHaveBeenCalledTimes(1)
  })
})

describe('View > Reload in a packaged build', () => {
  const BY_KEY = { triggeredByAccelerator: true, metaKey: true }
  const BY_MOUSE = { triggeredByAccelerator: false }
  /** Picked with the arrows and Enter: Electron calls that an accelerator too. */
  const BY_ENTER = { triggeredByAccelerator: true, metaKey: false, ctrlKey: false }

  function run(label: string, event: object | undefined) {
    const webContents = { reload: vi.fn(), reloadIgnoringCache: vi.fn() }
    electron.BrowserWindow.getFocusedWindow.mockReturnValue({ id: 7, isDestroyed: () => false, webContents })
    const { template } = createApplicationMenu() as unknown as {
      template: Array<{ label: string; submenu: Array<{ label?: string; click: (item: unknown, window: unknown, event: unknown) => void }> }>
    }
    template.find(menu => menu.label === 'View')!.submenu.find(item => item.label === label)!.click(undefined, undefined, event)
    return webContents.reload.mock.calls.length + webContents.reloadIgnoringCache.mock.calls.length
  }

  it.each(['Reload', 'Force Reload'])('%s by its key never reloads the window', label => {
    expect(run(label, BY_KEY)).toBe(0)
    expect(run(label, { triggeredByAccelerator: true, ctrlKey: true })).toBe(0)
  })

  it('by its key still reloads a preview: a press inside the page comes this way', () => {
    const preview = vi.fn(() => true)
    setPreviewReloadHandler(preview)
    expect(run('Force Reload', BY_KEY)).toBe(0)
    expect(preview).toHaveBeenCalledExactlyOnceWith(7, true)
  })

  it.each([
    ['with the mouse', BY_MOUSE],
    ['with the arrows and Enter', BY_ENTER],
    ['by code', undefined]
  ])('picked in the menu %s with no preview tab active: the window reloads, as before', (_name, event) => {
    expect(run('Reload', event)).toBe(1)
  })

  it('a development build keeps the window reload on the key', () => {
    electron.app.isPackaged = false
    expect(run('Reload', BY_KEY)).toBe(1)
  })
})
