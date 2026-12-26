// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** What the renderer is told about the load when the page hangs and answers again (`previewLoadState.ts`). */
import { describe, expect, it, vi } from 'vitest'

import { createPreviewLoadState } from './previewLoadState'

function setup() {
  const loadStateChanged = vi.fn()
  const told = (): unknown[] => loadStateChanged.mock.calls.map(([, state, dropped]) => [state, dropped])
  return { told, loadStateChanged, loadState: createPreviewLoadState('panel-A', { loadStateChanged }) }
}

describe('createPreviewLoadState', () => {
  it('tells every state as it comes, for its own panel', () => {
    const { loadState, loadStateChanged } = setup()
    loadState.report('loading', 0)
    loadState.report('ready', 2)
    expect(loadStateChanged.mock.calls).toEqual([
      ['panel-A', 'loading', 0],
      ['panel-A', 'ready', 2]
    ])
  })

  it('a hang shows failed; its end brings back the state and the count of unwatched files', () => {
    const { loadState, told } = setup()
    loadState.report('ready', 3)
    loadState.hung()
    loadState.hangEnded()
    expect(told()).toEqual([['ready', 3], ['failed', 0], ['ready', 3]])
  })

  it('a load that ends during the hang does not hide it; the page is ready when it answers', () => {
    const { loadState, told } = setup()
    loadState.report('loading', 0)
    loadState.hung()
    loadState.report('ready', 2)
    expect(told()).toEqual([['loading', 0], ['failed', 0]])
    loadState.hangEnded()
    expect(told().at(-1)).toEqual(['ready', 2])
  })

  it('the end of the process ends the hang in silence: the page that is loaded next is told as ready', () => {
    const { loadState, told } = setup()
    loadState.report('ready', 0)
    loadState.hung()
    loadState.processGone()
    expect(told()).toEqual([['ready', 0], ['failed', 0]])
    loadState.report('ready', 1)
    expect(told().at(-1)).toEqual(['ready', 1])
  })

  it.each([
    ['before', (state: ReturnType<typeof setup>['loadState']) => { state.report('failed', 0); state.hung() }],
    ['during', (state: ReturnType<typeof setup>['loadState']) => { state.hung(); state.report('failed', 0) }]
  ])('a failure from %s the hang stays when it ends', (_when, fail) => {
    const { loadState, told } = setup()
    loadState.report('ready', 0)
    fail(loadState)
    loadState.hangEnded()
    expect(told()).toEqual([['ready', 0], ['failed', 0], ['failed', 0]])
  })
})
