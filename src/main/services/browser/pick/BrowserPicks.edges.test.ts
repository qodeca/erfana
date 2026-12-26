// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * BrowserPicks edges split from `BrowserPicks.test.ts` (500-line policy): a facts read that
 * rejects, a pick that fails to end at teardown, the layer surfaces kept off the live outline,
 * and the view size the pick reads.
 */
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { logger } = vi.hoisted(() => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger }))

import { TabZoomSignal } from '../page/TabZoomSignal'
import { createManualClock } from '../../../../shared/clock'
import { INITIAL_ROUTING_STATE, reduceRouting, type RoutingState } from '../../../../shared/browser/routingState'
import type { BrowserTab, TabHost } from '../BrowserTab'
import type { BrowserSurface } from '../surface/BrowserSurface'
import type { PagePlacement } from '../page/widthPresetLayout'
import type { TargetTerminals } from '../capture/BrowserTargetStatus'
import { CAPTURES_REL } from '../capture/CaptureStore'
import type { TabInputPick } from '../input/BrowserTabInput'
import { BrowserPicks, type TabPickInput } from './BrowserPicks'
import type { Box } from './pickGeometry'
import { FakePickContents, settle } from './__test-helpers__/pickHarness'
import { samplePage } from './__test-helpers__/samplePage'

/** A full-size placement of the page view at `view` (page area = view, no fit). */
const placementAt = (view: { x: number; y: number; width: number; height: number }): PagePlacement => ({
  clip: view,
  view,
  viewInClip: { x: 0, y: 0, width: view.width, height: view.height },
  fit: null
})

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

const agent: TargetTerminals = {
  getOwner: (id) => (id === 'terminal-1' ? OWNER : undefined),
  getActivity: () => ({ busy: true, known: true })
}

const deviceMode = (contents: FakePickContents) => ({
  applied: 'full',
  drawnScale: 1,
  viewPerCssPx: () => contents.getZoomFactor(),
  setFrozen: () => undefined,
  setTouchSuspended: async () => undefined,
  captureDevice: async () => ({ device: { kind: 'desktop' }, pageDevicePixelRatio: null }),
  pickEnded: () => undefined
})

