// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The anchor-facts read's answer, checked before main trusts it (#530 slice
 * 13, QG A7): well-formed steps pass; a shadow root, an incomplete or
 * disconnected chain, a malformed field or a failed read is `null`.
 */
import { describe, expect, it } from 'vitest'
import { PICK_ANCHOR_FACTS, PICK_CHAIN_MAX, PICK_STRING_MAX } from '../cdp/cdpPickFunctions'
import { anchorStepsFromRead, readAnchorSteps } from './pickAnchorFacts'
import type { PickNode } from './pickCdp'

const read = (steps: unknown[], extra: Record<string, unknown> = {}) => ({ steps, shadow: false, complete: true, connected: true, ...extra })
const html = { tag: 'html', nth: 1, id: '', cls: '' }
const button = { tag: 'button', nth: 2, id: 'go', cls: 'a  b a' }

describe('anchorStepsFromRead', () => {
  it('turns a well-formed read into steps, classes as classList holds them', () => {
    expect(anchorStepsFromRead(read([html, button]))).toEqual([
      { tag: 'html', nth: 1, id: '', classes: [] },
      { tag: 'button', nth: 2, id: 'go', classes: ['a', 'b'] }
    ])
  })

  it('refuses a shadow root, an incomplete chain and an element out of its document', () => {
    expect(anchorStepsFromRead(read([html], { shadow: true }))).toBeNull()
    expect(anchorStepsFromRead(read([html], { complete: false }))).toBeNull()
    expect(anchorStepsFromRead(read([html], { connected: false }))).toBeNull()
  })

  it('refuses malformed values: no steps, too many, a bad tag, place or string', () => {
    expect(anchorStepsFromRead(null)).toBeNull()
    expect(anchorStepsFromRead(read([]))).toBeNull()
    expect(anchorStepsFromRead(read(Array.from({ length: PICK_CHAIN_MAX + 1 }, () => html)))).toBeNull()
    for (const bad of [
      { ...button, tag: '1p' },
      { ...button, tag: 'a b' },
      { ...button, nth: 0 },
      { ...button, nth: 1.5 },
      { ...button, id: 3 },
      { ...button, cls: 'x'.repeat(PICK_STRING_MAX + 1) },
      'button'
    ]) {
      expect(anchorStepsFromRead(read([html, bad]))).toBeNull()
    }
  })
})

describe('readAnchorSteps', () => {
  const node = { sessionKey: 'top', backendNodeId: 1 } as unknown as PickNode

  it('runs the pinned read on the node and checks its answer', async () => {
    const calls: unknown[] = []
    const steps = await readAnchorSteps({ valueOn: async (n, fn) => (calls.push([n, fn]), read([html])) }, node)
    expect(steps).toEqual([{ tag: 'html', nth: 1, id: '', classes: [] }])
    expect(calls).toEqual([[node, PICK_ANCHOR_FACTS]])
  })

  it('answers null when the read fails', async () => {
    expect(await readAnchorSteps({ valueOn: async () => Promise.reject(new Error('gone')) }, node)).toBeNull()
  })
})
