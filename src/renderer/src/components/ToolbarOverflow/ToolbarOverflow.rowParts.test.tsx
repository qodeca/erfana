// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * ToolbarOverflow's row parts added for the browser's second row (#530 slice
 * 10): a button drawn from `content`, a dropdown whose choices flatten into
 * the "More actions" menu (`menuItems`), a reachable disabled button
 * (`disabledFocusable`), … placed after the actions and before pinned content
 * (`moreAfterActions`), and a row whose tooltip an enclosing toolbar draws
 * (`appTooltipHost="parent"`).
 *
 * jsdom does no layout: each button slot is stubbed 24 wide, everything else 0.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { ToolbarOverflow, MORE_ACTIONS_LABEL, type ToolbarEntry, type ToolbarOverflowProps } from './ToolbarOverflow'

const BTN = 24
let rowWidth = 500
let resizeCallbacks: Array<() => void> = []

function widthOf(element: Element): number {
  if (element.closest('.erf-toolbar-overflow__slot') === element) return BTN
  if (element.classList.contains('erf-toolbar-overflow__more')) return BTN
  if (element.classList.contains('erf-toolbar-overflow__pinned') && element.textContent === 'Auto-saving...') return 80
  return 0
}

function resizeTo(width: number): void {
  rowWidth = width
  act(() => resizeCallbacks.forEach((callback) => callback()))
}

const chooseX = vi.fn()
const runC = vi.fn()

function entries(): ToolbarEntry[] {
  return [
    { id: 'a', icon: <svg />, label: 'Alpha', title: 'Alpha', onSelect: vi.fn(), testId: 'btn-a' },
    {
      id: 'b',
      icon: <svg />,
      label: 'Bravo',
      title: 'Bravo',
      onSelect: vi.fn(),
      content: <button type="button" aria-label="Bravo dropdown" aria-haspopup="menu" data-tip="Bravo" />,
      menuItems: [
        { label: 'X choice', action: chooseX },
        { label: 'Y choice', action: vi.fn(), danger: true }
      ]
    },
    {
      id: 'c',
      icon: <svg />,
      label: 'Charlie',
      title: 'Charlie – nothing yet',
      onSelect: runC,
      disabled: true,
      disabledFocusable: true,
      reason: 'Nothing yet',
      separatorBefore: true,
      testId: 'btn-c'
    },
    { kind: 'spacer', id: 'gap' },
    { kind: 'pinned', id: 'zoom', content: <button type="button" aria-label="Zoom" data-tip="Zoom tool" /> }
  ]
}

function renderRow(extra: Partial<ToolbarOverflowProps> = {}) {
  return render(
    <ToolbarOverflow className="row" buttonClassName="icon-btn" menuLabel="Page actions" actions={entries()} actionsTestId="actions" {...extra} />
  )
}

const more = (): HTMLElement => screen.getByRole('button', { name: MORE_ACTIONS_LABEL })

describe('ToolbarOverflow – row parts (#530 slice 10)', () => {
  beforeEach(() => {
    rowWidth = 500
    resizeCallbacks = []
    const portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('erf-toolbar-overflow') ? rowWidth : 0
    })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const width = widthOf(this)
      return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: BTN, width, height: BTN, toJSON: () => ({}) } as DOMRect
    })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback)
        }
        observe(): void {}
        disconnect(): void {}
      }
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    chooseX.mockReset()
    runC.mockReset()
    document.body.innerHTML = ''
  })

  it('draws an action from its content, in its own slot', () => {
    renderRow()
    const dropdown = screen.getByRole('button', { name: 'Bravo dropdown' })
    expect(dropdown.closest('[data-overflow-id="b"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Bravo' })).toBeNull()
  })

  it('keeps a disabled-with-a-reason button reachable: aria-disabled, not disabled, and its click does nothing', () => {
    renderRow()
    const c = screen.getByTestId('btn-c')
    expect(c).toHaveAttribute('aria-disabled', 'true')
    expect(c).not.toBeDisabled()
    act(() => c.focus())
    expect(c).toHaveFocus()
    fireEvent.click(c)
    expect(runC).not.toHaveBeenCalled()
  })

  it.each([
    ['takes its room from the buttons', false, 1],
    ['with `yields` gives up its own width first, so no button moves', true, 0]
  ])('a pinned status text %s', (_name, yields, menus) => {
    const button = (id: string): ToolbarEntry => ({ id, icon: <svg />, label: id, title: id, onSelect: vi.fn() })
    const status: ToolbarEntry = { kind: 'pinned', id: 'status', yields, content: <span role="status">Auto-saving...</span> }
    renderRow({ actions: [button('one'), button('two'), { kind: 'spacer', id: 'gap' }, status, button('three')] })
    resizeTo(100)
    expect(screen.queryAllByRole('button', { name: MORE_ACTIONS_LABEL })).toHaveLength(menus)
    expect(screen.getByRole('status')).toHaveTextContent('Auto-saving...')
  })

  it('places … after the last action left in the row, before the spacer and the pinned content', () => {
    renderRow({ moreAfterActions: true })
    resizeTo(2 * BTN)
    const buttons = within(screen.getByTestId('actions')).getAllByRole('button')
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Alpha', MORE_ACTIONS_LABEL, 'Zoom'])
    expect(more().nextElementSibling).toHaveClass('erf-toolbar-overflow__spacer')
  })

  it('puts … last without moreAfterActions, after the pinned content', () => {
    renderRow()
    resizeTo(2 * BTN)
    const buttons = within(screen.getByTestId('actions')).getAllByRole('button')
    expect(buttons[buttons.length - 1]).toBe(more())
  })

  it('flattens a moved dropdown’s choices into the menu under a separator, never two in a row or one at an end', () => {
    renderRow({ moreAfterActions: true })
    resizeTo(2 * BTN)
    fireEvent.click(more())
    const menu = screen.getByRole('menu', { name: 'Page actions' })
    const shape = [...menu.querySelectorAll('[role="separator"], [role^="menuitem"]')].map((node) =>
      node.getAttribute('role') === 'separator' ? '|' : node.textContent
    )
    expect(shape).toEqual(['X choice', 'Y choice', '|', expect.stringContaining('Charlie')])
    // The disabled action is a disabled item with its reason; the flattened choice runs its own action.
    expect(screen.getByRole('menuitem', { name: /Charlie/ })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'X choice' }))
    expect(chooseX).toHaveBeenCalledOnce()
  })

  it('with appTooltipHost="parent" carries the tooltip attributes but draws no bubble of its own', () => {
    renderRow({ appTooltip: true, appTooltipHost: 'parent' })
    const a = screen.getByTestId('btn-a')
    expect(a).toHaveAttribute('data-tip', 'Alpha')
    expect(a).not.toHaveAttribute('title')
    act(() => a.focus())
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})
