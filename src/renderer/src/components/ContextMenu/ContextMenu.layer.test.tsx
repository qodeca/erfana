// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `ContextMenu`'s host choice and the layer host (#530 plan slice 12 step 7,
 * T22; QG A3, A9, M4): straight to the DOM with no layer or no live page; a
 * hidden measure pass otherwise, whose placed rect decides; and, in the
 * layer, the menu's answers – chosen, dismissed, failed – run here as the DOM
 * host would run them.
 */
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuLayerEvent, MenuOpenRequest, MenuUpdateRequest } from '../../../../shared/ipc/menu-layer-schema'
import { TEST_IDS } from '../../constants/testids'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { LAYER_ANSWER_TIMEOUT_MS } from './LayerMenuHost'
import { MenuHostProvider, type MenuHostSources } from './MenuHostContext'
import { blurIntoMenuLayer, layerMenuOpen, resetLayerMenusForTests } from '../../services/menuLayer/layerMenuOpen'

let opened: MenuOpenRequest[]
let updated: MenuUpdateRequest[]
let closed: string[]
let emit: (event: MenuLayerEvent) => void
let sources: MenuHostSources
let crosses: boolean

function makeSources(layerReady: boolean, nativeViewsShown: boolean): MenuHostSources {
  return {
    layerReady: () => layerReady,
    nativeViewsShown: () => nativeViewsShown,
    crossesNativeView: () => crosses,
    gateway: {
      open: (request) => void opened.push(request),
      update: (request) => void updated.push(request),
      close: (request) => void closed.push(request.surfaceId),
      onEvent: (listener) => {
        emit = listener
        return () => {
          emit = () => undefined
        }
      }
    }
  }
}

beforeEach(() => {
  opened = []
  updated = []
  closed = []
  crosses = true
  emit = () => undefined
  const portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
  // jsdom lays nothing out: the measure pass reads a real-looking size.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 180, height: 90, right: 180, bottom: 90, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
})

afterEach(() => {
  resetLayerMenusForTests()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function items(action = vi.fn()): ContextMenuItem[] {
  return [
    { label: 'Clear browsing data', action, iconName: 'eraser', testId: 'clear' },
    { label: '', action: () => undefined, separator: true },
    { label: 'Forget', action: vi.fn(), danger: true }
  ]
}

function openMenu(props: Partial<Parameters<typeof ContextMenu>[0]> = {}): { onClose: ReturnType<typeof vi.fn>; opener: HTMLButtonElement; rerender: (extra: Partial<Parameters<typeof ContextMenu>[0]>) => void; unmount: () => void } {
  const opener = document.createElement('button')
  document.body.appendChild(opener)
  opener.focus()
  const onClose = vi.fn()
  const view = (extra: Partial<Parameters<typeof ContextMenu>[0]>): JSX.Element => (
    <MenuHostProvider sources={sources}>
      <ContextMenu x={100} y={100} items={items()} onClose={onClose} {...props} {...extra} />
    </MenuHostProvider>
  )
  const { rerender, unmount } = render(view({}))
  return { onClose, opener, unmount, rerender: (extra) => rerender(view(extra)) }
}

describe('ContextMenu host choice', () => {
  it('goes straight to the DOM when the layer is not ready, measuring nothing', () => {
    sources = makeSources(false, true)
    openMenu()
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU)).toBeInTheDocument()
    expect(opened).toEqual([])
  })

  it('goes straight to the DOM when no live page is on screen', () => {
    sources = makeSources(true, false)
    openMenu()
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU)).toBeInTheDocument()
    expect(opened).toEqual([])
  })

  it('draws in the DOM when the measured menu crosses no page', () => {
    sources = makeSources(true, true)
    crosses = false
    openMenu()
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU)).toBeInTheDocument()
    expect(opened).toEqual([])
  })

  it('sends a menu that crosses a page to the layer, with names and no markup, and draws nothing in the DOM', () => {
    sources = makeSources(true, true)
    openMenu({ ariaLabel: 'Clear data' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(opened).toHaveLength(1)
    expect(opened[0].anchor).toEqual({ kind: 'point', x: 100, y: 100 })
    expect(opened[0].menu).toMatchObject({ revision: 0, ariaLabel: 'Clear data', initialFocus: 'first' })
    expect(opened[0].menu.items[0]).toEqual({ label: 'Clear browsing data', icon: 'eraser', testId: 'clear' })
    expect(opened[0].menu.items[1]).toEqual({ label: '', separator: true })
  })
})

