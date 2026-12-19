// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { realClock } from '../../../../shared/clock'
import type { PageFetch } from '../capture/pageResourceFetch'
import { REACT_DEBUG_STACK, REACT_LOOKUP } from '../cdp/cdpPickFunctions'
import { PickReader } from './pickCdp'
import { bitmapWidth, CaptureFailure, fallbackFacts, PickCaptureReads, toBitmap, type CapturedImage } from './pickCaptureReads'
import { readChain } from './pickElement'
import { PickFrames } from './pickFrames'
import { PickFaults } from './pickSupport'
import { samplePage } from './__test-helpers__/samplePage'

function image(width: number, height: number, scale = 1, alpha = 255): CapturedImage {
  const data = Buffer.alloc(width * scale * height * scale * 4, 0)
  for (let i = 3; i < data.length; i += 4) data[i] = alpha
  return { toBitmap: () => data, getSize: () => ({ width, height }) }
}

function setup(over: { capture?: () => Promise<CapturedImage>; frozen?: boolean; faults?: PickFaults; fetchFromPage?: PageFetch; projectRoot?: string } = {}) {
  const page = samplePage({ crossSite: false })
  const reader = new PickReader(page.cdp)
  const frames = new PickFrames(page.cdp, reader)
  const reads = new PickCaptureReads({
    reader,
    frames,
    capturePage: over.capture ?? (async () => image(800, 600, 2)),
    isFrozen: () => over.frozen ?? false,
    projectRoot: () => over.projectRoot ?? null,
    clock: realClock,
    faults: over.faults,
    fetchFromPage: over.fetchFromPage
  })
  return { page, reader, frames, reads }
}

const top = (id: number) => ({ sessionKey: '', backendNodeId: id, frameId: 'top' })

describe('toBitmap', () => {
  it('reads the bitmap at its largest scale factor', () => {
    expect(toBitmap(image(10, 5, 2))).toMatchObject({ width: 20, height: 10 })
    expect(toBitmap(image(10, 5, 1)).data.length).toBe(200)
    expect(toBitmap({ toBitmap: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }) })).toMatchObject({ width: 0, height: 0 })
  })

  /** An image whose DIP size is `width` × `height` and whose bitmap is `pixelWidth` × `pixelHeight`, as at a fractional scale. */
  function scaled(width: number, height: number, pixelWidth: number, pixelHeight: number, factors?: number[]): CapturedImage {
    const data = Buffer.alloc(pixelWidth * pixelHeight * 4, 255)
    return { toBitmap: () => data, getSize: () => ({ width, height }), ...(factors === undefined ? {} : { getScaleFactors: () => factors }) }
  }

  it('025-AC-034 reads a 125 % and a 150 % Windows capture at its exact pixel size, within 1 px of the viewport × the scale', () => {
    // Sizes where a width taken from the mean scale alone is one pixel off, which shears every row.
    for (const [scale, width, height] of [
      [1.25, 249, 150],
      [1.25, 1001, 601],
      [1.25, 1280, 720],
      [1.5, 1001, 601],
      [1.5, 385, 50],
      [1.5, 1366, 705]
    ]) {
      for (const round of [Math.round, Math.ceil, Math.floor]) {
        const [pw, ph] = [round(width * scale), round(height * scale)]
        for (const factors of [[scale], undefined]) {
          const bitmap = toBitmap(scaled(width, height, pw, ph, factors))
          if (factors !== undefined) expect([bitmap.width, bitmap.height], `${scale} ${width}×${height}`).toEqual([pw, ph])
          expect(Math.abs(bitmap.width - width * scale)).toBeLessThanOrEqual(1)
          expect(Math.abs(bitmap.height - height * scale)).toBeLessThanOrEqual(1)
          expect(bitmap.data.length).toBe(bitmap.width * bitmap.height * 4)
        }
      }
    }
  })

  it('takes the pixel size as given when the image reports it at scale 1, and a stray scale factor does not override the bitmap', () => {
    expect(toBitmap(scaled(1252, 752, 1252, 752, [1]))).toMatchObject({ width: 1252, height: 752 })
    expect(toBitmap(scaled(100, 50, 200, 100, [1]))).toMatchObject({ width: 200, height: 100 })
  })

  it('picks the width that divides the pixel count, nearest the scaled size', () => {
    expect(bitmapWidth(311 * 188, 249, 150, 1.25)).toBe(311)
    expect(bitmapWidth(312 * 188, 249, 150, 1.25)).toBe(312)
    // No width near the scaled size divides the count (a short buffer): the scaled width stands.
    expect(bitmapWidth(7919, 100, 50, 1.5)).toBe(150)
  })
})

