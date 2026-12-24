// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The find bar over a `<webview>` page (engine plan A7): the page is DOM, so the bar itself is laid over
 * it – with the menu layer ready or not – the layer is never asked, and its buttons ignore presses for
 * 500 ms after it opens over the page (G-28), as the layer copy does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { FindRequest, MenuLayerBridge } from '../../../../../shared/ipc/menu-layer-schema'

const { gateway } = vi.hoisted(() => ({
  gateway: { find: vi.fn(async () => ({ ok: true })), stopFind: vi.fn(async () => ({ ok: true })) }
}))
vi.mock('../../../services/browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('../../../utils/logger', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock('../../../services/browser/pageHost/pageHostLayer', () => ({
  pageHostLayer: { shownRects: () => [{ x: 0, y: 100, width: 1000, height: 700 }] }
}))

import { resetMenuLayerStatusForTests, useMenuLayerStatus } from '../../../services/menuLayer/menuLayerStatus'
import { setBrowserPagesInDomForTests } from '../../../services/browser/pageHost/pagesInDom'
import { PAGE_POINTER_GUARD_MS } from '../../../hooks/usePagePointerGuard'
import { FindRow } from './FindRow'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { resetFindLayerForTests } from '../../Search/useFindLayer'

const BAR = { left: 500, top: 120, width: 400, height: 40, right: 900, bottom: 160, x: 500, y: 120 }
let sent: FindRequest[] = []

beforeEach(() => {
  sent = []
  const bridge: Partial<MenuLayerBridge> = {
    find: request => void sent.push(request),
    status: () => Promise.resolve({ menu: true, toast: true, label: false }),
    onEvent: () => () => undefined
  }
  ;(window as unknown as { api: unknown }).api = { menuLayer: bridge }
  resetMenuLayerStatusForTests()
  resetFindLayerForTests()
  setBrowserPagesInDomForTests(true)
  // As in the browser: until OverPage gives its frame a place, the frame sits below the window.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const frame = this.closest<HTMLElement>('[data-over-page]')
    const rect = frame !== null && frame.style.left === '' ? { ...BAR, top: 2_000, bottom: 2_040, y: 2_000 } : BAR
    return { ...rect, toJSON: () => rect } as DOMRect
  })
  // Laid out: jsdom gives no client rects, and OverPage hides a frame whose block has none.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([BAR] as unknown as DOMRectList)
  vi.spyOn(performance, 'now').mockReturnValue(10_000)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  setBrowserPagesInDomForTests(null)
  resetMenuLayerStatusForTests()
  delete (window as unknown as { api?: unknown }).api
})

const place = (): string | undefined => screen.getByTestId(BROWSER_TEST_IDS.FIND_ROW).dataset.findPlace

describe('FindRow over a <webview> page (engine plan A7)', () => {
  it.each([true, false])('is laid over the page and asks the layer for nothing (menu layer ready: %s)', (ready) => {
    useMenuLayerStatus.setState({ menu: ready, toast: ready, label: false })
    render(<FindRow tabId="browser-tab-1" result={undefined} onClose={vi.fn()} />)
    expect(place()).toBe('over')
    expect(sent).toEqual([])
  })

  it('ignores a press on Close for 500 ms after it opens, then closes', () => {
    const onClose = vi.fn()
    render(<FindRow tabId="browser-tab-1" result={undefined} onClose={onClose} />)
    const close = screen.getByRole('button', { name: 'Close find' })
    fireEvent.click(close)
    expect(onClose).not.toHaveBeenCalled()
    vi.mocked(performance.now).mockReturnValue(10_000 + PAGE_POINTER_GUARD_MS)
    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('is drawn in #portal-root, above the body-level page host, in a frame that keeps the over-page offsets', () => {
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    try {
      render(<FindRow tabId="browser-tab-1" result={undefined} onClose={vi.fn()} />)
      const bar = screen.getByRole('search', { name: 'Find in page' })
      expect(portalRoot.contains(bar)).toBe(true)
      expect(bar.parentElement?.classList.contains('erf-brw-find--over')).toBe(true)
      expect(screen.getByTestId(BROWSER_TEST_IDS.FIND_ROW).contains(bar)).toBe(false)
    } finally {
      cleanup()
      portalRoot.remove()
    }
  })

  it('takes Escape at once: keys are never guarded', () => {
    const onClose = vi.fn()
    render(<FindRow tabId="browser-tab-1" result={undefined} onClose={onClose} />)
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Find in page' }), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
