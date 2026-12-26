// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fromId, createFromBitmap, createFromBuffer, logger, getSwitchValue, openBandWindow, nativeTheme, getColor, labelHandler, commentHandler, labelSupport, openLabelWindow } = vi.hoisted(() => ({
  labelHandler: vi.fn(),
  commentHandler: vi.fn(),
  labelSupport: { supported: true },
  openLabelWindow: vi.fn(() => ({ show: vi.fn(), move: vi.fn(), hide: vi.fn(), destroy: vi.fn(), state: vi.fn() })),
  nativeTheme: { inForcedColorsMode: false },
  getColor: vi.fn((): string => '#0078d7ff'),
  createFromBuffer: vi.fn(),
  fromId: vi.fn(),
  getSwitchValue: vi.fn(() => ''),
  openBandWindow: vi.fn(() => ({ draw: vi.fn(), hide: vi.fn(), destroy: vi.fn() })),
  createFromBitmap: vi.fn(() => ({ toPNG: () => Buffer.from([137, 80]) })),
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))
vi.mock('electron', () => ({ app: { commandLine: { getSwitchValue } }, BrowserWindow: { fromId }, nativeImage: { createFromBitmap, createFromBuffer }, nativeTheme, systemPreferences: { getColor } }))
vi.mock('./pickBandWindow', async (importOriginal) => ({ ...(await importOriginal<typeof import('./pickBandWindow')>()), openBandWindow }))
vi.mock('../../LoggingService', () => ({ logger }))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))
vi.mock('../../../ipc/browserTab/pick-handlers', () => ({ registerBrowserTabPickHandlers: vi.fn() }))
vi.mock('../../../ipc/browserTab/label-handlers', () => ({ registerSelectLabelHandler: labelHandler }))
vi.mock('../../../ipc/browserTab/comment-handlers', () => ({ registerBrowserTabCommentHandler: commentHandler }))
vi.mock('../../menuLayer/menuLayerWindows', () => ({ labelOverPageSupported: () => labelSupport.supported, menuLayerOfWindow: () => null, findLayerOfWindow: () => null }))
vi.mock('./pickLabelWindow', () => ({ openLabelWindow }))
vi.mock('../../preview/comments/htmlCommentParseClient', () => ({ sharedHtmlCommentParseClient: () => ({ runJob: vi.fn() }) }))

import { TabZoomSignal } from '../page/TabZoomSignal'
import { createManualClock } from '../../../../shared/clock'
import { BROWSER_TAB_EVENTS } from '../../../../shared/ipc/browser-tab-channels'
import type { BrowserTab } from '../BrowserTab'
import type { BrowserSurface } from '../surface/BrowserSurface'
import { BrowserProjectTeardown } from '../browserProjectTeardown'
import { bandOpener, decodePng, encodePng, forcedHighlight, installBrowserPicks, registerPickSession, selectLabelsForTests } from './pickAppSetup'
import { FakePickCdp } from './__test-helpers__/fakePickCdp'

function session() {
  const listeners: Array<(prev: unknown, next: { realRoot: string } | null) => void> = []
  return { onChange: vi.fn((l: (typeof listeners)[number]) => (listeners.push(l), () => undefined)), current: () => null }
}

