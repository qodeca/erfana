// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

const { logger } = vi.hoisted(() => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger }))

import { TabZoomSignal } from '../page/TabZoomSignal'
import { createManualClock } from '../../../../shared/clock'
import { INITIAL_ROUTING_STATE, reduceRouting, type RoutingState } from '../../../../shared/browser/routingState'
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { BrowserTab, TabHost } from '../BrowserTab'
import type { BrowserSurface } from '../surface/BrowserSurface'
import type { TargetTerminals } from '../capture/BrowserTargetStatus'
import type { Bitmap } from '../capture/captureImage'
import { CAPTURES_REL } from '../capture/CaptureStore'
import type { TabInputPick } from '../input/BrowserTabInput'
import { BrowserPicks, SEND_READ_TIMEOUT_MS, STILL_COVER_WAIT_MS, TEARDOWN_WRITE_WAIT_MS, type TabPickInput } from './BrowserPicks'
import { BrowserProjectTeardown, TEARDOWN_STEP_TIMEOUT_MS } from '../browserProjectTeardown'
import type { BrowserTabPick } from './BrowserTabPick'
import { FakePickContents, settle } from './__test-helpers__/pickHarness'
import { samplePage } from './__test-helpers__/samplePage'

const OWNER = 42

function input(): TabPickInput & { pick: TabInputPick | null } {
  let state: RoutingState = { ...INITIAL_ROUTING_STATE, pageLoaded: true, focus: 'page' }
  const self: TabPickInput & { pick: TabInputPick | null } = {
    pick: null,
    state: () => state,
    dispatch(event) {
      const { state: next, effects } = reduceRouting(state, event)
      state = next
      for (const effect of effects) {
        if (effect.type === 'pickMode') self.pick?.mode(effect.on)
        else self.pick?.onEffect(effect)
      }
      return effects
    },
    attachPick(pick) {
      self.pick = pick
    }
  }
  return self
}

function terminals(kind: 'agent' | 'shell' | 'none' = 'agent'): TargetTerminals {
  return {
    getOwner: (id) => (kind === 'none' || id !== 'terminal-1' ? undefined : OWNER),
    getActivity: () => ({ busy: kind === 'agent', known: true })
  }
}

