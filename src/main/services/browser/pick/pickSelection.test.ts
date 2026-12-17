// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The selection read: page-written, so only the expected, bounded shape is kept; run in the isolated world (#530, plan T23). */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { PICK_SELECTION_RECTS_MAX, PICK_SELECTION_TEXT_MAX } from '../cdp/cdpPickFunctions'
import {
  CLICK_GUARD_SCRIPT,
  CLICK_UNGUARD_SCRIPT,
  parseSelection,
  PickSelection,
  SELECTION_CLEAR_WORLD_ID,
  SELECTION_READ_SCRIPT,
  SELECTION_READ_TIMEOUT_MS
} from './pickSelection'

describe('parseSelection', () => {
  it('keeps the text and the drawn line boxes', () => {
    expect(parseSelection({ text: 'Dark', rects: [{ x: 1, y: 2, w: 3, h: 4 }, { x: 0, y: 0, w: 0, h: 4 }] })).toEqual({
      text: 'Dark',
      lines: [{ x: 1, y: 2, width: 3, height: 4 }]
    })
  })

  it('answers null for nothing selected, blank text, no drawn line, or another shape', () => {
    expect(parseSelection(null)).toBeNull()
    expect(parseSelection({ text: '  ', rects: [{ x: 1, y: 2, w: 3, h: 4 }] })).toBeNull()
    expect(parseSelection({ text: 'x', rects: [] })).toBeNull()
    expect(parseSelection({ text: 7, rects: [] })).toBeNull()
    expect(parseSelection({ text: 'x', rects: 'no' })).toBeNull()
    expect(parseSelection({ text: 'x', rects: [{ x: Number.NaN, y: 0, w: 1, h: 1 }, 'bad'] })).toBeNull()
  })

  it('cuts what a hostile page sends past the read bounds', () => {
    const rects = Array.from({ length: PICK_SELECTION_RECTS_MAX * 3 }, (_, i) => ({ x: i, y: 0, w: 1, h: 1 }))
    const read = parseSelection({ text: 'y'.repeat(PICK_SELECTION_TEXT_MAX * 2), rects })
    expect(read?.text).toHaveLength(PICK_SELECTION_TEXT_MAX)
    expect(read?.lines).toHaveLength(PICK_SELECTION_RECTS_MAX)
  })
})

