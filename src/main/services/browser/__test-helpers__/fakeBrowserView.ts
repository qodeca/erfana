// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Fakes of a browser page view, its `webContents` and its window, for the
 * BrowserTab and BrowserTabService suites. Events are fired by hand with
 * `emit`, as Electron would.
 */
import { EventEmitter } from 'node:events'
import { vi } from 'vitest'
import type { WebContentsView } from 'electron'
import type { TabHost } from '../BrowserTab'

export interface FakeHistoryEntry {
  url: string
  title?: string
}

export class FakeContents extends EventEmitter {
  static nextId = 5000
  readonly id = FakeContents.nextId++
  destroyed = false
  loading = false
  devToolsOpen = false
  url = ''
  entries: FakeHistoryEntry[] = []
  index = -1
  windowOpenHandler: ((details: { url: string }) => { action: string }) | null = null
  /** `getType()`: a native view's page by default; a `<webview>` guest is `'webview'`. */
  type = 'browserView'

  constructor(readonly session: object = {}) {
    super()
  }

  getType(): string {
    return this.type
  }

  readonly navigationHistory = {
    canGoBack: (): boolean => this.index > 0,
    canGoForward: (): boolean => this.index < this.entries.length - 1,
    getActiveIndex: (): number => this.index,
    getEntryAtIndex: (i: number): FakeHistoryEntry | undefined => this.entries[i],
    getAllEntries: (): FakeHistoryEntry[] => [...this.entries],
    removeEntryAtIndex: (i: number): boolean => {
      if (i === this.index || i < 0 || i >= this.entries.length) return false
      this.entries = this.entries.filter((_entry, index) => index !== i)
      if (i < this.index) this.index -= 1
      return true
    },
    goBack: vi.fn(),
    goForward: vi.fn()
  }

  setWindowOpenHandler = vi.fn((handler: (details: { url: string }) => { action: string }) => {
    this.windowOpenHandler = handler
  })
  loadURL = vi.fn(async (_url: string): Promise<void> => undefined)
  stop = vi.fn()
  reload = vi.fn()
  reloadIgnoringCache = vi.fn()
  getZoomFactor = (): number => 1
  focus = vi.fn()
  /** Whether the page holds keyboard focus. */
  focused = false
  isFocused = (): boolean => this.focused
  getURL = (): string => this.url
  isLoading = (): boolean => this.loading
  isDestroyed = (): boolean => this.destroyed
  isDevToolsOpened = (): boolean => this.devToolsOpen
  openDevTools = vi.fn(() => {
    this.devToolsOpen = true
  })
  closeDevTools = vi.fn(() => {
    this.devToolsOpen = false
  })
  inspectElement = vi.fn()
  enableDeviceEmulation = vi.fn()
  disableDeviceEmulation = vi.fn()
  close = vi.fn(() => this.destroy())

  /** Mark destroyed and fire 'destroyed', as Electron does. */
  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('destroyed')
  }

  /** Commit `url` as a new history entry. */
  commit(url: string): void {
    this.entries = [...this.entries.slice(0, this.index + 1), { url }]
    this.index = this.entries.length - 1
    this.url = url
    this.emit('did-navigate', {}, url)
  }
}

export interface FakeView {
  view: WebContentsView
  contents: FakeContents
  setBounds: ReturnType<typeof vi.fn>
}

export function fakeView(session: object = {}): FakeView {
  const contents = new FakeContents(session)
  const setBounds = vi.fn()
  return { view: { webContents: contents, setBounds } as unknown as WebContentsView, contents, setBounds }
}

export interface FakeHost {
  host: TabHost
  addChildView: ReturnType<typeof vi.fn>
  removeChildView: ReturnType<typeof vi.fn>
  send: ReturnType<typeof vi.fn>
  /** The window's own `webContents.focus`. */
  focus: ReturnType<typeof vi.fn>
  destroy(): void
  zoom: number
  /** The window's own `webContents` events (`before-input-event`, `before-mouse-event`, `blur`), fired by hand. */
  windowEvents: EventEmitter
  /** What the window's `isFocused` answers. */
  windowFocused: boolean
  /** The app window's own events (`focus`), fired by hand. */
  appEvents: EventEmitter
}

let nextWindowId = 1

export function fakeHost(): FakeHost {
  let destroyed = false
  const windowEvents = new EventEmitter()
  const appEvents = new EventEmitter()
  const fake = {
    zoom: 1,
    windowEvents,
    appEvents,
    windowFocused: true,
    addChildView: vi.fn(),
    removeChildView: vi.fn(),
    send: vi.fn(),
    focus: vi.fn(),
    destroy: () => {
      destroyed = true
    }
  } as FakeHost
  const windowId = nextWindowId++
  fake.host = {
    id: windowId,
    isDestroyed: () => destroyed,
    isFocused: () => fake.windowFocused,
    on: (event: string, listener: (...args: unknown[]) => void) => appEvents.on(event, listener),
    removeListener: (event: string, listener: (...args: unknown[]) => void) => appEvents.removeListener(event, listener),
    getContentBounds: () => ({ x: 0, y: 0, width: 1200, height: 800 }),
    contentView: { addChildView: fake.addChildView, removeChildView: fake.removeChildView },
    webContents: {
      id: 10_000 + windowId,
      getZoomFactor: () => fake.zoom,
      send: fake.send,
      focus: fake.focus,
      isDestroyed: () => destroyed,
      on: (event: string, listener: (...args: unknown[]) => void) => windowEvents.on(event, listener),
      removeListener: (event: string, listener: (...args: unknown[]) => void) => windowEvents.removeListener(event, listener)
    }
  } as unknown as TabHost
  return fake
}
