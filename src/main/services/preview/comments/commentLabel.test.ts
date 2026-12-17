// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Select mode label's forms the window sends for one view (#530 QG F14,
 * M7, N1): kept and broadcast; an empty list (a dialog) waits for a still
 * without the tab before the answer.
 */
import { describe, expect, it, vi } from 'vitest'
import { CommentLabel, type CommentLabelDeps } from './commentLabel'
import type { FreshStillDeps } from './commentStillCapture'

const OUT = ['Select mode · click the preview to continue', 'Select · click the preview to continue']

function setup(over: { mode?: boolean; drawn?: boolean; paint?: () => Promise<unknown> } = {}) {
  const order: string[] = []
  const captureFresh = vi.fn(async () => {
    order.push('capture')
    return true
  })
  const executeJavaScriptInIsolatedWorld = vi.fn(async () => {
    order.push('paint')
    return over.paint === undefined ? { x: 0, y: 0 } : over.paint()
  })
  const still: FreshStillDeps = {
    panelId: 'panel',
    contents: { capturePage: vi.fn(), executeJavaScriptInIsolatedWorld } as unknown as FreshStillDeps['contents'],
    stillFrameCache: { captureFresh } as unknown as FreshStillDeps['stillFrameCache'],
    lastRect: () => ({ x: 0, y: 0, width: 100, height: 100 }),
    lastCssSize: () => ({ width: 100, height: 100 }),
    isDrawn: () => over.drawn ?? true
  }
  const broadcast = vi.fn(() => void order.push('broadcast'))
  const deps: CommentLabelDeps = { broadcast, mode: () => over.mode ?? true, still }
  return { label: new CommentLabel(deps), broadcast, captureFresh, executeJavaScriptInIsolatedWorld, order }
}

describe('CommentLabel', () => {
  it('starts with no forms: the page words its own label', () => {
    expect(setup().label.shortenings).toBeUndefined()
  })

  it('keeps the window’s forms, a copy, and sends them – no still for a place with a label', async () => {
    const s = setup()
    const forms = [...OUT]
    expect(await s.label.set(forms)).toEqual({ ok: true })
    forms.push('changed later')
    expect(s.label.shortenings).toEqual(OUT)
    expect(s.broadcast).toHaveBeenCalledTimes(1)
    expect(s.captureFresh).not.toHaveBeenCalled()
  })

  it('null gives the label back to the page', async () => {
    const s = setup()
    await s.label.set(OUT)
    await s.label.set(null)
    expect(s.label.shortenings).toBeUndefined()
    expect(s.broadcast).toHaveBeenCalledTimes(2)
    expect(s.captureFresh).not.toHaveBeenCalled()
  })

  it('QG M7 an empty list (a dialog): sent, then the paint without the tab, then a fresh still – all before the answer', async () => {
    const s = setup()
    expect(await s.label.set([])).toEqual({ ok: true })
    expect(s.label.shortenings).toEqual([])
    expect(s.order).toEqual(['broadcast', 'paint', 'capture'])
  })

  it('an empty list with the mode off, or a paint wait that gave up, captures nothing', async () => {
    const off = setup({ mode: false })
    await off.label.set([])
    expect(off.captureFresh).not.toHaveBeenCalled()
    const stalled = setup({ paint: async () => Promise.reject(new Error('hidden view')) })
    expect(await stalled.label.set([])).toEqual({ ok: true })
    expect(stalled.captureFresh).not.toHaveBeenCalled()
  })

  it('a view that is not drawn keeps its still: nothing is captured, the answer still comes', async () => {
    const s = setup({ drawn: false })
    expect(await s.label.set([])).toEqual({ ok: true })
    expect(s.captureFresh).not.toHaveBeenCalled()
  })

  it('reset (the mode changed) forgets the forms', async () => {
    const s = setup()
    await s.label.set(OUT)
    s.label.reset()
    expect(s.label.shortenings).toBeUndefined()
  })
})
