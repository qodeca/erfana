// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The DOM menu over a `<webview>` page (engine plan A7) behaves as the layer menu does over a native page:
 * it ignores presses for 500 ms after it shows or its items change (G-28, the layer's SEC-6 guard), and a
 * press on the page – seen here as focus moving into the page element – closes it like a click elsewhere.
 */
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ContextMenu } from './ContextMenu'
import { menuItemsKey } from './DomMenuHost'
import { setBrowserPagesInDomForTests } from '../../services/browser/pageHost/pagesInDom'
import { PAGE_POINTER_GUARD_MS } from '../../hooks/usePagePointerGuard'

vi.mock('../../services/browser/pageHost/pageHostLayer', () => ({
  pageHostLayer: { shownRects: () => [{ x: 0, y: 0, width: 1000, height: 800 }] }
}))

const RECT = { left: 100, top: 100, width: 200, height: 120, right: 300, bottom: 220, x: 100, y: 100 }

function pageElement(): HTMLElement {
  // eslint-disable-next-line no-restricted-syntax -- a test stand-in for the A3 page host's <webview> (jsdom loads nothing)
  const page = document.createElement('webview')
  page.tabIndex = -1
  document.body.appendChild(page)
  return page
}

beforeEach(() => {
  const portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...RECT, toJSON: () => RECT } as DOMRect)
  vi.spyOn(performance, 'now').mockReturnValue(5_000)
})

afterEach(() => {
  setBrowserPagesInDomForTests(null)
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('DOM menu over a <webview> page (engine plan A7)', () => {
  it('ignores a click on an item for 500 ms after it opens, then runs it', () => {
    setBrowserPagesInDomForTests(true)
    const action = vi.fn()
    render(<ContextMenu x={120} y={120} items={[{ label: 'Copy link', action }]} onClose={vi.fn()} />)
    const item = screen.getByRole('menuitem', { name: 'Copy link' })

    fireEvent.click(item)
    expect(action).not.toHaveBeenCalled()

    vi.mocked(performance.now).mockReturnValue(5_000 + PAGE_POINTER_GUARD_MS)
    fireEvent.click(item)
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('runs a click at once on the native-view engine (the stock engine is unchanged)', () => {
    setBrowserPagesInDomForTests(false)
    const action = vi.fn()
    render(<ContextMenu x={120} y={120} items={[{ label: 'Copy link', action }]} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }))
    expect(action).toHaveBeenCalledTimes(1)
  })

  it('closes when focus moves into a page (a press on the page)', () => {
    setBrowserPagesInDomForTests(true)
    const page = pageElement()
    const onClose = vi.fn()
    render(<ContextMenu x={120} y={120} items={[{ label: 'Back', action: vi.fn() }]} onClose={onClose} />)
    page.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('does not take its own hand-back to a page opener for a press: Escape closes once', () => {
    setBrowserPagesInDomForTests(true)
    const page = pageElement()
    page.focus()
    const onClose = vi.fn()
    render(<ContextMenu x={120} y={120} items={[{ label: 'Back', action: vi.fn() }]} onClose={onClose} />)
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Back' }), { key: 'Escape' })
    expect(document.activeElement).toBe(page)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps focus while it opens under StrictMode: a page handed it for a moment would take it back and close the menu', () => {
    setBrowserPagesInDomForTests(true)
    const page = pageElement()
    page.focus()
    const focus = vi.spyOn(page, 'focus')
    render(<ContextMenu x={120} y={120} items={[{ label: 'Copy', action: vi.fn() }]} onClose={vi.fn()} />, { wrapper: StrictMode })
    expect(focus).not.toHaveBeenCalled()
    expect(screen.getByRole('menuitem', { name: 'Copy' })).toHaveFocus()
  })

  it.each([false, true])('gives focus back to the page when it goes (StrictMode: %s)', (strict) => {
    setBrowserPagesInDomForTests(true)
    const page = pageElement()
    page.focus()
    const view = render(<ContextMenu x={120} y={120} items={[{ label: 'Copy', action: vi.fn() }]} onClose={vi.fn()} />, {
      wrapper: strict ? StrictMode : undefined
    })
    expect(page).not.toHaveFocus()
    view.unmount()
    expect(page).toHaveFocus()
  })

  // The page answered the hand-back after the press was over and took the keyboard from the terminal.
  it.each([
    ['a control of Erfana\'s: the page that had focus before does not get it back', '<div tabindex="-1"><span id="at"></span></div>', false],
    ['nothing that takes focus: the page gets it back', '<span id="at"></span>', true]
  ])('a press outside on %s', (_what, html, handedBack) => {
    setBrowserPagesInDomForTests(true)
    const page = pageElement()
    page.focus()
    document.body.insertAdjacentHTML('beforeend', html)
    const onClose = vi.fn()
    const view = render(<ContextMenu x={120} y={120} items={[{ label: 'Back', action: vi.fn() }]} onClose={onClose} />)
    const focus = vi.spyOn(page, 'focus')
    fireEvent.mouseDown(document.getElementById('at')!)
    expect(onClose).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(focus).toHaveBeenCalledTimes(handedBack ? 1 : 0)
  })

  it('keeps a non-dismissible menu open when focus moves into a page', () => {
    setBrowserPagesInDomForTests(true)
    const page = pageElement()
    const onClose = vi.fn()
    render(<ContextMenu x={120} y={120} dismissible={false} items={[{ label: 'Back', action: vi.fn() }]} onClose={onClose} />)
    page.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('menuItemsKey', () => {
  const action = (): void => undefined
  it('is the same for equal items rebuilt, and differs for a changed set', () => {
    const items = [{ label: 'Back', action }, { label: '', action, separator: true }, { label: 'Reload', action, disabled: true }]
    const rebuilt = items.map((item) => ({ ...item, action: () => undefined }))
    expect(menuItemsKey(rebuilt)).toBe(menuItemsKey(items))
    expect(menuItemsKey([{ label: 'Back', action }])).not.toBe(menuItemsKey(items))
    expect(menuItemsKey([{ label: 'Reload', action }])).not.toBe(menuItemsKey([{ label: 'Reload', action, disabled: true }]))
    expect(menuItemsKey([{ label: 'Wide', action, checked: true }])).not.toBe(menuItemsKey([{ label: 'Wide', action, checked: false }]))
  })
})
