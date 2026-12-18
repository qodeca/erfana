// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The search bar over a native page (owner, 2026-12-16; `useSearchBarLayer.ts`):
 * the HTML preview's bar is mirrored to the window's find layer with its Aa/ab
 * toggles, a press on the layer copy runs in the bar, the host hears where the
 * bar is (so it insets the page only for the band), and a bar over DOM content
 * never asks the layer for anything.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { FindRequest, MenuLayerBridge, MenuLayerEvent } from '../../../../shared/ipc/menu-layer-schema'
import type { SearchProvider } from '../../providers/search'
import { resetMenuLayerStatusForTests, useMenuLayerStatus } from '../../services/menuLayer/menuLayerStatus'
import { useSearchStore } from '../../stores/useSearchStore'
import { TEST_IDS } from '../../constants/testids'
import { SearchBar } from './SearchBar'
import { resetFindLayerForTests } from './useFindLayer'

vi.mock('../../utils/platform', () => ({
  getRendererPlatform: vi.fn(() => 'linux'),
  isMacOS: vi.fn(() => false),
  isWindows: vi.fn(() => false)
}))

/** The find-in-page shape: count only, no whole word. */
function countProvider(): { provider: SearchProvider; emitCount: (count: { total: number; activeOrdinal: number }) => void } {
  const listeners = new Set<(count: { total: number; activeOrdinal: number }) => void>()
  const provider: SearchProvider = {
    id: 'page',
    name: 'Page',
    capabilities: { randomAccess: false, matchList: false, wholeWord: false },
    search: vi.fn(async () => []),
    clearHighlights: vi.fn(),
    nextMatch: vi.fn(),
    previousMatch: vi.fn(),
    onCountChange: listener => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    dispose: vi.fn()
  }
  return { provider, emitCount: count => act(() => listeners.forEach(listener => listener(count))) }
}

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

function resetStore(): void {
  useSearchStore.getState().resetSearch()
  useSearchStore.setState({ isOpen: false, options: { caseSensitive: false, wholeWord: false } })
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
  resetStore()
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
  resetMenuLayerStatusForTests()
  resetStore()
  delete (window as unknown as { api?: unknown }).api
})

describe('SearchBar over a native page', () => {
  it('asks the layer for nothing over DOM content, or while closed', () => {
    const { provider } = countProvider()
    const { rerender } = render(<SearchBar provider={provider} />)
    act(() => useSearchStore.getState().openSearch())
    expect(screen.getByTestId(TEST_IDS.SEARCH_BAR)).toBeInTheDocument()
    expect(sent).toEqual([])
    act(() => useSearchStore.getState().closeSearch())
    rerender(<SearchBar provider={provider} nativePage={{ pageLive: true }} />)
    expect(sent).toEqual([])
  })

  it('mirrors the open bar, its toggles and its count to the layer at its own corner', () => {
    const { provider, emitCount } = countProvider()
    const onPlaceChange = vi.fn()
    render(<SearchBar provider={provider} nativePage={{ pageLive: true, onPlaceChange }} />)
    expect(onPlaceChange).toHaveBeenLastCalledWith('over')
    act(() => useSearchStore.getState().openSearch())
    expect(sent.at(-1)).toMatchObject({ placement: { right: 900, top: 120 } })
    expect(lastModel()).toMatchObject({
      text: '',
      placeholder: 'Search...',
      canStep: false,
      toggles: [
        { control: 'case', label: 'Aa', active: false, disabled: false },
        { control: 'word', label: 'ab', active: false, disabled: true }
      ]
    })
    fireEvent.change(screen.getByTestId(TEST_IDS.SEARCH_BAR_INPUT), { target: { value: 'cat' } })
    emitCount({ total: 5, activeOrdinal: 2 })
    expect(lastModel()).toMatchObject({ text: 'cat', count: '2 of 5', canStep: true })
    act(() => screen.getByTestId(TEST_IDS.SEARCH_BAR_TOGGLE_CASE).focus())
    expect(lastModel().focus).toBe('case')
  })

  it('runs a press on the layer copy in the bar', () => {
    const { provider, emitCount } = countProvider()
    render(<SearchBar provider={provider} nativePage={{ pageLive: true }} />)
    act(() => useSearchStore.getState().openSearch())
    emit({ kind: 'find', state: 'shown' })
    fireEvent.change(screen.getByTestId(TEST_IDS.SEARCH_BAR_INPUT), { target: { value: 'cat' } })
    emitCount({ total: 5, activeOrdinal: 1 })
    emit({ kind: 'findAction', control: 'case' })
    expect(useSearchStore.getState().options.caseSensitive).toBe(true)
    expect(lastModel().toggles[0]).toMatchObject({ control: 'case', active: true })
    // Whole word is not supported by this view: the press does nothing.
    emit({ kind: 'findAction', control: 'word' })
    expect(useSearchStore.getState().options.wholeWord).toBe(false)
    emit({ kind: 'findAction', control: 'next' })
    expect(provider.nextMatch).toHaveBeenCalledTimes(1)
    emit({ kind: 'findAction', control: 'previous' })
    expect(provider.previousMatch).toHaveBeenCalledTimes(1)
    act(() => screen.getByTestId(TEST_IDS.SEARCH_BAR_BTN_CLOSE).focus())
    emit({ kind: 'findAction', control: 'field' })
    expect(screen.getByTestId(TEST_IDS.SEARCH_BAR_INPUT)).toHaveFocus()
    emit({ kind: 'findAction', control: 'close' })
    expect(useSearchStore.getState().isOpen).toBe(false)
    expect(provider.clearHighlights).toHaveBeenCalled()
    expect(sent.at(-1)).toEqual({ model: null })
  })

  it('tells the host to make room when the layer fails, and tries the layer again on the next open', () => {
    const { provider } = countProvider()
    const onPlaceChange = vi.fn()
    render(<SearchBar provider={provider} nativePage={{ pageLive: true, onPlaceChange }} />)
    act(() => useSearchStore.getState().openSearch())
    emit({ kind: 'find', state: 'failed' })
    expect(onPlaceChange).toHaveBeenLastCalledWith('band')
    expect(sent.at(-1)).toEqual({ model: null })
    act(() => useSearchStore.getState().closeSearch())
    expect(onPlaceChange).toHaveBeenLastCalledWith('over')
    act(() => useSearchStore.getState().openSearch())
    expect(sent.at(-1)?.model).not.toBeNull()
  })

  it('says band where there is no layer, and hides the copy while the page is not live', () => {
    const { provider } = countProvider()
    const onPlaceChange = vi.fn()
    useMenuLayerStatus.setState({ menu: false, toast: false, label: false })
    const { rerender } = render(<SearchBar provider={provider} nativePage={{ pageLive: true, onPlaceChange }} />)
    act(() => useSearchStore.getState().openSearch())
    expect(onPlaceChange).toHaveBeenLastCalledWith('band')
    expect(sent).toEqual([])
    act(() => useMenuLayerStatus.setState({ menu: true, toast: true, label: false }))
    expect(sent.at(-1)?.model).not.toBeNull()
    rerender(<SearchBar provider={provider} nativePage={{ pageLive: false, onPlaceChange }} />)
    expect(sent.at(-1)).toEqual({ model: null })
    expect(onPlaceChange).toHaveBeenLastCalledWith('over')
  })
})
