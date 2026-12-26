// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Open project / Change project in the File menu: which one shows, and whom it asks. */
import type { Menu, MenuItem } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { FakeWindow, focused, all, kind } = vi.hoisted(() => {
  const focused = { current: null as unknown }
  const all = { current: [] as unknown[] }
  class FakeWindow {
    readonly webContents = { send: vi.fn(), kind: null as string | null }
    readonly restore = vi.fn()
    readonly focus = vi.fn()
    constructor(
      private readonly minimized = false,
      ownKind: string | null = null
    ) {
      this.webContents.kind = ownKind
    }
    isDestroyed(): boolean {
      return false
    }
    isMinimized(): boolean {
      return this.minimized
    }
    static getAllWindows(): unknown[] {
      return all.current
    }
    static getFocusedWindow(): unknown {
      return focused.current
    }
  }
  return { FakeWindow, focused, all, kind: { current: 'main' } }
})
const setApplicationMenu = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { name: 'ERFANA' },
  BrowserWindow: FakeWindow,
  Menu: {
    setApplicationMenu,
    buildFromTemplate: (template: { submenu: { id?: string }[] }[]) => ({
      getMenuItemById: (id: string) => template.flatMap((menu) => menu.submenu).find((item) => item.id === id) ?? null
    })
  }
}))
vi.mock('./utils/spawnNewInstance', () => ({ spawnNewInstance: vi.fn() }))
vi.mock('./ipc/appWebContents', () => ({ appWebContentsKind: (contents: { kind: string | null }) => contents.kind ?? kind.current }))

import { installApplicationMenu, sendNewBrowserTab } from './menu'
import { followProjectInMenu, projectMenuItems } from './menuProjectItems'

type Session = Parameters<typeof followProjectInMenu>[1]
type State = ReturnType<Session['current']>

function setup(startsWithProject: boolean) {
  const items = projectMenuItems()
  const menu = { getMenuItemById: (id: string) => items.find((item) => item.id === id) as unknown as MenuItem } as unknown as Menu
  let listener: Parameters<Session['onChange']>[0] = () => {}
  const state = { root: '/p' } as State
  const unsubscribe = vi.fn()
  const stop = followProjectInMenu(menu, {
    current: () => (startsWithProject ? state : null),
    onChange: (added) => {
      listener = added
      return unsubscribe
    }
  })
  return {
    items,
    stop,
    unsubscribe,
    shown: () => items.filter((item) => item.visible).map((item) => item.label),
    change: (open: boolean) => listener(null, open ? state : null)
  }
}

describe('project items of the File menu', () => {
  beforeEach(() => {
    kind.current = 'main'
    focused.current = new FakeWindow()
    all.current = []
  })

  it('shows Open project without a project and Change project with one, as it opens and closes', () => {
    const menu = setup(false)
    expect(menu.shown()).toEqual(['Open project'])
    menu.change(true)
    expect(menu.shown()).toEqual(['Change project'])
    menu.change(false)
    expect(menu.shown()).toEqual(['Open project'])
    menu.stop()
    expect(menu.unsubscribe).toHaveBeenCalledOnce()
  })

  it('shows Change project at once when a project is already open', () => {
    expect(setup(true).shown()).toEqual(['Change project'])
  })

  it('is in the menu of the app, which follows the project', () => {
    installApplicationMenu({ current: () => ({ root: '/p' }) as State, onChange: () => () => {} })
    const [menu] = setApplicationMenu.mock.calls[0] as [Menu]
    expect(menu.getMenuItemById('open-project')?.visible).toBe(false)
    expect(menu.getMenuItemById('change-project')?.visible).toBe(true)
  })

  it('asks the window of the click, and never a popup', () => {
    const { items } = setup(false)
    const clicked = new FakeWindow()
    const click = (window: unknown): void => items.forEach((item) => item.click!({} as MenuItem, window as never, {}))
    click(clicked)
    expect(clicked.webContents.send.mock.calls).toEqual([['project:openCommand'], ['project:openCommand']])
    kind.current = 'browserPopup'
    click(clicked)
    expect(clicked.webContents.send).toHaveBeenCalledTimes(2)
  })

  it('brings a minimized window back and asks it, when no window has the focus', () => {
    const minimized = new FakeWindow(true)
    focused.current = null
    all.current = [minimized]
    const [open] = setup(false).items
    open.click!({} as MenuItem, undefined, {})
    expect(minimized.restore).toHaveBeenCalledOnce()
    expect(minimized.focus).toHaveBeenCalledOnce()
    expect(minimized.webContents.send).toHaveBeenCalledWith('project:openCommand')
  })

  it('asks the main window when a popup is in front, and never the popup', () => {
    const popup = new FakeWindow(false, 'browserPopup')
    const main = new FakeWindow()
    all.current = [popup, main]
    const [open] = setup(false).items
    open.click!({} as MenuItem, popup as never, {})
    focused.current = popup
    open.click!({} as MenuItem, undefined, {})
    expect(main.webContents.send.mock.calls).toEqual([['project:openCommand'], ['project:openCommand']])
    expect(main.focus).toHaveBeenCalledTimes(2)
    expect(popup.webContents.send).not.toHaveBeenCalled()
  })

  it('leaves New browser tab as it was: with a popup in front it tells no window', () => {
    const popup = new FakeWindow(false, 'browserPopup')
    const main = new FakeWindow()
    all.current = [popup, main]
    focused.current = popup
    sendNewBrowserTab(undefined, true)
    expect(main.focus).not.toHaveBeenCalled()
    expect(main.webContents.send).not.toHaveBeenCalled()
  })
})
