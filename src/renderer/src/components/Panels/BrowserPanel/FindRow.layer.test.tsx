// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The find bar over the page (owner UAT, 2026-12-16; `useFindLayer.ts`): where
 * the window's find layer runs the bar is laid over the page and mirrored to
 * the layer, a press there runs here, and every way the layer can fail ends
 * in the band above the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { FindRequest, MenuLayerBridge, MenuLayerEvent } from '../../../../../shared/ipc/menu-layer-schema'

const { gateway } = vi.hoisted(() => ({
  gateway: { find: vi.fn(async () => ({ ok: true })), stopFind: vi.fn(async () => ({ ok: true })) }
}))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { resetMenuLayerStatusForTests, useMenuLayerStatus } from '../../../services/menuLayer/menuLayerStatus'
import { FindRow } from './FindRow'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { resetFindLayerForTests, SHOW_TIMEOUT_MS } from '../../Search/useFindLayer'

const TAB = 'browser-tab-1'
/** Where the DOM bar measures: its top-right corner is (900, 120). */
const BAR = { left: 500, top: 120, width: 400, height: 40 }

let sent: FindRequest[] = []
const listeners = new Set<(event: MenuLayerEvent) => void>()
let restoreRect: (() => void) | null = null

function emit(event: MenuLayerEvent): void {
  act(() => {
    for (const listener of [...listeners]) listener(event)
  })
}

function lastModel(): Extract<FindRequest, { model: object }>['model'] {
  const last = sent.at(-1)
  if (last === undefined || last.model === null) throw new Error('the layer draws no bar')
  return last.model
}

function place(): string | undefined {
  return screen.getByTestId(BROWSER_TEST_IDS.FIND_ROW).dataset.findPlace
}

beforeEach(() => {
  sent = []
  listeners.clear()
  const bridge: Partial<MenuLayerBridge> = {
    find: request => void sent.push(request),
    status: () => Promise.resolve({ menu: true, toast: true, label: false }),
    onEvent: listener => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }
  }
  ;(window as unknown as { api: unknown }).api = { menuLayer: bridge }
  resetMenuLayerStatusForTests()
  resetFindLayerForTests()
  useMenuLayerStatus.setState({ menu: true, toast: true, label: false })
  const original = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = function measured(this: HTMLElement): DOMRect {
    if (!this.classList.contains('search-bar')) return original.call(this)
    return { ...BAR, right: BAR.left + BAR.width, bottom: BAR.top + BAR.height, x: BAR.left, y: BAR.top, toJSON: () => ({}) } as DOMRect
  }
  restoreRect = () => {
    HTMLElement.prototype.getBoundingClientRect = original
  }
})

afterEach(() => {
  cleanup()
  restoreRect?.()
  vi.useRealTimers()
  vi.clearAllMocks()
  resetMenuLayerStatusForTests()
  delete (window as unknown as { api?: unknown }).api
})

describe('FindRow over the page', () => {
  it('sits in the band where there is no layer, and asks the layer for nothing', () => {
    useMenuLayerStatus.setState({ menu: false, toast: false, label: false })
    render(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />)
    expect(place()).toBe('band')
    expect(sent).toEqual([])
  })

  it('is laid over the page and mirrored to the layer at its own top-right corner', () => {
    const { rerender } = render(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />)
    expect(place()).toBe('over')
    expect(sent.at(-1)).toMatchObject({ placement: { right: 900, top: 120 }, viewport: { width: window.innerWidth, height: window.innerHeight } })
    expect(lastModel()).toMatchObject({ text: '', count: '', canStep: false, focus: 'field', placeholder: 'Search...' })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'cat' } })
    rerender(<FindRow tabId={TAB} result={{ tabId: TAB, active: 2, total: 5 }} onClose={vi.fn()} />)
    expect(lastModel()).toMatchObject({ text: 'cat', count: '2 of 5', canStep: true })
    const revisions = sent.map(request => request.model?.revision)
    expect(new Set(revisions).size).toBe(revisions.length)
    act(() => screen.getByRole('button', { name: 'Next match' }).focus())
    expect(lastModel().focus).toBe('next')
  })

  it('runs a press on the layer copy here: the field takes focus, the steps search, Close closes', () => {
    const onClose = vi.fn()
    render(<FindRow tabId={TAB} result={undefined} onClose={onClose} />)
    emit({ kind: 'find', state: 'shown' })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'cat' } })
    emit({ kind: 'findAction', control: 'previous' })
    expect(gateway.find).toHaveBeenLastCalledWith({ tabId: TAB, text: 'cat', forward: false, findNext: false })
    emit({ kind: 'findAction', control: 'next' })
    expect(gateway.find).toHaveBeenLastCalledWith({ tabId: TAB, text: 'cat', forward: true, findNext: false })
    act(() => screen.getByRole('button', { name: 'Close find' }).focus())
    emit({ kind: 'findAction', control: 'field' })
    expect(screen.getByRole('searchbox')).toHaveFocus()
    emit({ kind: 'findAction', control: 'close' })
    expect(gateway.stopFind).toHaveBeenCalledWith(TAB)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('hides the layer copy while the page is not live, and when the bar goes', () => {
    const { rerender, unmount } = render(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />)
    rerender(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} pageLive={false} />)
    expect(sent.at(-1)).toEqual({ model: null })
    // Still laid over the page: its still picture is DOM, so this bar is the one that shows.
    expect(place()).toBe('over')
    rerender(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} pageLive />)
    expect(sent.at(-1)?.model).not.toBeNull()
    unmount()
    expect(sent.at(-1)).toEqual({ model: null })
  })

  it('falls back to the band when the layer says failed', () => {
    render(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />)
    emit({ kind: 'find', state: 'failed' })
    expect(place()).toBe('band')
    expect(sent.at(-1)).toEqual({ model: null })
  })

  it('falls back to the band when the layer never says shown, and stays over the page once it has', () => {
    vi.useFakeTimers()
    const first = render(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />)
    act(() => void vi.advanceTimersByTime(SHOW_TIMEOUT_MS))
    expect(place()).toBe('band')
    first.unmount()
    render(<FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />)
    emit({ kind: 'find', state: 'shown' })
    act(() => void vi.advanceTimersByTime(SHOW_TIMEOUT_MS * 2))
    expect(place()).toBe('over')
  })

  it('a bar left open in a hidden tab does not hold the layer', () => {
    render(
      <>
        <FindRow tabId={TAB} result={undefined} onClose={vi.fn()} onScreen={false} pageLive={false} />
        <FindRow tabId="browser-tab-2" result={undefined} onClose={vi.fn()} />
      </>
    )
    expect(screen.getAllByTestId(BROWSER_TEST_IDS.FIND_ROW)[1].dataset.findPlace).toBe('over')
    expect(sent.at(-1)?.model).not.toBeNull()
  })

  it('gives the window’s one find layer to the first bar; a second keeps its band', () => {
    render(
      <>
        <FindRow tabId={TAB} result={undefined} onClose={vi.fn()} />
        <FindRow tabId="browser-tab-2" result={undefined} onClose={vi.fn()} />
      </>
    )
    expect(screen.getAllByTestId(BROWSER_TEST_IDS.FIND_ROW).map(row => row.dataset.findPlace)).toEqual(['over', 'band'])
  })
})
