// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Edit > Undo, Redo and Select All (DT-008): which page gets the command. With a browser tab open, Electron names
 * its `<webview>` page as focused while the focus is in the window, so on Windows and Linux the window decides.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import { EditCommandEventSchema } from '../shared/ipc/app-menu-schema'

interface FakePage {
  getType: () => string
  send: ReturnType<typeof vi.fn>
  undo: ReturnType<typeof vi.fn>
  redo: ReturnType<typeof vi.fn>
  selectAll: ReturnType<typeof vi.fn>
}

const { focus, kind, sendActionToFirstResponder } = vi.hoisted(() => ({
  focus: { page: null as unknown, window: null as unknown },
  kind: { current: 'main' as string | null },
  sendActionToFirstResponder: vi.fn()
}))

vi.mock('electron', () => ({
  Menu: { sendActionToFirstResponder },
  BrowserWindow: { getFocusedWindow: () => (focus.window === null ? null : { webContents: focus.window }) },
  webContents: { getFocusedWebContents: () => focus.page }
}))
vi.mock('./ipc/appWebContents', () => ({ appWebContentsKind: () => kind.current }))

import { selectAllItem, undoRedoItems } from './menuEditItems'

const page = (type: string): FakePage => ({ getType: () => type, send: vi.fn(), undo: vi.fn(), redo: vi.fn(), selectAll: vi.fn() })

const PICKED = { triggeredByAccelerator: false }
const PRESSED = { triggeredByAccelerator: true, ctrlKey: true }

function run(item: MenuItemConstructorOptions, event: object): void {
  ;(item.click as unknown as (item: unknown, window: unknown, event: object) => void)(null, null, event)
}

const COMMANDS = [
  ['undo', () => undoRedoItems()[0]],
  ['redo', () => undoRedoItems()[1]],
  ['selectAll', () => selectAllItem()]
] as const

const originalPlatform = process.platform
const setPlatform = (value: string): void => void Object.defineProperty(process, 'platform', { value, configurable: true })

let window: FakePage

beforeEach(() => {
  vi.clearAllMocks()
  window = page('window')
  focus.window = window
  focus.page = window
  kind.current = 'main'
})
afterEach(() => setPlatform(originalPlatform))

describe.each(['win32', 'linux'])('on %s', (platform) => {
  beforeEach(() => setPlatform(platform))

  it.each(COMMANDS)('%s: a browser tab that Electron names as focused gets nothing, and the window decides', (command, item) => {
    const tab = page('webview')
    focus.page = tab
    run(item(), PICKED)
    expect(tab[command]).not.toHaveBeenCalled()
    expect(window.send).toHaveBeenCalledExactlyOnceWith('app-menu:editCommand', { command, runEngineCommand: true })
  })

  it.each(COMMANDS)('%s: runs on the window itself, which adds only the source editor', (command, item) => {
    run(item(), PICKED)
    expect(window[command]).toHaveBeenCalledOnce()
    const [, sent] = window.send.mock.calls[0]
    expect(EditCommandEventSchema.parse(sent)).toEqual({ command, runEngineCommand: false })
  })

  it('runs on a page view of its own (an HTML preview), which does hold the focus', () => {
    const preview = page('browserView')
    focus.page = preview
    run(selectAllItem(), PICKED)
    expect(preview.selectAll).toHaveBeenCalledOnce()
    expect(window.selectAll).not.toHaveBeenCalled()
  })

  it('a key press never reaches the browser tab or the window: the page with the keyboard has answered it', () => {
    const tab = page('webview')
    focus.page = tab
    run(undoRedoItems()[0], PRESSED)
    expect(tab.undo).not.toHaveBeenCalled()
    expect(window.send).not.toHaveBeenCalled()
  })

  it('does nothing without a focused page or window', () => {
    focus.page = null
    focus.window = null
    expect(() => run(undoRedoItems()[0], PICKED)).not.toThrow()
  })
})

describe('on darwin', () => {
  beforeEach(() => setPlatform('darwin'))

  it.each(COMMANDS)('%s: goes to the view with the keyboard, and the window never runs it again', (command, item) => {
    const tab = page('webview')
    focus.page = tab
    run(item(), PICKED)
    expect(sendActionToFirstResponder).toHaveBeenCalledExactlyOnceWith(`${command}:`)
    expect(tab[command]).not.toHaveBeenCalled()
    expect(window.send).toHaveBeenCalledExactlyOnceWith('app-menu:editCommand', { command, runEngineCommand: false })
  })
})

it('tells only a main window, never a popup or an overlay', () => {
  setPlatform('win32')
  kind.current = 'browserPopup'
  run(undoRedoItems()[0], PICKED)
  expect(window.send).not.toHaveBeenCalled()
})

it.each([
  ['win32', 'Control+Y'],
  ['linux', 'Shift+CommandOrControl+Z'],
  ['darwin', 'Shift+CommandOrControl+Z']
])('on %s Redo keeps the key of the built-in role', (platform, accelerator) => {
  setPlatform(platform)
  expect(undoRedoItems().map((item) => item.accelerator)).toEqual(['CommandOrControl+Z', accelerator])
})
