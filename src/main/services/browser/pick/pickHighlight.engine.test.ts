// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The hover drawn by the engine's persistent outline (engine plan A6), its colours, and its hiding around captures. */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { PickReader } from './pickCdp'
import { PickFrames } from './pickFrames'
import { PickHighlight, type PickHighlightOptions } from './pickHighlight'
import { samplePage } from './__test-helpers__/samplePage'

const top = (id: number) => ({ sessionKey: '', backendNodeId: id, frameId: 'top' })

function setup(options: PickHighlightOptions) {
  let highlight: PickHighlight | undefined
  const page = samplePage({
    beforeFrames: (p) => {
      for (const method of ['Overlay.clearPersistentOutlines', 'Overlay.setPersistentOutline', 'Overlay.setPersistentOutlinesHidden']) p.cdp.handle(method, () => ({}))
      const reader = new PickReader(p.cdp)
      highlight = new PickHighlight(reader, new PickFrames(p.cdp, reader), { engineOutline: true, ...options })
    }
  })
  const colours = () => page.cdp.calls('Overlay.setPersistentOutline').map((c) => (c.params as { style: { color: unknown } }).style.color)
  return { page, highlight: highlight!, colours }
}

describe('PickHighlight with the engine’s outline (engine plan A6)', () => {
  it('T6.3 forced colours: the engine’s line takes the system highlight colour; with them off, the token line', async () => {
    let forced: string | null = '#ff00ffff'
    const { highlight, colours } = setup({ forcedHighlight: () => forced })
    await highlight.show(top(4))
    forced = null
    await highlight.show(top(5))
    expect(colours()).toEqual([
      { r: 255, g: 0, b: 255, a: 1 },
      { r: 0x76, g: 0x80, b: 0xff, a: 1 }
    ])
  })

  it('025-AC-034 a test hook’s line colour reaches the engine’s outline too', async () => {
    const { highlight, colours } = setup({ testColours: () => ({ line: { r: 0, g: 200, b: 100, a: 1 }, fill: { r: 1, g: 2, b: 3, a: 1 } }) })
    await highlight.show(top(4))
    expect(colours()).toEqual([{ r: 0, g: 200, b: 100, a: 1 }])
  })

  it('an element without a box gets no engine outline, and the earlier one goes', async () => {
    const { highlight, page } = setup({})
    await highlight.show(top(4))
    const before = page.cdp.calls('Overlay.clearPersistentOutlines').length
    // The fake page's span#label has a box; a node the page does not know has no label at all: nothing changes.
    expect(await highlight.show(top(999))).toBeNull()
    expect(page.cdp.calls('Overlay.clearPersistentOutlines')).toHaveLength(before)
  })

  it('the held element’s line: hidden outlines are painted again, and a menu closed meanwhile leaves none', async () => {
    const { highlight } = setup({ heldInPage: () => true, revealable: () => false })
    await highlight.hideForCapture()
    await highlight.showHeld(top(4))
    expect(highlight.engine?.state).toMatchObject({ hidden: false, hover: { node: { backendNodeId: 4 } } })

    await highlight.hideForCapture()
    const held = highlight.showHeld(top(4))
    await highlight.hide()
    await held
    expect(highlight.engine?.state.hover).toBeNull()
  })

  it('heldDrawn waits for the page to paint the line: a page paused before that would never show it', async () => {
    let paint = (): void => undefined
    const contents = { executeJavaScriptInIsolatedWorld: () => new Promise<void>((resolve) => (paint = resolve)) }
    const { highlight } = setup({ heldInPage: () => true, paint: { contents, clock: { setTimeout: vi.fn(() => 0 as never), clearTimeout: vi.fn() } } })
    await highlight.hideForCapture()
    void highlight.showHeld(top(4))
    let drawn = false
    const done = highlight.heldDrawn().then(() => (drawn = true))
    await new Promise((resolve) => setImmediate(resolve))
    expect(highlight.engine?.state.hidden).toBe(false)
    expect(drawn).toBe(false)
    paint()
    await done
    expect(drawn).toBe(true)
  })

  it('a capture’s hiding is lifted by the next hover only once no capture is taken or held', async () => {
    let capturing = true
    const { highlight } = setup({ revealable: () => !capturing })
    await highlight.show(top(4))
    await highlight.hideForCapture()
    expect(highlight.engine?.state.hidden).toBe(true)
    await highlight.show(top(5))
    expect(highlight.engine?.state.hidden).toBe(true)
    capturing = false
    await highlight.hide()
    expect(highlight.engine?.state.hidden).toBe(false)
  })
})