describe('BrowserPicks', () => {
  let root: string
  let encodePng: Mock<(bitmap: Bitmap) => Uint8Array>

  beforeEach(async () => {
    vi.clearAllMocks()
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'erfana-picks-')))
    encodePng = vi.fn((_bitmap: Bitmap) => new Uint8Array([137, 80, 78, 71]))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  /** The tab's document address: what Add comment keys on, not the page's `getURL()` (QG-7 S4). */
  const DOCUMENT_URL = 'http://127.0.0.1:4100/tok/page.html'

  function setup(over: { terminals?: TargetTerminals | null; comments?: { target: (input: unknown) => Promise<null> } } = {}) {
    const page = samplePage({ crossSite: false })
    const contents = new FakePickContents()
    const tab = {
      id: 'tab-1',
      contents,
      projectRoot: root,
      caseSensitive: true,
      windowId: 1,
      documentAddress: { current: () => DOCUMENT_URL },
      zoomSignal: new TabZoomSignal(), deviceMode: { applied: 'full', drawnScale: 1, viewPerCssPx: () => 1 * contents.getZoomFactor(), setFrozen: () => undefined, setTouchSuspended: async () => undefined, captureDevice: async () => ({ device: { kind: 'desktop' }, pageDevicePixelRatio: null }), pickEnded: () => undefined }, surface: { placement: () => ({ view: { x: 10, y: 20 } }), widthPreset: 'full', placedScale: 1, watchPlacement: () => () => undefined }
    } as unknown as BrowserTab
    const host = { isDestroyed: () => false, getContentBounds: () => ({ x: 100, y: 200, width: 800, height: 600 }) } as unknown as TabHost
    const clock = createManualClock(Date.UTC(2026, 10, 2, 21, 5, 9))
    const picks = new BrowserPicks({
      clock,
      encodePng,
      terminals: over.terminals === null ? undefined : () => over.terminals ?? terminals(),
      sessionOf: (c) => (c === contents ? page.cdp : null),
      ...(over.comments === undefined ? {} : { comments: over.comments as never })
    })
    const routing = input()
    const events: PickEvent[] = []
    const pick = picks.attach(tab, host, routing, (e) => events.push(e))!
    return { page, contents, tab, host, picks, pick, routing, events, clock }
  }

  async function held(s: ReturnType<typeof setup>): Promise<string> {
    s.routing.dispatch({ type: 'pickButton' })
    await settle()
    s.contents.mouse('mouseMove', 35, 30)
    await settle()
    s.routing.dispatch({ type: 'enter', now: s.clock.now() })
    await settle()
    const id = s.pick.capture?.id
    if (id === undefined) throw new Error('no capture')
    return id
  }

  describe('attach', () => {
    it('gives a tab its pick pipeline wired to its routing, once; events go to the owning window', async () => {
      const s = setup()
      expect(s.picks.forTab(s.tab)).toBe(s.pick)
      expect(s.picks.attach(s.tab, s.host, input(), () => undefined)).toBeNull()
      s.routing.pick!.mode(true)
      await settle()
      expect(s.pick.isActive).toBe(true)
      // Up with nothing hovered outlines the keyboard start target (plan D29); the event reaches the window.
      s.routing.pick!.refine('parent')
      await settle()
      expect(s.events.some((e) => e.kind === 'highlight' && e.byKey === true)).toBe(true)
    })

    it('tells the test hook seam of every command the tab’s pick pipeline sent, in send order (plan D10)', async () => {
      const s = setup()
      expect(s.picks.cdpSent).toBeNull()
      const recorded: Array<[string, string, string]> = []
      s.picks.cdpSent = (tabId, method, sessionKey) => void recorded.push([tabId, method, sessionKey])
      await held(s)
      // `Debugger.pause` goes out only in the freeze, after the capture's reads – some of them disk reads on the
      // thread pool, which no count of event-loop turns waits for – so wait for the freeze itself.
      await vi.waitFor(() => expect(s.events.some((e) => e.kind === 'frozen')).toBe(true))
      expect(recorded.length).toBeGreaterThan(0)
      expect(recorded.every(([tabId]) => tabId === 'tab-1')).toBe(true)
      expect(recorded.map(([, method, sessionKey]) => `${sessionKey}:${method}`)).toEqual(s.page.cdp.sent.map((c) => `${c.sessionKey}:${c.method}`))
      expect(recorded.map(([, method]) => method)).toEqual(expect.arrayContaining(['Runtime.callFunctionOn', 'Debugger.pause']))
      // Unset again, the pipeline sends as before and nobody is told.
      s.picks.cdpSent = null
      const before = recorded.length
      s.contents.mouse('mouseMove', 36, 31)
      await settle()
      expect(recorded).toHaveLength(before)
    })

    it('takes the tab\'s CDP session from sessionOf, by the tab\'s page', () => {
      const s = setup()
      const sessionOf = vi.fn(() => null)
      const picks = new BrowserPicks({ clock: s.clock, encodePng, sessionOf })
      expect(picks.attach(s.tab, s.host, input(), () => undefined)).toBeNull()
      expect(sessionOf).toHaveBeenCalledWith(s.contents)
    })

    it('attaches nothing without routing or a CDP session', () => {
      const picks = new BrowserPicks({ clock: createManualClock(), encodePng })
      const tab = { id: 't', contents: new FakePickContents() } as unknown as BrowserTab
      expect(picks.attach(tab, {} as TabHost, null, () => undefined)).toBeNull()
      expect(picks.attach(tab, {} as TabHost, input(), () => undefined)).toBeNull()
      expect(picks.attachTab(tab, {} as TabHost, null, input(), { pick: () => undefined })).toBeNull()
    })

    it('#499 takes the device-size image only once the still image took the view out, holding it out meanwhile', async () => {
      const page = samplePage({ crossSite: false })
      const contents = new FakePickContents()
      let attached = true
      const watchers = new Set<() => void>()
      const order: string[] = []
      const tab = {
        id: 'tab-d',
        contents,
        projectRoot: root,
        windowId: 1,
        deviceMode: {
          applied: 'phone',
          mechanism: 'device',
          drawnScale: 1, viewPerCssPx: () => 1 * contents.getZoomFactor(),
          setFrozen: () => undefined,
          setTouchSuspended: async () => undefined,
          captureDevice: async () => ({ device: { kind: 'desktop' }, pageDevicePixelRatio: null }), pickEnded: () => undefined,
          deviceScreenshot: async () => (order.push('shot'), new Uint8Array([1]))
        },
        zoomSignal: new TabZoomSignal(),
        surface: {
          placement: () => null,
          isAttached: () => attached,
          watchPlacement: (l: () => void) => (watchers.add(l), () => watchers.delete(l)),
          // Idempotent, as TabViewFrame.holdOut's release is.
          holdOut: () => {
            order.push('hold')
            let released = false
            return () => {
              if (!released) order.push('release')
              released = true
            }
          }
        } satisfies Partial<BrowserSurface>
      } as unknown as BrowserTab
      const clock = createManualClock(0)
      const image = { data: new Uint8Array(4), width: 1, height: 1 }
      const picks = new BrowserPicks({ clock, encodePng, decodePng: () => image, sessionOf: (c) => (c === contents ? page.cdp : null) })
      const pick = picks.attach(tab, { isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) } as unknown as TabHost, input(), () => undefined)!
      const deviceImage = (pick as unknown as { deps: { deviceImage: (menuClosed: AbortSignal) => Promise<unknown> } }).deps.deviceImage
      const open = (): AbortSignal => new AbortController().signal
      const taken = deviceImage(open())
      await settle()
      expect(order).toEqual([])
      attached = false
      for (const l of watchers) l()
      await expect(taken).resolves.toBe(image)
      expect(order).toEqual(['hold', 'shot', 'release'])
      // The view never leaves: no capture, the view-size image stays.
      attached = true
      order.length = 0
      const stuck = deviceImage(open())
      await settle()
      clock.advance(STILL_COVER_WAIT_MS)
      await expect(stuck).resolves.toBeNull()
      expect(order).toEqual([])
      // Already out (the menu's still covers): no wait; a PNG that does not decode keeps the view-size image.
      attached = false
      const undecodable = new BrowserPicks({ clock, encodePng, decodePng: () => null, sessionOf: (c) => (c === contents ? page.cdp : null) })
      const other = undecodable.attach(tab, { isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) } as unknown as TabHost, input(), () => undefined)!
      await expect((other as unknown as { deps: { deviceImage: (menuClosed: AbortSignal) => Promise<unknown> } }).deps.deviceImage(open())).resolves.toBeNull()
      // L-1: the menu closes while the screenshot is out – the hold goes at once, and the late image is dropped.
      let finishShot: (png: Uint8Array) => void = () => undefined
      ;(tab.deviceMode as unknown as { deviceScreenshot: () => Promise<Uint8Array> }).deviceScreenshot = () =>
        new Promise((resolve) => {
          order.push('shot')
          finishShot = resolve
        })
      order.length = 0
      const menu = new AbortController()
      const late = deviceImage(menu.signal)
      await settle()
      expect(order).toEqual(['hold', 'shot'])
      menu.abort()
      expect(order).toEqual(['hold', 'shot', 'release'])
      finishShot(new Uint8Array([1]))
      await expect(late).resolves.toBeNull()
      expect(order).toEqual(['hold', 'shot', 'release'])
      // A menu already closed takes nothing.
      order.length = 0
      await expect(deviceImage(menu.signal)).resolves.toBeNull()
      expect(order).toEqual([])
      // Outside device mode nothing is taken.
      ;(tab.deviceMode as unknown as { mechanism: string }).mechanism = 'none'
      order.length = 0
      await expect(deviceImage(open())).resolves.toBeNull()
      expect(order).toEqual([])
      // Engine plan A5 (T5.2): on the <webview> engine the element cannot leave the window – no wait, no hold, no shot,
      // even with the page counted out of the window.
      ;(tab.deviceMode as unknown as { mechanism: string }).mechanism = 'device'
      ;(tab.surface as unknown as { engine: string }).engine = 'webview'
      attached = false
      await expect(deviceImage(open())).resolves.toBeNull()
      expect(order).toEqual([])
      // A native view that stays in the window under the menu layer is the same: its outline is painted on it.
      ;(tab.surface as unknown as { engine: string }).engine = 'view'
      const layered = new BrowserPicks({ clock, encodePng, decodePng: () => image, menuInLayer: () => true, sessionOf: (c) => (c === contents ? page.cdp : null) })
      const under = layered.attach(tab, { id: 7, isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) } as unknown as TabHost, input(), () => undefined)!
      await expect((under as unknown as { deps: { deviceImage: (menuClosed: AbortSignal) => Promise<unknown> } }).deps.deviceImage(open())).resolves.toBeNull()
      expect(order).toEqual([])
    })

    it('places the pointer origin at the window content plus the view, none while the host is gone', () => {
      const s = setup()
      const deps = (s.pick as unknown as { deps: { viewOrigin: () => unknown; widthPreset: () => unknown; projectRoot: () => unknown } }).deps
      expect(deps.viewOrigin()).toEqual({ x: 110, y: 220 })
      expect(deps.widthPreset()).toEqual({ kind: 'preset', name: 'Full width' })
      expect(deps.projectRoot()).toBe(root)
      const gone = setup()
      ;(gone.host as unknown as { isDestroyed: () => boolean }).isDestroyed = () => true
      const goneDeps = (gone.pick as unknown as { deps: { viewOrigin: () => unknown } }).deps
      expect(goneDeps.viewOrigin()).toBeNull()
    })

    it('draws the live outline on a band over the tab’s window, at the page area on the screen, following its placement', async () => {
      const page = samplePage({ crossSite: false })
      const contents = new FakePickContents()
      contents.zoom = 2
      const watchers = new Set<() => void>()
      let placed: { clip: object; view: object } | null = { clip: { x: 10, y: 40, width: 400, height: 300 }, view: { x: 10, y: 20, width: 400, height: 320 } }
      const tab = {
        id: 'tab-b',
        contents,
        projectRoot: root,
        windowId: 7,
        zoomSignal: new TabZoomSignal(), deviceMode: { applied: 'full', drawnScale: 1, viewPerCssPx: () => 1 * contents.getZoomFactor(), setFrozen: () => undefined, setTouchSuspended: async () => undefined, captureDevice: async () => ({ device: { kind: 'desktop' }, pageDevicePixelRatio: null }), pickEnded: () => undefined }, surface: {
          placement: () => placed,
          widthPreset: 'full',
          placedScale: 1,
          watchPlacement: (l: () => void) => (watchers.add(l), () => watchers.delete(l))
        }
      } as unknown as BrowserTab
      const host = { id: 7, isDestroyed: () => false, getContentBounds: () => ({ x: 100, y: 200, width: 800, height: 600 }) } as unknown as TabHost
      const draws: Array<{ bounds: unknown; first: unknown }> = []
      const surface = {
        draw: vi.fn((bounds: unknown, strips: ReadonlyArray<{ rect: unknown }>): void => {
          draws.push({ bounds, first: strips[0]?.rect })
        }),
        hide: vi.fn(),
        destroy: vi.fn()
      }
      const openBand = vi.fn(() => surface)
      const picks = new BrowserPicks({ clock: createManualClock(), encodePng, sessionOf: () => page.cdp, openBand })
      expect(picks.bandDrawn).toBeNull()
      const bandDrawn = vi.fn()
      picks.bandDrawn = bandDrawn
      const routing = input()
      const pick = picks.attach(tab, host, routing, () => undefined)!
      routing.dispatch({ type: 'pickButton' })
      await settle()
      contents.mouse('mouseMove', 35 * 2, 30 * 2)
      await settle()
      expect(openBand).toHaveBeenCalledWith(7, expect.objectContaining({ moved: expect.any(Function) }))
      expect(page.cdp.calls('Overlay.highlightQuad')).toEqual([])
      // The surface covers the page area on the screen; the element (30, 25 at zoom 2) sits 20 px above the clip's top. The first strip is its fill (#507).
      expect(draws[0]).toEqual({ bounds: { x: 110, y: 240, width: 400, height: 300 }, first: { x: 60, y: 30, width: 80, height: 40 } })
      // The test hook's seam hears of the draw, with the tab and the element's box in CSS px.
      expect(bandDrawn).toHaveBeenCalledTimes(1)
      expect(bandDrawn).toHaveBeenCalledWith('tab-b', expect.objectContaining({ x: 30, y: 25 }), expect.objectContaining({ bounds: { x: 110, y: 240, width: 400, height: 300 } }))
      // The page is taken out of the window: the band hides; placed again, it draws again.
      placed = null
      for (const w of watchers) w()
      expect(surface.hide).toHaveBeenCalledTimes(1)
      placed = { clip: { x: 10, y: 40, width: 400, height: 300 }, view: { x: 10, y: 20, width: 400, height: 320 } }
      for (const w of watchers) w()
      expect(draws).toHaveLength(2)
      // A closed page has no placement.
      contents.destroyed = true
      for (const w of watchers) w()
      expect(surface.hide).toHaveBeenCalledTimes(2)
      contents.destroyed = false
      picks.forgetTab('tab-b')
      expect(surface.destroy).toHaveBeenCalledTimes(1)
      expect(watchers.size).toBe(0)
      expect(pick.isActive).toBe(true)
    })

    it('#497 maps the outline through the page zoom times the shrink-to-fit scale', async () => {
      const page = samplePage({ crossSite: false })
      const contents = new FakePickContents()
      contents.zoom = 2
      const placed = { clip: { x: 10, y: 40, width: 400, height: 300 }, view: { x: 10, y: 20, width: 400, height: 320 } }
      const tab = {
        id: 'tab-s',
        contents,
        projectRoot: root,
        windowId: 7,
        zoomSignal: new TabZoomSignal(), deviceMode: { applied: 'tablet', drawnScale: 0.5, viewPerCssPx: () => 0.5 * contents.getZoomFactor(), setFrozen: () => undefined, setTouchSuspended: async () => undefined, captureDevice: async () => ({ device: { kind: 'desktop' }, pageDevicePixelRatio: null }), pickEnded: () => undefined }, surface: { placement: () => placed, widthPreset: 'tablet', placedScale: 0.5, watchPlacement: () => () => undefined }
      } as unknown as BrowserTab
      const host = { id: 7, isDestroyed: () => false, getContentBounds: () => ({ x: 100, y: 200, width: 800, height: 600 }) } as unknown as TabHost
      const draws: unknown[] = []
      const surface = { draw: vi.fn((_b: unknown, strips: ReadonlyArray<{ rect: unknown }>) => void draws.push(strips[0]?.rect)), hide: vi.fn(), destroy: vi.fn() }
      const picks = new BrowserPicks({ clock: createManualClock(), encodePng, sessionOf: () => page.cdp, openBand: () => surface })
      const bandDrawn = vi.fn()
      picks.bandDrawn = bandDrawn
      const routing = input()
      picks.attach(tab, host, routing, () => undefined)
      routing.dispatch({ type: 'pickButton' })
      await settle()
      // Zoom 2 × scale 0.5: one view DIP per CSS px, so the pointer at (35, 30) is over the element at (30, 25).
      contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(bandDrawn).toHaveBeenCalledWith('tab-s', expect.objectContaining({ x: 30, y: 25 }), expect.anything())
      // At the same scale as the band test's zoom 1: the element's left edge 30 px into the view, where its fill starts.
      expect(draws[0]).toEqual({ x: 30, y: 5, width: 40, height: 20 })
      picks.forgetTab('tab-s')
    })

    it('opens no band over a closed window, and logs a band that fails to draw before the engine takes over', async () => {
      const page = samplePage({ crossSite: false })
      const contents = new FakePickContents()
      const tab = { id: 'tab-c', contents, projectRoot: root, windowId: 7, zoomSignal: new TabZoomSignal(), deviceMode: { applied: 'full', drawnScale: 1, viewPerCssPx: () => 1 * contents.getZoomFactor(), setFrozen: () => undefined, setTouchSuspended: async () => undefined, captureDevice: async () => ({ device: { kind: 'desktop' }, pageDevicePixelRatio: null }), pickEnded: () => undefined }, surface: { placement: () => ({ clip: { x: 0, y: 0, width: 800, height: 600 }, view: { x: 0, y: 0, width: 800, height: 600 } }), widthPreset: 'full', placedScale: 1, watchPlacement: () => () => undefined } } as unknown as BrowserTab
      const gone = { id: 7, isDestroyed: () => true, getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) } as unknown as TabHost
      const openBand = vi.fn(() => ({ draw: () => undefined, hide: () => undefined, destroy: () => undefined }))
      const closed = new BrowserPicks({ clock: createManualClock(), encodePng, sessionOf: () => page.cdp, openBand })
      const routing = input()
      closed.attach(tab, gone, routing, () => undefined)
      routing.dispatch({ type: 'pickButton' })
      await settle()
      contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(openBand).not.toHaveBeenCalled()
      expect(page.cdp.calls('Overlay.highlightQuad')).toHaveLength(1)

      const page2 = samplePage({ crossSite: false })
      const contents2 = new FakePickContents()
      const tab2 = { ...(tab as object), id: 'tab-d', contents: contents2 } as unknown as BrowserTab
      const host = { id: 7, isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) } as unknown as TabHost
      const failing = new BrowserPicks({
        clock: createManualClock(),
        encodePng,
        sessionOf: () => page2.cdp,
        openBand: () => ({ draw: () => { throw new Error('window gone') }, hide: () => undefined, destroy: () => undefined })
      })
      const routing2 = input()
      failing.attach(tab2, host, routing2, () => undefined)
      routing2.dispatch({ type: 'pickButton' })
      await settle()
      contents2.mouse('mouseMove', 35, 30)
      await settle()
      expect(logger.warn).toHaveBeenCalledWith('Browser pick: the live outline could not be drawn; the engine draws it', { error: 'Error: window gone' })
      contents2.mouse('mouseMove', 75, 205)
      await settle()
      expect(page2.cdp.calls('Overlay.highlightQuad')).toHaveLength(1)
    })

    it('forgets a tab whose page is destroyed, and a closed tab; detachTab disposes', () => {
      const s = setup()
      s.contents.emit('destroyed')
      expect(s.picks.forTab(s.tab)).toBeNull()
      s.picks.forgetTab('tab-1')
      const other = setup()
      const dispose = vi.spyOn(other.pick, 'dispose')
      other.picks.detachTab(other.pick as BrowserTabPick)
      expect(dispose).toHaveBeenCalled()
    })
  })

  describe('writeCapture (025-FR-046, 025-FR-061)', () => {
    it('runs the shell guard first: no terminal, another window\'s and a shell refuse before any file is written', async () => {
      const s = setup({ terminals: terminals('shell') })
      const id = await held(s)
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-2' })).toEqual({ guard: { kind: 'noTerminal', process: null } })
      expect(await s.picks.writeCapture(s.tab, s.pick, 7, { captureId: id, terminalId: 'terminal-1' })).toEqual({ guard: { kind: 'noTerminal', process: null } })
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({ guard: { kind: 'shell', process: null } })
      expect(await readdir(root)).toEqual([])
      const none = setup({ terminals: null })
      const noneId = await held(none)
      expect(await none.picks.writeCapture(none.tab, none.pick, OWNER, { captureId: noneId, terminalId: 'terminal-1' })).toEqual({ guard: { kind: 'noTerminal', process: null } })
    })

    it('writes the three files of the capture toward an agent and records them', async () => {
      const s = setup()
      const id = await held(s)
      const answer = await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })
      if (!('paths' in answer)) throw new Error(JSON.stringify(answer))
      expect(answer.paths.context).toMatch(new RegExp(`^${CAPTURES_REL}/20261102-210509Z-[0-9a-f]{8}\\.md$`))
      expect((await readdir(path.join(root, ...CAPTURES_REL.split('/')))).length).toBe(3)
      const text = await readFile(path.join(root, answer.paths.context), 'utf8')
      expect(text).toContain('<span></span>')
      expect(s.pick.capture?.written).toHaveLength(3)
      expect(s.picks.bench.read('send')).toHaveLength(1)
    })

    it('writes the files toward a wrapper and an unknown foreground: no Send anyway any more (#530, SEC-2)', async () => {
      for (const foreground of [{ kind: 'program', name: 'tmux' } as const, { kind: 'unknown', fresh: true } as const]) {
        const s = setup({ terminals: { ...terminals('agent'), getForegroundAtSend: async () => foreground } })
        const id = await held(s)
        expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toHaveProperty('paths')
      }
    })

    it('two tabs writing at the same moment each write their own capture (025-FR-053)', async () => {
      const s = setup()
      // Two tabs of one project on one BrowserPicks; the second's pointer rests on the button, not the label.
      const tabOf = (id: string): { tab: BrowserTab; contents: FakePickContents; cdp: ReturnType<typeof samplePage>['cdp'] } => {
        const contents = new FakePickContents()
        return { tab: { ...s.tab, id, contents } as unknown as BrowserTab, contents, cdp: samplePage({ crossSite: false }).cdp }
      }
      const one = tabOf('tab-a')
      const two = tabOf('tab-b')
      const picks = new BrowserPicks({ clock: s.clock, encodePng, terminals: () => terminals(), sessionOf: (c) => (c === one.contents ? one.cdp : two.cdp) })
      const confirm = async (t: ReturnType<typeof tabOf>, x: number, y: number): Promise<{ pick: BrowserTabPick; id: string }> => {
        const routing = input()
        const pick = picks.attach(t.tab, s.host, routing, () => undefined)!
        routing.dispatch({ type: 'pickButton' })
        await settle()
        t.contents.mouse('mouseMove', x, y)
        await settle()
        routing.dispatch({ type: 'enter', now: s.clock.now() })
        await settle()
        return { pick, id: pick.capture!.id }
      }
      const a = await confirm(one, 35, 30)
      const b = await confirm(two, 100, 45)
      expect(b.id).not.toBe(a.id)
      const [answerA, answerB] = await Promise.all([
        picks.writeCapture(one.tab, a.pick, OWNER, { captureId: a.id, terminalId: 'terminal-1' }),
        picks.writeCapture(two.tab, b.pick, OWNER, { captureId: b.id, terminalId: 'terminal-1' })
      ])
      if (!('paths' in answerA) || !('paths' in answerB)) throw new Error(JSON.stringify([answerA, answerB]))
      expect(answerA.paths.context).not.toBe(answerB.paths.context)
      const textA = await readFile(path.join(root, answerA.paths.context), 'utf8')
      const textB = await readFile(path.join(root, answerB.paths.context), 'utf8')
      // Each file's selector chain and box are its own tab's pick.
      expect(textA).toMatch(/### Selector chain\n\n- span#label\n/)
      expect(textA).toContain('Element box (top-level viewport, CSS px): x 30, y 25, width 40, height 20')
      expect(textB).toMatch(/### Selector chain\n\n- button#save\n/)
      expect(textB).toContain('Element box (top-level viewport, CSS px): x 20, y 20, width 100, height 30')
      expect((await readdir(path.join(root, ...CAPTURES_REL.split('/')))).length).toBe(6)
    })

    it('joins a second submit to the write in flight (each confirmation writes once)', async () => {
      const s = setup()
      const id = await held(s)
      const [a, b] = await Promise.all([
        s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' }),
        s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })
      ])
      expect(a).toEqual(b)
      expect((await readdir(path.join(root, ...CAPTURES_REL.split('/')))).length).toBe(3)
    })

    it('guards with the send-time foreground read, which may wait for a Windows snapshot (design Q8)', async () => {
      const s = setup({
        terminals: { ...terminals('agent'), getForeground: () => ({ kind: 'unknown', fresh: false }), getForegroundAtSend: async () => ({ kind: 'program', name: 'pwsh.exe' }) }
      })
      const id = await held(s)
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({ guard: { kind: 'shell', process: 'pwsh' } })
      expect(await readdir(root)).toEqual([])
    })

    it('writes nothing when the capture went while the send-time read waited', async () => {
      let pick: BrowserTabPick | null = null
      const s = setup({
        terminals: {
          ...terminals('agent'),
          getForegroundAtSend: async () => {
            pick?.dispose() // the tab closed meanwhile
            return { kind: 'program', name: 'claude' }
          }
        }
      })
      pick = s.pick
      const id = await held(s)
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({
        error: 'The capture is no longer held – select the element again'
      })
      expect(await readdir(root)).toEqual([])
    })

    it('an elsewhere capture is refused, nothing written, before the shell guard asks (plan D32)', async () => {
      const s = setup({ terminals: terminals('shell') })
      const id = await held(s)
      s.pick.capture!.afterNavigation = 'elsewhere'
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({
        error: 'The page changed – select the element again'
      })
      expect(await readdir(root)).toEqual([])
      // The capture stays held: the renderer releases it as the dialog closes.
      expect(s.pick.capture?.id).toBe(id)
    })

    it('QG-8 F4: a page that moved elsewhere while the send-time read waited is refused, nothing written', async () => {
      let pick: BrowserTabPick | null = null
      const s = setup({
        terminals: {
          ...terminals('agent'),
          getForegroundAtSend: async () => {
            pick!.capture!.afterNavigation = 'elsewhere' // the page navigated meanwhile
            return { kind: 'program', name: 'claude' }
          }
        }
      })
      pick = s.pick
      const id = await held(s)
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({
        error: 'The page changed – select the element again'
      })
      expect(await readdir(root)).toEqual([])
      expect(s.pick.capture?.id).toBe(id)
    })

    it('a reload capture is still written (plan D32)', async () => {
      const s = setup()
      const id = await held(s)
      s.pick.capture!.afterNavigation = 'reload'
      expect('paths' in (await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' }))).toBe(true)
    })

    it('answers an error for a capture no longer held', async () => {
      const s = setup()
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: 'x'.repeat(32), terminalId: 'terminal-1' })).toEqual({
        error: 'The capture is no longer held – select the element again'
      })
    })

    it('names the reason of a failed write, leaves no file and keeps the capture for a retry (025-AC-060)', async () => {
      const s = setup()
      const id = await held(s)
      s.picks.faults.armWriteFailures(1)
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({
        error: 'The capture could not be saved: forced write failure'
      })
      expect(await readdir(path.join(root, ...CAPTURES_REL.split('/')))).toEqual([])
      expect(s.pick.capture?.id).toBe(id)
      expect('paths' in (await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' }))).toBe(true)
    })

    it('answers a plain error when the capture cannot be rendered, and logs no page text', async () => {
      const s = setup()
      const id = await held(s)
      encodePng.mockImplementation(() => {
        throw new TypeError('encoder')
      })
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({ error: 'The capture could not be saved' })
      expect(logger.warn).toHaveBeenCalledWith('Browser capture could not be rendered', { error: 'TypeError' })
    })

    it('times the facts out after 10 s and still fails cleanly', async () => {
      const s = setup()
      const id = await held(s)
      const capture = s.pick.capture!
      vi.spyOn(capture, 'element').mockReturnValue(new Promise(() => undefined))
      const pending = s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })
      await settle()
      s.clock.advance(SEND_READ_TIMEOUT_MS)
      expect(await pending).toEqual({ error: 'The capture could not be saved' })
    })

    it('deletes the files when the pick ended while they were written', async () => {
      const s = setup()
      const id = await held(s)
      const capture = s.pick.capture!
      const element = capture.element.bind(capture)
      vi.spyOn(capture, 'element').mockImplementation(async () => {
        const el = await element()
        s.pick.release()
        return el
      })
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({ error: 'The pick ended before the capture was saved' })
      expect(await readdir(path.join(root, ...CAPTURES_REL.split('/')))).toEqual([])
    })

    it('answers an error when the capture went before the write began', async () => {
      const s = setup()
      const id = await held(s)
      const write = (s.picks as unknown as { write: (t: BrowserTab, p: BrowserTabPick, id: string) => Promise<unknown> }).write.bind(s.picks)
      s.pick.release()
      expect(await write(s.tab, s.pick, id)).toEqual({ error: 'The capture is no longer held – select the element again' })
    })
  })

  describe('teardown stages (ADR 0009 decision 14)', () => {
    const capturesDir = (): string => path.join(root, ...CAPTURES_REL.split('/'))
    const filesNow = async (): Promise<string[]> => readdir(capturesDir()).catch(() => [])

    /** A held capture whose write waits on `gate` while reading the element. */
    async function writing(s: ReturnType<typeof setup>): Promise<{ answer: Promise<unknown>; open: () => void }> {
      const id = await held(s)
      const capture = s.pick.capture!
      const element = capture.element.bind(capture)
      let open!: () => void
      const gate = new Promise<void>((resolve) => (open = resolve))
      const reading = vi.spyOn(capture, 'element').mockImplementation(async () => {
        await gate
        return element()
      })
      const answer = s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })
      // The write is in flight once it reads the element.
      await vi.waitFor(() => expect(reading).toHaveBeenCalled())
      return { answer, open }
    }

    it('ends pick mode, then lets the write finish and delete its files, then closes the views', async () => {
      const s = setup()
      const { answer, open } = await writing(s)
      expect(s.pick.isActive).toBe(true)
      const teardown = new BrowserProjectTeardown()
      const seen: string[] = []
      teardown.onStage('closeViews', async () => {
        seen.push(`closeViews active=${s.pick.isActive} held=${s.pick.capture !== null} files=${(await filesNow()).length}`)
      })
      s.picks.registerTeardown(teardown)
      // Runs after BrowserPicks' own endPick step: the write resumes only once pick mode has ended.
      teardown.onStage('endPick', () => {
        seen.push(`endPick active=${s.pick.isActive} held=${s.pick.capture !== null}`)
        open()
      })
      await teardown.run(root)
      expect(seen).toEqual(['endPick active=false held=false', 'closeViews active=false held=false files=0'])
      expect(await answer).toEqual({ error: 'The pick ended before the capture was saved' })
      expect(s.events.at(-1)).not.toMatchObject({ kind: 'captured' })
    })

    it('leaves the tabs of another window or project alone', async () => {
      const s = setup()
      const id = await held(s)
      const teardown = new BrowserProjectTeardown()
      s.picks.registerTeardown(teardown)
      await teardown.runForWindow(2)
      await teardown.run(path.join(root, 'elsewhere'))
      expect(s.pick.isActive).toBe(true)
      expect(s.pick.capture?.id).toBe(id)
      await teardown.runForWindow(1)
      expect(s.pick.isActive).toBe(false)
      expect(s.pick.capture).toBeNull()
    })

    it('stops waiting for a stuck write after the bound and closes the views anyway', async () => {
      const s = setup()
      await writing(s)
      const teardown = new BrowserProjectTeardown()
      const closed = vi.fn()
      s.picks.registerTeardown(teardown)
      teardown.onStage('closeViews', closed)
      const run = teardown.run(root)
      await settle()
      expect(closed).not.toHaveBeenCalled()
      // Advanced until the bound's timer, set once the stage starts waiting, has fired.
      await vi.waitFor(() => {
        s.clock.advance(TEARDOWN_WRITE_WAIT_MS)
        expect(closed).toHaveBeenCalledTimes(1)
      })
      await run
      expect(logger.warn).toHaveBeenCalledWith('Browser teardown: a capture write is still running; it deletes its files when it ends')
    })

    it('closes the views when ending pick mode never finishes (a frozen page that never answers)', async () => {
      const s = setup()
      await held(s)
      vi.spyOn(s.pick, 'end').mockReturnValue(new Promise<void>(() => undefined))
      const teardown = new BrowserProjectTeardown({ clock: s.clock })
      const closed = vi.fn()
      s.picks.registerTeardown(teardown)
      teardown.onStage('closeViews', closed)
      const run = teardown.run(root)
      await settle()
      expect(closed).not.toHaveBeenCalled()
      await vi.waitFor(() => {
        s.clock.advance(TEARDOWN_STEP_TIMEOUT_MS)
        expect(closed).toHaveBeenCalledTimes(1)
      })
      await run
      expect(logger.error).toHaveBeenCalledWith('Browser teardown step failed', expect.any(Error), { stage: 'endPick' })
    })

    it('unregisters both stages', async () => {
      const s = setup()
      await held(s)
      const teardown = new BrowserProjectTeardown()
      s.picks.registerTeardown(teardown)()
      await teardown.run(root)
      expect(s.pick.capture).not.toBeNull()
    })
  })

  it('discards the files of the last send and keeps the capture; false for another capture', async () => {
    const s = setup()
    const id = await held(s)
    await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })
    expect(await s.picks.discardCaptureFiles(s.tab, s.pick, 'other')).toBe(false)
    expect(await s.picks.discardCaptureFiles(s.tab, s.pick, id)).toBe(true)
    expect(await readdir(path.join(root, ...CAPTURES_REL.split('/')))).toEqual([])
    expect(s.pick.capture?.written).toEqual([])
  })

  it('#530 QG-7 S4: asks Add comment\'s target with the tab\'s document address, not getURL()', async () => {
    const target = vi.fn(async (_input: unknown) => null)
    const s = setup({ comments: { target } })
    await held(s)
    expect(target).toHaveBeenCalledOnce()
    expect(target.mock.calls[0][0]).toMatchObject({ url: DOCUMENT_URL, shownUrl: s.contents.getURL() })
  })

  it('answers the target status, unknown and not fresh without a terminal service', () => {
    expect(setup().picks.targetStatus(OWNER, 'terminal-1')).toEqual({ kind: 'agent', process: null, fresh: true })
    expect(setup({ terminals: null }).picks.targetStatus(OWNER, 'terminal-1')).toEqual({ kind: 'unknown', process: null, fresh: false })
  })

  it('routes Pick this element to the tab, logging a failure; an unknown tab is ignored', async () => {
    const s = setup()
    const pickAt = vi.spyOn(s.pick, 'pickAt').mockRejectedValueOnce(new Error('boom'))
    s.picks.pickAt('tab-1', { x: 1, y: 2 })
    s.picks.pickAt('nope', { x: 1, y: 2 })
    await settle()
    expect(pickAt).toHaveBeenCalledWith({ x: 1, y: 2 })
    expect(logger.warn).toHaveBeenCalledWith('Browser pick: Pick this element failed', { error: 'Error: boom' })
  })
})
