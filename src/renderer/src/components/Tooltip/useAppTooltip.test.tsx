// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNativeViewGeometry, type NativeViewGeometry } from '../../services/nativeViews/nativeViewGeometry'
import type { PreviewRect } from '../../stores/usePreviewViewportStore'
import { AppTooltip, AppTooltipBubble, APP_TOOLTIP_TEST_ID } from './AppTooltip'
import { tooltipProps } from './tooltipProps'
import { APP_TOOLTIP_HOVER_DELAY_MS, useAppTooltip } from './useAppTooltip'
import { TOOLTIP_GAP_PX } from './tooltipPlacement'

const routed = vi.fn()

/** A settable set of native views, standing in for the live store. */
function fakeGeometry(): { geometry: NativeViewGeometry; set: (rects: Array<[string, PreviewRect]>) => void } {
  let rects = new Map<string, PreviewRect>()
  const listeners = new Set<() => void>()
  const geometry = createNativeViewGeometry({
    rects: () => rects,
    browserTabOf: () => null,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  })
  return {
    geometry,
    set: (next) => {
      rects = new Map(next)
      for (const listener of [...listeners]) listener()
    }
  }
}

/** A toolbar row in a surface whose own Esc handler stands in for the surface's routing. */
function Harness({
  enabled = true,
  escRoutes = false,
  pickTip = 'Select mode (⌘E)\nPick an element on the page',
  geometry
}: {
  enabled?: boolean
  escRoutes?: boolean
  pickTip?: string
  geometry?: NativeViewGeometry
}): JSX.Element {
  const row = useRef<HTMLDivElement>(null)
  const tooltip = useAppTooltip({ scope: row, enabled, escRoutes, geometry })
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) routed()
      }}
    >
      <div ref={row}>
        <button type="button" aria-label="Reload" {...tooltipProps('Reload (⌘R)')} />
        <input aria-label="Address" />
        <button type="button" aria-label="Select mode" {...tooltipProps(pickTip)} />
      </div>
      <button type="button" aria-label="Outside" {...tooltipProps('Not in the row')} />
      {/* Stands in for the surface's call when an Esc a native page took lands. */}
      <button type="button" aria-label="Page Esc landed" onClick={tooltip.dismissHover} />
      <AppTooltipBubble tooltip={tooltip} />
    </div>
  )
}

const tip = (): HTMLElement | null => screen.queryByRole('tooltip')
const button = (name: string): HTMLElement => screen.getByRole('button', { name })
const focus = (element: HTMLElement): void => act(() => element.focus())
const domRect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