describe('PickCaptureReads', () => {
  it('takes the screenshot', async () => {
    const { reads } = setup()
    expect(await reads.screenshot()).toMatchObject({ width: 1600, height: 1200 })
  })

  it('retries an empty first screenshot once, and fails on a second (the first macOS capture)', async () => {
    const capture = vi.fn().mockResolvedValueOnce(image(10, 10, 1, 0)).mockResolvedValueOnce(image(10, 10))
    expect((await setup({ capture }).reads.screenshot()).width).toBe(10)
    const empty = vi.fn(async () => image(10, 10, 1, 0))
    await expect(setup({ capture: empty }).reads.screenshot()).rejects.toEqual(new CaptureFailure('The screenshot came back empty'))
    expect(empty).toHaveBeenCalledTimes(2)
  })

  it('retries a refused first screenshot once, and fails on a second (UnknownVizError on Linux)', async () => {
    const capture = vi.fn().mockRejectedValueOnce(new Error('UnknownVizError')).mockResolvedValueOnce(image(10, 10))
    expect((await setup({ capture }).reads.screenshot()).width).toBe(10)
    expect(capture).toHaveBeenCalledTimes(2)
    const refused = vi.fn(async (): Promise<CapturedImage> => {
      throw new Error('UnknownVizError')
    })
    await expect(setup({ capture: refused }).reads.screenshot()).rejects.toEqual(new CaptureFailure('The screenshot could not be taken'))
    expect(refused).toHaveBeenCalledTimes(2)
  })

  it('honours the forced faults: an empty image and a refusal', async () => {
    const faults = new PickFaults()
    faults.armEmptyCaptures(2)
    await expect(setup({ faults }).reads.screenshot()).rejects.toThrow('The screenshot came back empty')
    faults.armCaptureFailures(1)
    await expect(setup({ faults }).reads.screenshot()).rejects.toThrow('The screenshot could not be taken')
  })

  it('reads the top viewport as the whole page view, a classic scrollbar included, at the page zoom (025-FR-034)', async () => {
    const { page, reads } = setup()
    // The layout viewport is 15 px narrower than the view: a classic vertical scrollbar (Linux, Windows).
    page.viewports.set('', { width: 377, height: 540 })
    expect(await reads.viewport({ width: 392, height: 540 }, 1)).toEqual({ x: 0, y: 0, width: 392, height: 540 })
    // Page zoom: a CSS px is zoom DIP.
    expect(await reads.viewport({ width: 500, height: 400 }, 1.25)).toEqual({ x: 0, y: 0, width: 400, height: 320 })
    // A zoom the page does not report counts as 1.
    expect(await reads.viewport({ width: 392, height: 540 }, 0)).toEqual({ x: 0, y: 0, width: 392, height: 540 })
  })

  it('reads what the view shows under a pinch: the pan, and the view over the fit, zoom and pinch scale (#499)', async () => {
    const { reads } = setup()
    // A page without a viewport tag at Phone, fit 0.5: 195 DIP show 980 layout px.
    const zoomedOut = { scrollX: 0, scrollY: 0, offsetX: 0, offsetY: 0, scale: 390 / 980 }
    const out = await reads.viewport({ width: 195, height: 422 }, 0.5, zoomedOut)
    expect(out.width).toBeCloseTo(980, 6)
    expect(out.height).toBeCloseTo(422 / 0.5 / (390 / 980), 6)
    // After a double-tap zoom: scale 1, panned by (515, 456).
    expect(await reads.viewport({ width: 195, height: 422 }, 0.5, { scrollX: 0, scrollY: 0, offsetX: 515, offsetY: 456, scale: 1 })).toEqual({ x: 515, y: 456, width: 390, height: 844 })
  })

  it('falls back to the layout viewport without a placed view, and fails when the page has no size', async () => {
    const { page, reads } = setup()
    expect(await reads.viewport(null, 1)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    expect(await reads.viewport({ width: 0, height: 0 }, 1)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    expect(await reads.viewport(null, 1, { scrollX: 0, scrollY: 0, offsetX: 10, offsetY: 20, scale: 2 })).toEqual({ x: 10, y: 20, width: 400, height: 300 })
    page.viewports.delete('')
    await expect(reads.viewport({ width: 10, height: 10 }, 1)).rejects.toThrow('The page size could not be read')
  })

  it('reads the facts of an entry from the page', async () => {
    const { reader, frames, reads } = setup()
    const chain = await readChain(reader, frames, top(5))
    const got = await reads.facts(chain, chain.entries[3], 3)
    expect(got.outerHtml).toBe('<button></button>')
    expect(got.boxInView).toEqual({ x: 20, y: 20, width: 100, height: 30 })
  })

  it('gives the snapshot-only facts while frozen, for an entry with no node, and when the read fails', async () => {
    const live = setup()
    const chain = await readChain(live.reader, live.frames, top(5))
    const frozen = setup({ frozen: true })
    expect(await frozen.reads.facts(chain, chain.entries[4], 4)).toEqual(fallbackFacts(chain, chain.entries[4]))
    expect(frozen.page.cdp.calls('Runtime.callFunctionOn')).toEqual([])
    expect(await live.reads.facts(chain, { ...chain.entries[2], node: null }, 2)).toEqual(fallbackFacts(chain, { ...chain.entries[2], node: null }))
    live.page.cdp.handle('DOM.getBoxModel', () => {
      throw new Error('gone')
    })
    live.page.broken.add(5)
    const failed = await live.reads.facts(chain, chain.entries[4], 4)
    expect(failed.boxInView).toBeNull()
  })

  it('takes hints from source attributes first, nearest element first', async () => {
    const { reader, frames, reads } = setup()
    const chain = await readChain(reader, frames, top(5))
    const got = await reads.hints(chain, 4)
    expect(got.sourceAttributes).toEqual([['data-source', 'src/Save.tsx:4']])
  })

  it("runs the React lookup in the page's main world when no attribute answers, but never while frozen", async () => {
    const { page, reader, frames, reads } = setup()
    page.react.set(3, { component: 'Outer', owners: ['App'], source: null })
    const chain = await readChain(reader, frames, top(3))
    expect((await reads.hints(chain, 2)).react).toEqual({ component: 'Outer', ownerChain: ['App'], source: null })
    const lookup = page.cdp.calls('Runtime.callFunctionOn').find((c) => (c.params as { functionDeclaration: string }).functionDeclaration === REACT_LOOKUP.source)
    expect(lookup).toBeDefined()
    expect(page.cdp.calls('DOM.resolveNode').some((c) => (c.params as Record<string, unknown>).executionContextId === undefined)).toBe(true)
    const frozen = setup({ frozen: true })
    frozen.page.react.set(3, { component: 'Outer' })
    expect(await frozen.reads.hints(chain, 2)).toEqual({ sourceAttributes: [], react: null, sourceNotFound: true })
  })

  describe('React 19 source through the source map (owner decision 2026-11-05)', () => {
    const SCRIPT = 'https://app.test/bundle/app.js'
    const MAP = JSON.stringify({ version: 3, sources: ['../src/Row.tsx'], names: [], mappings: ';AAeA' })
    const files: Record<string, string> = { [SCRIPT]: 'x()\nRow()\n//# sourceMappingURL=app.js.map\n', [`${SCRIPT}.map`]: MAP }
    const fetchFromPage: PageFetch = async (url) => new Response(files[url] ?? 'missing', { status: files[url] === undefined ? 404 : 200 })
    const stack = `Error: react-stack-top-frame\n    at jsxDEV (https://app.test/bundle/react.js:1:1)\n    at Row (${SCRIPT}:2:5)`

    /** Answer the React reads: no React 18 source, and `debugStack` for the React 19 stack read. */
    function react19(page: ReturnType<typeof setup>['page'], debugStack: unknown): void {
      page.cdp.handle('Runtime.callFunctionOn', (p) => {
        if (p.functionDeclaration === REACT_LOOKUP.source) return { result: { value: { component: 'Row', owners: ['App'], source: null } } }
        if (p.functionDeclaration === REACT_DEBUG_STACK.source) return { result: debugStack }
        throw new Error('function not pinned')
      })
    }

    it('reads the stack by handle in the main world and maps it to a project file', async () => {
      const root = await realpath(await mkdtemp(path.join(tmpdir(), 'erfana-reads-')))
      try {
        await mkdir(path.join(root, 'src'))
        await writeFile(path.join(root, 'src', 'Row.tsx'), 'export {}')
        const { page, reader, frames, reads } = setup({ fetchFromPage, projectRoot: root })
        const chain = await readChain(reader, frames, top(3))
        react19(page, { type: 'object', subtype: 'error', objectId: 'e1', description: stack })
        const hints = await reads.hints(chain, 2)
        expect(hints.react).toEqual({ component: 'Row', ownerChain: ['App'], source: 'src/Row.tsx:16' })
        expect(hints.resolvedSource).toEqual({ path: 'src/Row.tsx', line: 16 })
        const read = page.cdp.calls('Runtime.callFunctionOn').find((c) => (c.params as { functionDeclaration: string }).functionDeclaration === REACT_DEBUG_STACK.source)
        expect(read?.params).toMatchObject({ returnByValue: false, throwOnSideEffect: true })
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    })

    it('says source not found for a non-error answer, a map miss, or no page fetch', async () => {
      for (const [debugStack, fetch] of [
        [{ type: 'object', subtype: 'null', value: null }, fetchFromPage],
        [{ type: 'object', subtype: 'error', description: stack.replace(SCRIPT, 'https://cdn.test/app.js') }, fetchFromPage],
        [{ type: 'object', subtype: 'error', description: stack }, undefined]
      ] as const) {
        const { page, reader, frames, reads } = setup({ fetchFromPage: fetch })
        const chain = await readChain(reader, frames, top(3))
        react19(page, debugStack)
        const hints = await reads.hints(chain, 2)
        expect(hints.sourceNotFound).toBe(true)
        expect(hints.react?.component).toBe('Row')
      }
    })
  })

  it('runs the hint fault before the lookup', async () => {
    const faults = new PickFaults()
    faults.armHints({ throws: true })
    const { page, reader, frames, reads } = setup({ faults })
    page.react.set(3, { component: 'Outer' })
    const chain = await readChain(reader, frames, top(3))
    expect((await reads.hints(chain, 2)).sourceNotFound).toBe(true)
  })

  it('records style sheet headers for matched-rule lines, ignoring junk, and clears them', async () => {
    const { page, reader, frames, reads } = setup()
    reads.recordStyleSheet({ header: { styleSheetId: 's1', sourceURL: 'https://app.test/a.css', startLine: 10 } })
    reads.recordStyleSheet({ header: { styleSheetId: 's2' } })
    reads.recordStyleSheet('junk')
    page.matchedStyles = {
      matchedCSSRules: [{ rule: { origin: 'regular', styleSheetId: 's1', selectorList: { text: '.a' }, style: { cssText: 'color: red;', range: { startLine: 2 } } } }]
    }
    const chain = await readChain(reader, frames, top(5))
    expect((await reads.facts(chain, chain.entries[4], 4)).matchedRules).toEqual([{ stylesheetUrl: 'https://app.test/a.css', line: 13, text: '.a { color: red; }' }])
    reads.clearStyleSheets()
    expect((await reads.facts(chain, chain.entries[4], 4)).matchedRules).toEqual([{ stylesheetUrl: '', line: 3, text: '.a { color: red; }' }])
  })

  it('serialises node-id reads per session, even after a failure', async () => {
    const { reads } = setup()
    const order: string[] = []
    let release: () => void = () => undefined
    const first = reads.serialise('', () => new Promise<void>((r) => (release = () => (order.push('first'), r()))))
    const failing = reads.serialise('', async () => {
      order.push('second')
      throw new Error('x')
    })
    const third = reads.serialise('', async () => void order.push('third'))
    const other = reads.serialise('S1', async () => void order.push('other session'))
    await other
    release()
    await first
    await expect(failing).rejects.toThrow('x')
    await third
    expect(order).toEqual(['other session', 'first', 'second', 'third'])
  })
})