describe('pickAppSetup', () => {
  beforeEach(() => vi.clearAllMocks())

  describe('forcedHighlight (#507 D4)', () => {
    const platform = process.platform
    const setPlatform = (value: NodeJS.Platform): void => void Object.defineProperty(process, 'platform', { value, configurable: true })
    afterEach(() => {
      setPlatform(platform)
      nativeTheme.inForcedColorsMode = false
    })

    it('is the system highlight colour only on Windows with forced colours on', () => {
      setPlatform('win32')
      expect(forcedHighlight()).toBeNull()
      expect(getColor).not.toHaveBeenCalled()
      nativeTheme.inForcedColorsMode = true
      expect(forcedHighlight()).toBe('#0078d7ff')
      expect(getColor).toHaveBeenCalledWith('highlight')
      setPlatform('darwin')
      expect(forcedHighlight()).toBeNull()
    })

    it('a failed read draws the product colours', () => {
      setPlatform('win32')
      nativeTheme.inForcedColorsMode = true
      getColor.mockImplementationOnce(() => {
        throw new Error('unsupported')
      })
      expect(forcedHighlight()).toBeNull()
    })
  })

  it('encodes a BGRA bitmap as PNG through Electron', () => {
    const data = new Uint8Array(16)
    expect(encodePng({ data, width: 2, height: 2 })).toEqual(new Uint8Array([137, 80]))
    expect(createFromBitmap).toHaveBeenCalledWith(expect.any(Buffer), { width: 2, height: 2 })
  })

  it('#499 decodes the device-size PNG to a BGRA bitmap, and refuses an empty or a short one', () => {
    const image = (width: number, height: number, bytes: number, empty = false) => ({ getSize: () => ({ width, height }), isEmpty: () => empty, toBitmap: () => Buffer.alloc(bytes) })
    createFromBuffer.mockReturnValueOnce(image(2, 3, 24))
    expect(decodePng(new Uint8Array([137, 80]))).toMatchObject({ width: 2, height: 3, data: expect.any(Uint8Array) })
    createFromBuffer.mockReturnValueOnce(image(0, 0, 0, true))
    expect(decodePng(new Uint8Array([1]))).toBeNull()
    createFromBuffer.mockReturnValueOnce(image(2, 3, 20))
    expect(decodePng(new Uint8Array([1]))).toBeNull()
  })

  it('registers the pick channels over the lazily reached tab service, and follows the project for expiry', () => {
    const registerHandlers = vi.fn()
    const service = { tabOf: vi.fn(() => null), inputFor: vi.fn(() => null) }
    const projectSession = session()
    const setup = installBrowserPicks({ clock: createManualClock(), tabs: () => service as never, projectSession: projectSession as never, terminals: () => null, teardown: new BrowserProjectTeardown(), registerHandlers })
    const { tabs, picks } = registerHandlers.mock.calls[0][0]
    expect(picks).toBe(setup.picks)
    tabs.tabOf(1, 'browser-tab-1')
    tabs.inputFor({})
    expect(service.tabOf).toHaveBeenCalledWith(1, 'browser-tab-1')
    expect(service.inputFor).toHaveBeenCalled()
    expect(projectSession.onChange).toHaveBeenCalledTimes(1)
  })

  it('attaches the pick pipeline after the page features, sending schema-checked events to the owning window only', () => {
    const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false })
    const cdp = new FakePickCdp()
    registerPickSession(contents, cdp)
    const send = vi.fn()
    const window = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send } }
    fromId.mockReturnValue(window)
    const input = { state: vi.fn(), dispatch: vi.fn(), attachPick: vi.fn() }
    const setup = installBrowserPicks({
      clock: createManualClock(),
      tabs: () => ({ tabOf: () => null, inputFor: () => input }) as never,
      projectSession: session() as never,
      terminals: () => null,
      teardown: new BrowserProjectTeardown(),
      registerHandlers: vi.fn()
    })
    const features = { attachTab: vi.fn(() => 'page'), detachTab: vi.fn() }
    const wrapped = setup.withPicks(features)
    const tab = { id: 'browser-tab-1', windowId: 3, contents, projectRoot: '/p', zoomSignal: new TabZoomSignal(), surface: { placement: () => null, watchPlacement: () => () => undefined } satisfies Partial<BrowserSurface> } as unknown as BrowserTab
    expect(wrapped.attachTab(tab, 'events', 'hang')).toBe('page')
    expect(features.attachTab).toHaveBeenCalledWith(tab, 'events', 'hang')
    expect(input.attachPick).toHaveBeenCalledTimes(1)
    const pick = setup.picks.forTab(tab)!
    expect(pick).not.toBeNull()

    // A valid event reaches the owner; one that fails its schema is dropped and logged.
    ;(pick as unknown as { deps: { events: { pick(e: unknown): void } } }).deps.events.pick({ tabId: 'browser-tab-1', kind: 'mode', on: true })
    expect(send).toHaveBeenCalledWith(BROWSER_TAB_EVENTS.pick, { tabId: 'browser-tab-1', kind: 'mode', on: true })
    ;(pick as unknown as { deps: { events: { pick(e: unknown): void } } }).deps.events.pick({ tabId: 'browser-tab-1', kind: 'mode', on: 'yes' })
    expect(send).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith('Dropped a browser pick event that does not match its schema', undefined, { kind: 'mode' })

    // The window went: nothing is sent.
    fromId.mockReturnValue(null)
    ;(pick as unknown as { deps: { events: { pick(e: unknown): void } } }).deps.events.pick({ tabId: 'browser-tab-1', kind: 'mode', on: false })
    expect(send).toHaveBeenCalledTimes(1)

    wrapped.detachTab('page')
    expect(features.detachTab).toHaveBeenCalledWith('page')
  })

  it('registers the endPick and abortCaptureWrites stages on the teardown', () => {
    const teardown = new BrowserProjectTeardown()
    const onStage = vi.spyOn(teardown, 'onStage')
    installBrowserPicks({ clock: createManualClock(), tabs: () => ({}) as never, projectSession: session() as never, terminals: () => null, teardown, registerHandlers: vi.fn() })
    expect(onStage.mock.calls.map(([stage]) => stage)).toEqual(['endPick', 'abortCaptureWrites'])
  })

  it('attaches no pipeline for a tab whose window is gone', () => {
    fromId.mockReturnValue({ isDestroyed: () => true })
    const input = { state: vi.fn(), dispatch: vi.fn(), attachPick: vi.fn() }
    const setup = installBrowserPicks({
      clock: createManualClock(),
      tabs: () => ({ tabOf: () => null, inputFor: () => input }) as never,
      projectSession: session() as never,
      terminals: () => null,
      teardown: new BrowserProjectTeardown(),
      registerHandlers: vi.fn()
    })
    setup.withPicks({ attachTab: () => 'page', detachTab: () => undefined }).attachTab({ id: 'browser-tab-2', windowId: 4 } as unknown as BrowserTab, null, null)
    expect(input.attachPick).not.toHaveBeenCalled()
  })

  describe('bandOpener (the live outline’s window, ADR 0007 decision 6 amended 2026-11-05)', () => {
    const platform = process.platform
    const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value, configurable: true })
    afterEach(() => setPlatform(platform))

    it('opens the band window over the live browser window named by id, and none over a closed one', () => {
      setPlatform('darwin')
      const open = bandOpener()!
      const events = { moved: vi.fn(), hidden: vi.fn(), closed: vi.fn() }
      const window = { isDestroyed: () => false }
      fromId.mockReturnValue(window)
      const surface = open(7, events)
      expect(surface).not.toBeNull()
      expect(surface).toBe(openBandWindow.mock.results.at(-1)?.value)
      expect(fromId).toHaveBeenCalledWith(7)
      expect(openBandWindow).toHaveBeenCalledWith(window, events)
      fromId.mockReturnValue(null)
      expect(open(8, events)).toBeNull()
      fromId.mockReturnValue({ isDestroyed: () => true })
      expect(open(9, events)).toBeNull()
    })

    it('is absent under Wayland, where a child window cannot be placed, so the engine draws the outline', () => {
      setPlatform('linux')
      getSwitchValue.mockReturnValue('wayland')
      expect(bandOpener()).toBeNull()
      expect(getSwitchValue).toHaveBeenCalledWith('ozone-platform')
      getSwitchValue.mockReturnValue('x11')
      expect(bandOpener()).not.toBeNull()
    })
  })
  describe('the app wiring: Select labels over the page and Add comment (#530 slices 12, 13)', () => {
    afterEach(() => {
      labelSupport.supported = true
    })

    function install(extra: Partial<Parameters<typeof installBrowserPicks>[0]> = {}) {
      return installBrowserPicks({ clock: createManualClock(), tabs: () => ({ tabOf: () => null, inputFor: () => null }) as never, projectSession: session() as never, terminals: () => null, teardown: new BrowserProjectTeardown(), ...extra })
    }

    function labelTab(placement: { clip: { x: number; y: number; width: number; height: number } } | null) {
      const watchPlacement = vi.fn(() => () => undefined)
      const tab = { id: 'browser-tab-9', windowId: 5, contents: { once: vi.fn() }, surface: { placement: () => placement, watchPlacement } } as unknown as BrowserTab
      return { tab, watchPlacement }
    }

    it('registers the Select label and the comment channels, the comment one only with a display address', () => {
      install()
      expect(labelHandler).toHaveBeenCalledTimes(1)
      expect(commentHandler).not.toHaveBeenCalled()
      const setup = install({ displayAddress: () => null, commentAccess: null })
      expect(commentHandler).toHaveBeenCalledWith(expect.objectContaining({ picks: setup.picks, comments: expect.anything() }))
      expect(labelHandler.mock.calls.at(-1)?.[0].labels).toBe(selectLabelsForTests())
    })

    it('opens a label window over the tab’s live window, placed in the page area in screen DIP, and follows the page', () => {
      install()
      const host = { isDestroyed: () => false, getContentBounds: () => ({ x: 100, y: 50, width: 900, height: 700 }) }
      fromId.mockReturnValue(host)
      const { tab, watchPlacement } = labelTab({ clip: { x: 10, y: 40, width: 600, height: 400 } })
      const labels = selectLabelsForTests()!
      labels.set(tab, 'Select mode')
      expect(fromId).toHaveBeenCalledWith(5)
      expect(openLabelWindow).toHaveBeenCalledWith(host, expect.objectContaining({ closed: expect.any(Function) }))
      expect(watchPlacement).toHaveBeenCalledTimes(1)
      const surface = openLabelWindow.mock.results.at(-1)?.value as { show: ReturnType<typeof vi.fn> }
      const area = surface.show.mock.calls[0][1] as () => unknown
      expect(area()).toEqual({ x: 110, y: 90, width: 600, height: 400 })
      // The window's own close forgets the tab.
      ;(openLabelWindow.mock.calls.at(-1) as unknown as [unknown, { closed: () => void }])[1].closed()
      expect(labels.has('browser-tab-9')).toBe(false)
    })

    it('has no page area while the page is out of its window or its window is gone', () => {
      install()
      fromId.mockReturnValue({ isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 1, height: 1 }) })
      const outside = labelTab(null)
      selectLabelsForTests()!.set(outside.tab, 'a')
      const surface = openLabelWindow.mock.results.at(-1)?.value as { show: ReturnType<typeof vi.fn> }
      expect((surface.show.mock.calls[0][1] as () => unknown)()).toBeNull()
      fromId.mockReturnValue(null)
      const placed = labelTab({ clip: { x: 0, y: 0, width: 1, height: 1 } })
      fromId.mockReturnValueOnce({ isDestroyed: () => false })
      selectLabelsForTests()!.set({ ...placed.tab, id: 'browser-tab-10' } as BrowserTab, 'b')
      const next = openLabelWindow.mock.results.at(-1)?.value as { show: ReturnType<typeof vi.fn> }
      expect((next.show.mock.calls[0][1] as () => unknown)()).toBeNull()
    })

    it('opens no label window where the label cannot be drawn over the page, or the tab’s window is gone', () => {
      labelSupport.supported = false
      install()
      fromId.mockReturnValue({ isDestroyed: () => false })
      selectLabelsForTests()!.set(labelTab(null).tab, 'a')
      expect(openLabelWindow).not.toHaveBeenCalled()
      labelSupport.supported = true
      install()
      fromId.mockReturnValue({ isDestroyed: () => true })
      selectLabelsForTests()!.set(labelTab(null).tab, 'a')
      expect(openLabelWindow).not.toHaveBeenCalled()
    })
  })
})