describe('useAppTooltip (#530 slice 2; ported from ToolbarTooltip)', () => {
  let portalRoot: HTMLElement

  beforeEach(() => {
    vi.useFakeTimers()
    routed.mockReset()
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })
  afterEach(() => {
    vi.useRealTimers()
    portalRoot.remove()
  })

  it('shows on keyboard focus at once, as one floating bubble in #portal-root', () => {
    render(<Harness />)
    focus(button('Reload'))
    const bubble = tip()
    expect(bubble).toHaveTextContent('Reload ⌘R')
    expect(portalRoot).toContainElement(bubble)
    expect(bubble).toHaveClass('erf-tooltip', 'erf-tooltip--floating')
    expect(bubble).toHaveAttribute('data-open')
  })

  it('draws each line of the text as its own line', () => {
    render(<Harness />)
    focus(button('Select mode'))
    expect(tip()?.querySelectorAll('.erf-tooltip__line')).toHaveLength(2)
  })

  it('takes the first Esc to hide a focus tooltip – focus stays, nothing routes – and lets the second Esc route', () => {
    render(<Harness />)
    focus(button('Reload'))
    fireEvent.keyDown(button('Reload'), { key: 'Escape' })
    expect(tip()).toBeNull()
    expect(button('Reload')).toHaveFocus()
    expect(routed).not.toHaveBeenCalled()
    fireEvent.keyDown(button('Reload'), { key: 'Escape' })
    expect(routed).toHaveBeenCalledOnce()
  })

  it('in Select mode (escRoutes) one Esc hides a focus tooltip and routes in the same press', () => {
    render(<Harness escRoutes />)
    focus(button('Reload'))
    fireEvent.keyDown(button('Reload'), { key: 'Escape' })
    expect(tip()).toBeNull()
    expect(routed).toHaveBeenCalledOnce()
    focus(button('Reload'))
    expect(tip()).toBeNull()
  })

  it('keeps a dismissed focus tooltip hidden until the control loses and regains focus', () => {
    render(<Harness />)
    focus(button('Select mode'))
    fireEvent.keyDown(button('Select mode'), { key: 'Escape' })
    focus(button('Select mode'))
    expect(tip()).toBeNull()
    focus(screen.getByRole('textbox', { name: 'Address' }))
    focus(button('Select mode'))
    expect(tip()).toHaveTextContent('Select mode ⌘E')
  })

  it('shows on hover after a delay; Esc routes and hides it, until the pointer leaves and re-enters', () => {
    render(<Harness />)
    const select = button('Select mode')
    fireEvent.pointerOver(select)
    expect(tip()).toBeNull()
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Select mode ⌘E')
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Address' }), { key: 'Escape' })
    expect(routed).toHaveBeenCalledOnce()
    expect(tip()).toBeNull()
    fireEvent.pointerOver(select)
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toBeNull()
    fireEvent.pointerOut(select, { relatedTarget: document.body })
    fireEvent.pointerOver(select)
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Select mode ⌘E')
    fireEvent.pointerOut(select, { relatedTarget: document.body })
    expect(tip()).toBeNull()
  })

  it('is hoverable: the pointer may move onto the bubble, and leaving the bubble hides it', () => {
    // jsdom has no PointerEvent, so fireEvent drops relatedTarget: build the event by hand.
    const pointerOut = (from: Element, to: Element): void =>
      act(() => {
        from.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: to }))
      })
    render(<Harness />)
    const select = button('Select mode')
    fireEvent.pointerOver(select)
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    const bubble = tip() as HTMLElement
    pointerOut(select, bubble)
    expect(tip()).toBe(bubble)
    pointerOut(bubble, select)
    expect(tip()).toBe(bubble)
    pointerOut(bubble, document.body)
    expect(tip()).toBeNull()
  })

  it('hides a hover tooltip when an Esc a native page took lands (dismissHover), but never a focus one', () => {
    render(<Harness />)
    fireEvent.pointerOver(button('Select mode'))
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    fireEvent.click(button('Page Esc landed'))
    expect(tip()).toBeNull()
    focus(button('Reload'))
    fireEvent.click(button('Page Esc landed'))
    expect(tip()).toHaveTextContent('Reload ⌘R')
  })

  it('follows a focused control whose text changes, and drops a hover tooltip whose control was pressed', async () => {
    const { rerender } = render(<Harness />)
    focus(button('Select mode'))
    rerender(<Harness pickTip={'Leave Select mode (⌘E)'} />)
    await act(async () => undefined)
    expect(tip()).toHaveTextContent('Leave Select mode ⌘E')
    focus(screen.getByRole('textbox', { name: 'Address' }))
    fireEvent.pointerOver(button('Select mode'))
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Leave Select mode')
    rerender(<Harness pickTip="Select mode (⌘E)" />)
    await act(async () => undefined)
    expect(tip()).toBeNull()
  })

  it('ignores controls outside its scope, and shows nothing while disabled', () => {
    const { rerender } = render(<Harness />)
    focus(button('Outside'))
    expect(tip()).toBeNull()
    focus(button('Reload'))
    rerender(<Harness enabled={false} />)
    expect(tip()).toBeNull()
    focus(button('Select mode'))
    expect(tip()).toBeNull()
  })

  it('lets focus win over a pending hover', () => {
    render(<Harness />)
    focus(button('Reload'))
    fireEvent.pointerOver(button('Select mode'))
    act(() => vi.advanceTimersByTime(APP_TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Reload ⌘R')
  })

  it('removes the bubble when the surface unmounts', () => {
    const { unmount } = render(<Harness />)
    focus(button('Reload'))
    expect(tip()).not.toBeNull()
    unmount()
    expect(portalRoot.childElementCount).toBe(0)
  })

  describe('placement', () => {
    it('opens above its button with fixed coordinates when there is room', () => {
      render(<Harness />)
      const reload = button('Reload')
      reload.getBoundingClientRect = () => domRect(300, 200, 28, 28)
      focus(reload)
      const bubble = tip() as HTMLElement
      expect(bubble).not.toHaveClass('erf-tooltip--below')
      // jsdom lays out nothing: the bubble measures 0 × 0, so it sits the gap above the button.
      expect(bubble.style.top).toBe(`${200 - TOOLTIP_GAP_PX}px`)
      expect(bubble.style.left).toBe('300px')
    })

    it('opens below a button at the window top edge', () => {
      render(<Harness />)
      const reload = button('Reload')
      reload.getBoundingClientRect = () => domRect(300, 0, 28, 28)
      focus(reload)
      expect(tip()).toHaveClass('erf-tooltip--below')
      expect(tip()?.style.top).toBe(`${28 + TOOLTIP_GAP_PX}px`)
    })

    it('never opens over a live native view; with neither side free it does not show and takes no Esc', () => {
      const { geometry, set } = fakeGeometry()
      set([
        ['preview-above', { left: 0, top: 0, width: 1024, height: 199 }],
        ['preview-below', { left: 0, top: 229, width: 1024, height: 500 }]
      ])
      render(<Harness geometry={geometry} />)
      const reload = button('Reload')
      reload.getBoundingClientRect = () => domRect(300, 200, 28, 28)
      focus(reload)
      expect(tip()).toBeNull()
      fireEvent.keyDown(reload, { key: 'Escape' })
      expect(routed).toHaveBeenCalledOnce()
    })

    it('measures again when a native view moves while it shows', () => {
      const { geometry, set } = fakeGeometry()
      render(<Harness geometry={geometry} />)
      const reload = button('Reload')
      reload.getBoundingClientRect = () => domRect(300, 200, 28, 28)
      focus(reload)
      expect(tip()).not.toHaveClass('erf-tooltip--below')
      act(() => set([['browser-page', { left: 0, top: 0, width: 1024, height: 199 }]]))
      expect(tip()).toHaveClass('erf-tooltip--below')
    })
  })

  it('draws a line\'s shortcut as a <kbd> chip with no brackets, and keeps the control\'s description (QG-9 D-b)', () => {
    function Row(): JSX.Element {
      const row = useRef<HTMLDivElement>(null)
      return (
        <>
          <div ref={row}>
            <button type="button" aria-label="Find in page" {...tooltipProps('Find in page (⌘F)')} />
          </div>
          <AppTooltip scope={row} />
        </>
      )
    }
    render(<Row />)
    focus(button('Find in page'))
    const bubble = screen.getByTestId(APP_TOOLTIP_TEST_ID)
    expect(bubble).toHaveTextContent(/^Find in page ⌘F$/)
    expect(bubble.querySelector('kbd')).toHaveTextContent(/^⌘F$/)
    expect(button('Find in page')).toHaveAccessibleName('Find in page')
  })

  it('draws alternative shortcuts as one <kbd> chip each, joined by "or" (Reload on Windows and Linux)', () => {
    function Row(): JSX.Element {
      const row = useRef<HTMLDivElement>(null)
      return (
        <>
          <div ref={row}>
            <button type="button" aria-label="Reload" {...tooltipProps('Reload (Ctrl+R or F5)')} />
          </div>
          <AppTooltip scope={row} />
        </>
      )
    }
    render(<Row />)
    focus(button('Reload'))
    const bubble = screen.getByTestId(APP_TOOLTIP_TEST_ID)
    expect(bubble).toHaveTextContent(/^Reload Ctrl\+R or F5$/)
    expect([...bubble.querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['Ctrl+R', 'F5'])
  })

  it('AppTooltip runs the hook and draws the bubble in one element', () => {
    function Row(): JSX.Element {
      const row = useRef<HTMLDivElement>(null)
      return (
        <>
          <div ref={row}>
            <button type="button" aria-label="Restart terminal" {...tooltipProps('Restart terminal')} />
          </div>
          <AppTooltip scope={row} />
        </>
      )
    }
    render(<Row />)
    focus(button('Restart terminal'))
    expect(screen.getByTestId(APP_TOOLTIP_TEST_ID)).toHaveTextContent('Restart terminal')
  })

  it('goes when its control leaves the screen, as after a press that shows another tab', () => {
    const resized: Array<() => void> = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized.push(callback) }
      observe(): void {}
      disconnect(): void {}
    })
    const fire = (): void => act(() => resized.forEach((callback) => callback()))
    render(<Harness />)
    const reload = button('Reload')
    const rects = vi.spyOn(reload, 'getClientRects').mockReturnValue([domRect(0, 0, 10, 10)] as unknown as DOMRectList)
    focus(reload)
    fire()
    expect(tip(), 'a control that is still there keeps it').not.toBeNull()
    rects.mockReturnValue([] as unknown as DOMRectList)
    fire()
    expect(tip()).toBeNull()
    vi.unstubAllGlobals()
  })
})