describe('BrowserPicks edges', () => {
  let root: string

  beforeEach(async () => {
    vi.clearAllMocks()
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'erfana-picks-edges-')))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  function setup(placement: () => PagePlacement | null = () => placementAt({ x: 10, y: 20, width: 400, height: 300 })) {
    const page = samplePage({ crossSite: false })
    const contents = new FakePickContents()
    const tab = {
      id: 'tab-1',
      contents,
      projectRoot: root,
      caseSensitive: true,
      windowId: 1,
      documentAddress: { current: () => 'http://127.0.0.1:4100/tok/page.html' },
      deviceMode: deviceMode(contents),
      zoomSignal: new TabZoomSignal(), surface: { placement, placedScale: 1, watchPlacement: () => () => undefined } satisfies Partial<BrowserSurface>
    } as unknown as BrowserTab
    const host = { id: 1, isDestroyed: () => false, getContentBounds: () => ({ x: 100, y: 200, width: 800, height: 600 }) } as unknown as TabHost
    const clock = createManualClock(Date.UTC(2026, 10, 2, 21, 5, 9))
    const picks = new BrowserPicks({
      clock,
      encodePng: () => new Uint8Array([137, 80, 78, 71]),
      terminals: () => agent,
      sessionOf: (c) => (c === contents ? page.cdp : null)
    })
    const routing = input()
    const pick = picks.attach(tab, host, routing, () => undefined)!
    return { page, contents, tab, host, picks, pick, routing, clock }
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

  const capturesNow = (): Promise<string[]> => readdir(path.join(root, ...CAPTURES_REL.split('/'))).catch(() => [])

  describe('a facts read that fails', () => {
    it('answers a plain error, writes no file and keeps the capture held for a retry', async () => {
      const s = setup()
      const id = await held(s)
      vi.spyOn(s.pick.capture!, 'element').mockRejectedValueOnce(new RangeError('page gone'))
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({ error: 'The capture could not be saved' })
      expect(logger.warn).toHaveBeenCalledWith('Browser capture could not be rendered', { error: 'RangeError' })
      expect(await capturesNow()).toEqual([])
      expect(s.pick.capture?.id).toBe(id)
      // The retry reads the facts again and writes the three files.
      const retry = await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })
      expect(retry).toMatchObject({ paths: expect.any(Object) })
      expect(await capturesNow()).toHaveLength(3)
    })

    it('treats a rejection that is not an Error the same way, logging only a generic name', async () => {
      const s = setup()
      const id = await held(s)
      vi.spyOn(s.pick.capture!, 'renderMoment').mockReturnValueOnce(Promise.reject('secret page text') as never)
      expect(await s.picks.writeCapture(s.tab, s.pick, OWNER, { captureId: id, terminalId: 'terminal-1' })).toEqual({ error: 'The capture could not be saved' })
      expect(logger.warn).toHaveBeenCalledWith('Browser capture could not be rendered', { error: 'Error' })
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('secret page text')
      expect(await capturesNow()).toEqual([])
    })
  })

  it('ends pick mode on every tab in scope even when one fails to end, logging it and never rejecting', async () => {
    const s = setup()
    await held(s)
    const end = vi.spyOn(s.pick, 'end').mockRejectedValueOnce(new Error('frame detached'))
    await expect(s.picks.endPicks(() => true)).resolves.toBeUndefined()
    expect(end).toHaveBeenCalledOnce()
    expect(logger.warn).toHaveBeenCalledWith('Browser teardown: pick mode did not end cleanly', { error: 'Error: frame detached' })
    // Out of scope: not asked to end.
    end.mockClear()
    await s.picks.endPicks(() => false)
    expect(end).not.toHaveBeenCalled()
  })

  it('reads the view size from the tab’s placement, none while the page is out of the window', () => {
    let placed: PagePlacement | null = placementAt({ x: 10, y: 20, width: 400, height: 300 })
    const s = setup(() => placed)
    const deps = (s.pick as unknown as { deps: { viewSize: () => unknown } }).deps
    expect(deps.viewSize()).toEqual({ x: 10, y: 20, width: 400, height: 300 })
    placed = null
    expect(deps.viewSize()).toBeNull()
  })

  it.each([
    ['a <webview>', 'webview', false, false, true],
    ['a native view – a tab a page opened – under the window\'s menu layer', 'view', true, false, true],
    ['a native view without the layer: its still picture covers it', 'view', false, false, false],
    ['a native view of a window that is gone', 'view', true, true, false]
  ])('whether the page stays live under the Select menu, so it holds the outline and the bubble itself: %s', (_name, engine, layer, gone, held) => {
    const contents = new FakePickContents()
    const asked = vi.fn((_hostId: number) => layer)
    const picks = new BrowserPicks({ clock: createManualClock(), encodePng: () => new Uint8Array(), sessionOf: () => samplePage({ crossSite: false }).cdp, menuInLayer: asked })
    const tab = {
      id: 'tab-1', contents, projectRoot: root, windowId: 7, deviceMode: deviceMode(contents), zoomSignal: new TabZoomSignal(),
      surface: { engine, placement: () => null, watchPlacement: () => () => undefined }
    } as unknown as BrowserTab
    const pick = picks.attach(tab, { id: 7, isDestroyed: () => gone } as unknown as TabHost, input(), () => undefined)
    // Asked at each menu, not once: the layer may come up after the tab.
    expect(asked).not.toHaveBeenCalled()
    expect((pick as unknown as { deps: { heldInPage: () => boolean } }).deps.heldInPage()).toBe(held)
    if (engine === 'view' && !gone) expect(asked).toHaveBeenCalledWith(7)
  })

  describe('layer surfaces over the window (UAT U12, U15)', () => {
    function bandRig(covers: () => readonly Box[]) {
      const page = samplePage({ crossSite: false })
      const contents = new FakePickContents()
      const placed = placementAt({ x: 0, y: 0, width: 400, height: 300 })
      const tab = {
        id: 'tab-band',
        contents,
        projectRoot: root,
        windowId: 7,
        deviceMode: deviceMode(contents),
        zoomSignal: new TabZoomSignal(), surface: { placement: () => placed, placedScale: 1, watchPlacement: () => () => undefined } satisfies Partial<BrowserSurface>
      } as unknown as BrowserTab
      let destroyed = false
      const host = { id: 7, isDestroyed: () => destroyed, getContentBounds: () => ({ x: 100, y: 200, width: 800, height: 600 }) } as unknown as TabHost
      const surface = { draw: vi.fn(), hide: vi.fn(), destroy: vi.fn() }
      const listeners = new Set<() => void>()
      const bounds = vi.fn((_hostId: number) => covers())
      const picks = new BrowserPicks({
        clock: createManualClock(),
        encodePng: () => new Uint8Array(),
        sessionOf: () => page.cdp,
        openBand: () => surface,
        covers: { bounds, watch: (_hostId, l) => (listeners.add(l), () => listeners.delete(l)) }
      })
      const routing = input()
      picks.attach(tab, host, routing, () => undefined)
      const changed = (): void => listeners.forEach((l) => l())
      return { contents, routing, surface, bounds, changed, picks, closeHost: () => (destroyed = true), listeners }
    }

    it('keeps the outline off a layer surface, placed on the screen from the window’s content origin', async () => {
      // The menu covers the whole page area: window content (100, 200) + the cover's (0, 0, 400, 300).
      let covers: readonly Box[] = [{ x: 0, y: 0, width: 400, height: 300 }]
      const rig = bandRig(() => covers)
      rig.routing.dispatch({ type: 'pickButton' })
      await settle()
      rig.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(rig.bounds).toHaveBeenCalledWith(7)
      expect(rig.surface.draw).not.toHaveBeenCalled()
      // The same cover in the window's content coordinates but shifted right of the page: the outline shows again.
      covers = [{ x: 600, y: 0, width: 100, height: 100 }]
      rig.changed()
      expect(rig.surface.draw).toHaveBeenCalledTimes(1)
      rig.picks.forgetTab('tab-band')
      expect(rig.listeners.size).toBe(0)
    })

    it('reads no covers once the window is closed', async () => {
      const rig = bandRig(() => [{ x: 0, y: 0, width: 400, height: 300 }])
      rig.routing.dispatch({ type: 'pickButton' })
      await settle()
      rig.contents.mouse('mouseMove', 35, 30)
      await settle()
      expect(rig.surface.draw).not.toHaveBeenCalled()
      rig.closeHost()
      rig.changed()
      // A closed window opens no band at all, so nothing is drawn, and nothing throws.
      expect(rig.surface.draw).not.toHaveBeenCalled()
      rig.picks.forgetTab('tab-band')
    })
  })
})
