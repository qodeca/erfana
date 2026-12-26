// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The layer surfaces the Select label keeps off (UAT U12 the open menu, U15 the find bar), split
 * from `pickAppSetup.test.ts` because the menu-layer mock hoists to module scope with live layers
 * here and none there (docs/windows/contributing.md § Test-file split policy).
 */
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fromId, layers, openLabelWindow } = vi.hoisted(() => ({
  fromId: vi.fn(),
  layers: {
    menu: null as null | { menuBounds: () => unknown; watchMenuBounds: (l: () => void) => () => void; status?: () => { menu: boolean } },
    find: null as null | { findBounds: () => unknown; watchFindBounds: (l: () => void) => () => void },
    asked: [] as unknown[]
  },
  openLabelWindow: vi.fn(() => ({ show: vi.fn(), move: vi.fn(), hide: vi.fn(), destroy: vi.fn(), state: vi.fn() }))
}))
vi.mock('electron', () => ({
  app: { commandLine: { getSwitchValue: () => '' } },
  BrowserWindow: { fromId },
  nativeImage: {},
  nativeTheme: { inForcedColorsMode: false },
  systemPreferences: { getColor: () => '' }
}))
vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))
vi.mock('../../../ipc/browserTab/pick-handlers', () => ({ registerBrowserTabPickHandlers: vi.fn() }))
vi.mock('../../../ipc/browserTab/label-handlers', () => ({ registerSelectLabelHandler: vi.fn() }))
vi.mock('../../../ipc/browserTab/comment-handlers', () => ({ registerBrowserTabCommentHandler: vi.fn() }))
vi.mock('../../menuLayer/menuLayerWindows', () => ({
  labelOverPageSupported: () => true,
  menuLayerOfWindow: (window: unknown) => (layers.asked.push(window), layers.menu),
  findLayerOfWindow: () => layers.find
}))
vi.mock('./pickLabelWindow', () => ({ openLabelWindow }))
vi.mock('../../preview/comments/htmlCommentParseClient', () => ({ sharedHtmlCommentParseClient: () => ({ runJob: vi.fn() }) }))

import { createManualClock } from '../../../../shared/clock'
import type { BrowserTab } from '../BrowserTab'
import type { BrowserSurface } from '../surface/BrowserSurface'
import { BrowserProjectTeardown } from '../browserProjectTeardown'
import { installBrowserPicks, selectLabelsForTests } from './pickAppSetup'

const AREA = { x: 0, y: 0, width: 600, height: 400 }

type Box = { x: number; y: number; width: number; height: number }

function install(): ReturnType<typeof installBrowserPicks> {
  return installBrowserPicks({
    clock: createManualClock(),
    tabs: () => ({ tabOf: () => null, inputFor: () => ({ state: vi.fn(), dispatch: vi.fn(), attachPick: vi.fn() }) }) as never,
    projectSession: { onChange: vi.fn(() => () => undefined), current: () => null } as never,
    terminals: () => null,
    teardown: new BrowserProjectTeardown()
  })
}

/** A menu layer and a find layer whose bounds and listeners the test drives. */
function liveLayers(menu: Box | null, find: Box | null) {
  const menuListeners = new Set<() => void>()
  const findListeners = new Set<() => void>()
  layers.menu = { menuBounds: () => menu, watchMenuBounds: (l) => (menuListeners.add(l), () => menuListeners.delete(l)) }
  layers.find = { findBounds: () => find, watchFindBounds: (l) => (findListeners.add(l), () => findListeners.delete(l)) }
  return { menuListeners, findListeners }
}

function labelTab(id = 'browser-tab-1') {
  return { id, windowId: 5, contents: { once: vi.fn() }, surface: { placement: () => ({ clip: AREA, view: AREA, viewInClip: AREA, fit: null }), watchPlacement: () => () => undefined } satisfies Partial<BrowserSurface> } as unknown as BrowserTab
}

/** The `covered` read the label surface was shown with. */
function coveredOfLastLabel(): () => unknown {
  const surface = openLabelWindow.mock.results.at(-1)?.value as { show: ReturnType<typeof vi.fn> }
  return surface.show.mock.calls.at(-1)?.[2] as () => unknown
}