describe('LayerMenuHost answers', () => {
  beforeEach(() => {
    sources = makeSources(true, true)
  })

  it('chosen: focus back to the opener, the action, then onClose (as in the DOM host)', () => {
    const order: string[] = []
    const action = vi.fn(() => order.push(`action, focus on opener: ${document.activeElement === opener}`))
    const { onClose, opener } = openMenu({ items: items(action) })
    opener.blur()
    onClose.mockImplementation(() => order.push('close'))
    act(() => emit({ kind: 'chosen', surfaceId: opened[0].surfaceId, revision: 0, index: 0 }))
    expect(order).toEqual(['action, focus on opener: true', 'close'])
  })

  it('ignores a chosen for a stale revision or for a separator', () => {
    const action = vi.fn()
    const { onClose } = openMenu({ items: items(action) })
    act(() => emit({ kind: 'chosen', surfaceId: opened[0].surfaceId, revision: 7, index: 0 }))
    act(() => emit({ kind: 'chosen', surfaceId: opened[0].surfaceId, revision: 0, index: 1 }))
    expect(action).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('answers a dropped chosen with the current items as a new revision, so main gives the layer the keys back (QG-8 #1)', () => {
    openMenu()
    act(() => emit({ kind: 'chosen', surfaceId: opened[0].surfaceId, revision: 7, index: 0 }))
    expect(updated).toHaveLength(1)
    expect(updated[0]).toMatchObject({ surfaceId: opened[0].surfaceId, menu: { ...opened[0].menu, revision: 1 } })
    act(() => emit({ kind: 'chosen', surfaceId: opened[0].surfaceId, revision: 1, index: 1 }))
    expect(updated.map((request) => request.menu.revision)).toEqual([1, 2])
  })

  it('with onChosen: the action and onChosen, never onClose', () => {
    const action = vi.fn()
    const onChosen = vi.fn()
    const { onClose } = openMenu({ items: items(action), onChosen })
    act(() => emit({ kind: 'chosen', surfaceId: opened[0].surfaceId, revision: 0, index: 0 }))
    expect(action).toHaveBeenCalledOnce()
    expect(onChosen).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Escape returns focus to the opener and closes', () => {
    const { opener, onClose } = openMenu()
    opener.blur()
    act(() => emit({ kind: 'dismissed', surfaceId: opened[0].surfaceId, revision: 0, reason: 'escape' }))
    expect(document.activeElement).toBe(opener)
    expect(onClose).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledWith('escape')
  })

  it('Tab returns focus to the opener and closes', () => {
    const { opener, onClose } = openMenu()
    opener.blur()
    act(() => emit({ kind: 'dismissed', surfaceId: opened[0].surfaceId, revision: 0, reason: 'tab' }))
    expect(document.activeElement).toBe(opener)
    expect(onClose).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledWith('tab')
  })

  it('a click elsewhere closes without moving focus', () => {
    const { opener, onClose } = openMenu()
    opener.blur()
    act(() => emit({ kind: 'dismissed', surfaceId: opened[0].surfaceId, revision: 0, reason: 'outside' }))
    expect(document.activeElement).not.toBe(opener)
    expect(onClose).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledWith('outside')
  })

  it('#530 D14: counts as open in the layer from the open request until it is dismissed, so a blur into the layer is not a leave', () => {
    const { opener } = openMenu()
    expect(layerMenuOpen()).toBe(true)
    // The layer's own view takes the keys: this document has lost focus.
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    expect(blurIntoMenuLayer(null)).toBe(true)
    expect(blurIntoMenuLayer(opener)).toBe(false)
    hasFocus.mockRestore()
    act(() => emit({ kind: 'dismissed', surfaceId: opened[0].surfaceId, revision: 0, reason: 'blur' }))
    expect(layerMenuOpen()).toBe(false)
  })

  it('#530 D14: no longer counts as open once it unmounts or falls back to the DOM', () => {
    const { unmount } = openMenu()
    unmount()
    expect(layerMenuOpen()).toBe(false)
    openMenu()
    expect(layerMenuOpen()).toBe(true)
    act(() => emit({ kind: 'dismissed', surfaceId: opened[1].surfaceId, revision: 0, reason: 'failed' }))
    expect(layerMenuOpen()).toBe(false)
  })

  it('ignores another menu’s events', () => {
    const { onClose } = openMenu()
    act(() => emit({ kind: 'dismissed', surfaceId: 'menu-other', revision: 0, reason: 'outside' }))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('failed: the DOM host takes the menu over', () => {
    openMenu()
    act(() => emit({ kind: 'dismissed', surfaceId: opened[0].surfaceId, revision: 0, reason: 'failed' }))
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU)).toBeInTheDocument()
  })

  it('no answer in time: the DOM host takes the menu over', () => {
    vi.useFakeTimers()
    openMenu()
    act(() => vi.advanceTimersByTime(LAYER_ANSWER_TIMEOUT_MS))
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU)).toBeInTheDocument()
  })

  it('sends rebuilt items as the next revision, and closes the layer menu on unmount', () => {
    const { rerender, unmount } = openMenu()
    rerender({ items: [{ label: 'Only', action: vi.fn() }] })
    expect(updated).toHaveLength(1)
    expect(updated[0].menu.revision).toBe(1)
    rerender({ items: [{ label: 'Only', action: vi.fn() }] })
    // Equal items send nothing (each update re-arms the layer's pointer guard).
    expect(updated).toHaveLength(1)
    unmount()
    expect(closed).toEqual([opened[0].surfaceId])
  })

  it('a menu the model cannot carry stays in the DOM', () => {
    openMenu({ items: [{ label: 'x'.repeat(201), action: vi.fn() }] })
    expect(screen.getByTestId(TEST_IDS.CONTEXT_MENU)).toBeInTheDocument()
  })
})