describe('PickSelection.read (#530: in the isolated world, not a pinned CDP read)', () => {
  const toView = (box: { x: number; y: number; width: number; height: number }) => box
  const contentsAnswering = (answer: () => Promise<unknown>) => ({ executeJavaScriptInIsolatedWorld: vi.fn(answer) })

  it('runs the fixed read script in the selection world and keeps what it answers', async () => {
    const contents = contentsAnswering(async () => ({ text: 'Dark mode', rects: [{ x: 10, y: 20, w: 50, h: 10 }] }))
    const selection = new PickSelection({ contents, toView })
    await selection.read()
    expect(contents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledWith(SELECTION_CLEAR_WORLD_ID, [{ code: SELECTION_READ_SCRIPT }])
    expect(selection.text).toBe('Dark mode')
    expect(selection.at({ x: 30, y: 25 })).toBe('on')
    expect(selection.at({ x: 5, y: 60 })).toBe('off')
  })

  it('#530 the bubble\'s line is the last one that shows in the page view: words that end below it keep a bubble in view', async () => {
    const rects = [{ x: 10, y: 500, w: 300, h: 20 }, { x: 10, y: 560, w: 300, h: 20 }, { x: 10, y: 900, w: 80, h: 20 }]
    // The view draws the page at half size.
    const half = (box: { x: number; y: number; width: number; height: number }) => ({ x: box.x / 2, y: box.y / 2, width: box.width / 2, height: box.height / 2 })
    const selection = new PickSelection({ contents: contentsAnswering(async () => ({ text: 'Dark mode', rects })), toView: half })
    expect(selection.lastLine({ width: 800, height: 300 })).toBeNull()
    await selection.read()
    // 900 / 2 is past the 300 DIP view; 560 / 2 shows.
    expect(selection.lastLine({ width: 800, height: 300 })).toEqual({ x: 10, y: 560, width: 300, height: 20 })
    // The whole selection in view, or a view of unknown size: the very last line.
    expect(selection.lastLine({ width: 800, height: 600 })).toEqual({ x: 10, y: 900, width: 80, height: 20 })
    expect(selection.lastLine()).toEqual({ x: 10, y: 900, width: 80, height: 20 })
    // Nothing shows (scrolled away): the last line, and the bubble's own placing hides it.
    expect(selection.lastLine({ width: 800, height: 100 })).toEqual({ x: 10, y: 900, width: 80, height: 20 })
  })

  it('forgets the selection when the read fails, and never rejects', async () => {
    const selection = new PickSelection({ contents: contentsAnswering(async () => ({ text: 'x', rects: [{ x: 0, y: 0, w: 1, h: 1 }] })), toView })
    await selection.read()
    expect(selection.text).toBe('x')
    const failing = new PickSelection({ contents: contentsAnswering(async () => Promise.reject(new Error('gone'))), toView })
    await expect(failing.read()).resolves.toBeUndefined()
    expect(failing.text).toBeNull()
    expect(failing.at({ x: 0, y: 0 })).toBe('none')
  })

  it('gives up on a page that never answers (paused under the menu) after the read bound', async () => {
    vi.useFakeTimers()
    try {
      const selection = new PickSelection({ contents: contentsAnswering(() => new Promise(() => undefined)), toView })
      const read = selection.read()
      await vi.advanceTimersByTimeAsync(SELECTION_READ_TIMEOUT_MS)
      await expect(read).resolves.toBeUndefined()
      expect(selection.text).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports the read while it runs, and nothing once it lands or the selection is forgotten', async () => {
    let answer: (value: unknown) => void = () => undefined
    const selection = new PickSelection({ contents: contentsAnswering(() => new Promise((resolve) => (answer = resolve))), toView })
    expect(selection.pending()).toBeNull()
    const read = selection.read()
    expect(selection.pending()).toBe(read)
    answer({ text: 'Key', rects: [{ x: 0, y: 0, w: 10, h: 10 }] })
    await read
    expect(selection.pending()).toBeNull()
    expect(selection.at({ x: 5, y: 5 })).toBe('on')
    void selection.read()
    selection.forget()
    expect(selection.pending()).toBeNull()
  })

  it('epoch: bumped when the selection is forgotten, not when a click outside clears it', async () => {
    const selection = new PickSelection({ contents: contentsAnswering(async () => ({ text: 'x', rects: [{ x: 0, y: 0, w: 1, h: 1 }] })), toView })
    await selection.read()
    selection.clear()
    expect(selection.epoch).toBe(0)
    expect(selection.text).toBeNull()
    selection.forget()
    expect(selection.epoch).toBe(1)
  })

  it('a newer read replaces the older one as the pending read', async () => {
    const answers: Array<(value: unknown) => void> = []
    const selection = new PickSelection({ contents: contentsAnswering(() => new Promise((resolve) => answers.push(resolve))), toView })
    const first = selection.read()
    const second = selection.read()
    answers[0](null)
    await first
    expect(selection.pending()).toBe(second)
    answers[1]({ text: 'x', rects: [{ x: 0, y: 0, w: 1, h: 1 }] })
    await second
    expect(selection.pending()).toBeNull()
    expect(selection.text).toBe('x')
  })

  it('the read script is PICK_SELECTION called on the document after the next frame (the drag\'s last moves land first)', async () => {
    let selected = ''
    const doc = {
      nodeType: 9,
      getSelection: () => ({ isCollapsed: selected === '', rangeCount: 1, toString: () => selected, getRangeAt: () => ({ getClientRects: () => [{ x: 1, y: 2, width: 3, height: 4 }] }) })
    }
    const frames: Array<() => void> = []
    const raf = (callback: () => void): void => void frames.push(callback)
    const run = new Function('document', 'requestAnimationFrame', `return ${SELECTION_READ_SCRIPT}`) as (d: unknown, r: unknown) => Promise<unknown>
    const read = run(doc, raf)
    // The page applies the drag's last move in its next frame, before the frame's callbacks.
    selected = 'Save'
    expect(frames).toHaveLength(1)
    frames[0]()
    await expect(read).resolves.toEqual({ text: 'Save', rects: [{ x: 1, y: 2, w: 3, h: 4 }] })
  })
})

describe('the click after a drag (#530: a small drag on a page button never presses it)', () => {
  /** A window as the isolated world sees it: its capture-phase click listeners and its globals. */
  function fakeWindow(): { listeners: Set<(event: unknown) => void>; run: (code: string) => void } {
    const listeners = new Set<(event: unknown) => void>()
    const global: Record<string, unknown> = {}
    const add = (type: string, fn: (event: unknown) => void, capture: boolean): void => {
      if (type === 'click' && capture) listeners.add(fn)
    }
    const remove = (type: string, fn: (event: unknown) => void): void => void (type === 'click' && listeners.delete(fn))
    // The fixed scripts name only these three: run with them bound, as the isolated world would.
    const run = (code: string): void => new Function('globalThis', 'addEventListener', 'removeEventListener', code)(global, add, remove)
    return { listeners, run }
  }
  const click = (isTrusted: boolean) => ({ isTrusted, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() })

  it('the guard cancels a trusted click and its default action, lets the page\'s own click() through, installs once and lifts', () => {
    const page = fakeWindow()
    page.run(CLICK_GUARD_SCRIPT)
    page.run(CLICK_GUARD_SCRIPT)
    expect(page.listeners.size).toBe(1)
    const [block] = page.listeners
    const user = click(true)
    block(user)
    expect(user.preventDefault).toHaveBeenCalledOnce()
    expect(user.stopImmediatePropagation).toHaveBeenCalledOnce()
    const scripted = click(false)
    block(scripted)
    expect(scripted.preventDefault).not.toHaveBeenCalled()
    expect(scripted.stopImmediatePropagation).not.toHaveBeenCalled()
    page.run(CLICK_UNGUARD_SCRIPT)
    expect(page.listeners.size).toBe(0)
    // Lifting twice, or with no guard, is harmless.
    expect(() => page.run(CLICK_UNGUARD_SCRIPT)).not.toThrow()
  })

  it('PickSelection sends the guard to the selection world, and lifts it once when the selection is forgotten', async () => {
    const contents = { executeJavaScriptInIsolatedWorld: vi.fn(async () => undefined) }
    const selection = new PickSelection({ contents, toView: (box) => box })
    selection.forget()
    expect(contents.executeJavaScriptInIsolatedWorld, 'nothing to lift: the page is not touched').not.toHaveBeenCalled()
    selection.guardClicks()
    selection.forget()
    selection.forget()
    expect(contents.executeJavaScriptInIsolatedWorld.mock.calls).toEqual([
      [SELECTION_CLEAR_WORLD_ID, [{ code: CLICK_GUARD_SCRIPT }]],
      [SELECTION_CLEAR_WORLD_ID, [{ code: CLICK_UNGUARD_SCRIPT }]]
    ])
  })

  it('sends no guard while Select mode is off: it would cancel every click on the page', () => {
    const contents = { executeJavaScriptInIsolatedWorld: vi.fn(async () => undefined) }
    let active = false
    const selection = new PickSelection({ contents, toView: (box) => box, active: () => active })
    selection.guardClicks()
    selection.forget()
    expect(contents.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    active = true
    selection.guardClicks()
    expect(contents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledExactlyOnceWith(SELECTION_CLEAR_WORLD_ID, [{ code: CLICK_GUARD_SCRIPT }])
  })

  it('a page that cannot run the guard rejects nothing', async () => {
    const contents = { executeJavaScriptInIsolatedWorld: vi.fn(async () => Promise.reject(new Error('gone'))) }
    const selection = new PickSelection({ contents, toView: (box) => box })
    expect(() => selection.guardClicks()).not.toThrow()
    expect(() => selection.forget()).not.toThrow()
    await Promise.resolve()
  })
})