describe('pickAppSetup – layer covers over the window', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    layers.menu = null
    layers.find = null
    layers.asked = []
  })

  it('gives the Select label the open menu and the find bar in screen DIP, from the window’s content origin', () => {
    install()
    const host = { isDestroyed: () => false, getContentBounds: () => ({ x: 100, y: 50, width: 900, height: 700 }) }
    fromId.mockReturnValue(host)
    liveLayers({ x: 10, y: 20, width: 200, height: 300 }, { x: 600, y: 0, width: 280, height: 40 })
    selectLabelsForTests()!.set(labelTab(), 'Select mode')
    expect(coveredOfLastLabel()()).toEqual([
      { x: 110, y: 70, width: 200, height: 300 },
      { x: 700, y: 50, width: 280, height: 40 }
    ])
    expect(fromId).toHaveBeenCalledWith(5)
    expect(layers.asked).toContain(host)
  })

  it('leaves out a layer showing nothing, and a window with no layers at all', () => {
    install()
    fromId.mockReturnValue({ isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 900, height: 700 }) })
    liveLayers(null, { x: 1, y: 2, width: 3, height: 4 })
    selectLabelsForTests()!.set(labelTab(), 'Select mode')
    expect(coveredOfLastLabel()()).toEqual([{ x: 1, y: 2, width: 3, height: 4 }])
    layers.menu = null
    layers.find = null
    expect(coveredOfLastLabel()()).toEqual([])
  })

  it('has no covers once the window is closed or destroyed', () => {
    install()
    fromId.mockReturnValue({ isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 900, height: 700 }) })
    liveLayers({ x: 0, y: 0, width: 10, height: 10 }, null)
    selectLabelsForTests()!.set(labelTab(), 'Select mode')
    const covered = coveredOfLastLabel()
    fromId.mockReturnValue(null)
    expect(covered()).toEqual([])
    fromId.mockReturnValue({ isDestroyed: () => true })
    expect(covered()).toEqual([])
  })

  it('follows both layers while the label window is open, and stops when it is forgotten', () => {
    install()
    fromId.mockReturnValue({ isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 900, height: 700 }) })
    const { menuListeners, findListeners } = liveLayers(null, null)
    const labels = selectLabelsForTests()!
    const tab = labelTab()
    labels.set(tab, 'Select mode')
    expect(menuListeners.size).toBe(1)
    expect(findListeners.size).toBe(1)
    const surface = openLabelWindow.mock.results.at(-1)?.value as { move: ReturnType<typeof vi.fn> }
    for (const l of menuListeners) l()
    expect(surface.move).toHaveBeenCalled()
    labels.forget(tab.id)
    expect(menuListeners.size).toBe(0)
    expect(findListeners.size).toBe(0)
  })

  it('watches nothing on a window with no layers, and unwatching then does not throw', () => {
    install()
    fromId.mockReturnValue({ isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 900, height: 700 }) })
    const labels = selectLabelsForTests()!
    const tab = labelTab()
    labels.set(tab, 'Select mode')
    expect(() => labels.forget(tab.id)).not.toThrow()
    expect(labels.has(tab.id)).toBe(false)
  })

  it('a menu opened now is drawn in the window\'s layer once that layer can draw, and never without one', () => {
    const { menuInLayer } = (install().picks as unknown as { deps: { menuInLayer: (hostId: number) => boolean } }).deps
    fromId.mockReturnValue({ isDestroyed: () => false })
    expect(menuInLayer(5)).toBe(false)
    let ready = false
    liveLayers(null, null)
    layers.menu = { ...layers.menu!, status: () => ({ menu: ready }) }
    expect(menuInLayer(5)).toBe(false)
    ready = true
    expect(menuInLayer(5)).toBe(true)
    expect(fromId).toHaveBeenLastCalledWith(5)
  })

  it('attaches no pick pipeline for a page with no recorded CDP session', () => {
    const setup = install()
    fromId.mockReturnValue({ isDestroyed: () => false, getContentBounds: () => ({ x: 0, y: 0, width: 900, height: 700 }) })
    const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false })
    const tab = { id: 'browser-tab-2', windowId: 3, contents, projectRoot: '/p', surface: { placement: () => null, watchPlacement: () => () => undefined } satisfies Partial<BrowserSurface> } as unknown as BrowserTab
    expect(setup.withPicks({ attachTab: () => 'page', detachTab: () => undefined }).attachTab(tab, null, null)).toBe('page')
    expect(setup.picks.forTab(tab)).toBeNull()
  })
})
