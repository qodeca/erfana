// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The address suggestions over a `<webview>` page ignore presses for 500 ms after they open (engine plan A7, G-28). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('../../../services/browser/pageHost/pageHostLayer', () => ({
  pageHostLayer: { shownRects: () => [{ x: 0, y: 100, width: 1000, height: 700 }] }
}))

import { AddressSuggestions } from './AddressSuggestions'
import { setBrowserPagesInDomForTests } from '../../../services/browser/pageHost/pagesInDom'
import { PAGE_POINTER_GUARD_MS } from '../../../hooks/usePagePointerGuard'
import type { SuggestionOption } from './addressSuggestions.logic'

const LIST = { left: 100, top: 80, width: 500, height: 200, right: 600, bottom: 280, x: 100, y: 80 }
const OPTIONS: SuggestionOption[] = [{ kind: 'history', url: 'https://a.test/' }]

beforeEach(() => {
  // As in the browser: until OverPage gives its frame a place, the frame sits below the window.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const frame = this.closest<HTMLElement>('[data-over-page]')
    const rect = frame !== null && frame.style.left === '' ? { ...LIST, top: 2_000, bottom: 2_200, y: 2_000 } : LIST
    return { ...rect, toJSON: () => rect } as DOMRect
  })
  // Laid out: jsdom gives no client rects, and OverPage hides a frame whose block has none.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([LIST] as unknown as DOMRectList)
  vi.spyOn(performance, 'now').mockReturnValue(2_000)
})
afterEach(() => {
  setBrowserPagesInDomForTests(null)
  vi.restoreAllMocks()
})

describe('AddressSuggestions over a <webview> page (engine plan A7)', () => {
  it('ignores a row click for 500 ms after the list opens, then chooses it', () => {
    setBrowserPagesInDomForTests(true)
    const onChoose = vi.fn()
    render(<AddressSuggestions tabId="t" id="s" options={OPTIONS} active={-1} onChoose={onChoose} />)
    const row = screen.getByRole('option')
    fireEvent.click(row)
    expect(onChoose).not.toHaveBeenCalled()
    vi.mocked(performance.now).mockReturnValue(2_000 + PAGE_POINTER_GUARD_MS)
    fireEvent.click(row)
    expect(onChoose).toHaveBeenCalledWith(OPTIONS[0])
  })

  it('chooses at once on the native-view engine (unchanged), drawn in place', () => {
    setBrowserPagesInDomForTests(false)
    const onChoose = vi.fn()
    const { container } = render(<AddressSuggestions tabId="t" id="s" options={OPTIONS} active={-1} onChoose={onChoose} />)
    expect(container.querySelector(':scope > ul[role="listbox"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('option'))
    expect(onChoose).toHaveBeenCalledTimes(1)
  })

  it('on the <webview> engine is drawn in #portal-root, above the body-level page host', () => {
    setBrowserPagesInDomForTests(true)
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    try {
      const { container } = render(<AddressSuggestions tabId="t" id="s" options={OPTIONS} active={-1} onChoose={vi.fn()} />)
      expect(portalRoot.contains(screen.getByRole('listbox', { name: 'Suggestions' }))).toBe(true)
      expect(container.querySelector('.erf-brw-over-page__marker')).not.toBeNull()
    } finally {
      cleanup()
      portalRoot.remove()
    }
  })
})
