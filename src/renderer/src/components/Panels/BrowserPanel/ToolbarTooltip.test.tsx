// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useMemo, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  TOOLTIP_HOVER_DELAY_MS,
  TOOLTIP_MIN_WIDTH_PX,
  ToolbarTooltipBubble,
  placeTooltip,
  tooltipOnly,
  tooltipProps,
  useToolbarTooltip
} from './ToolbarTooltip'

const routed = vi.fn()

/** Two toolbar rows in a panel root whose own Esc handler stands in for `useBrowserKeys`' routing. */
function Harness({
  enabled = true,
  escRoutes = false,
  pickTip = 'Pick element (⌘E)\nMenus stay open while picking – click to pick'
}: {
  enabled?: boolean
  escRoutes?: boolean
  pickTip?: string
}): JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLDivElement>(null)
  const band = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => [nav, band], [])
  const tooltip = useToolbarTooltip({ rows, band, scope: root, enabled, escRoutes })
  return (
    <div
      ref={root}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.defaultPrevented) routed()
      }}
    >
      <div ref={nav}>
        <button type="button" aria-label="Reload" {...tooltipProps('Reload (⌘R)')} />
        <input aria-label="Address" />
      </div>
      <div ref={band}>
        <button type="button" aria-label="Pick element" {...tooltipProps(pickTip)} />
        <ToolbarTooltipBubble view={tooltip.view} />
      </div>
      <button type="button" aria-label="Outside" {...tooltipProps('Not a toolbar control')} />
      {/* Stands in for the panel's call when an Esc the page took ends pick mode. */}
      <button type="button" aria-label="Page Esc landed" onClick={tooltip.dismissHover} />
    </div>
  )
}

const tip = () => screen.queryByRole('tooltip')
const button = (name: string) => screen.getByRole('button', { name })
const focus = (element: HTMLElement): void => act(() => element.focus())

describe('useToolbarTooltip (025-AC-065, design R2-H5, R4-M3)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    routed.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows on keyboard focus at once, inside the pick row band; describes the control either way', () => {
    render(<Harness />)
    expect(button('Reload')).toHaveAccessibleDescription('Reload (⌘R)')
    expect(button('Pick element')).toHaveAccessibleDescription('Pick element (⌘E) – Menus stay open while picking – click to pick')
    focus(button('Reload'))
    expect(tip()).toHaveTextContent('Reload (⌘R)')
    expect(button('Pick element').parentElement).toContainElement(tip())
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
    expect(tip()).toBeNull()
  })

  it('QG-4b M12: in Select mode one Esc hides a focus tooltip and routes in the same press', () => {
    render(<Harness escRoutes />)
    focus(button('Reload'))
    expect(tip()).toHaveTextContent('Reload (⌘R)')
    fireEvent.keyDown(button('Reload'), { key: 'Escape' })
    expect(tip()).toBeNull()
    expect(routed).toHaveBeenCalledOnce()
    // It stays hidden while the control keeps focus, as after a consumed Esc.
    focus(button('Reload'))
    expect(tip()).toBeNull()
  })

  it('keeps a dismissed focus tooltip hidden until the control loses and regains focus', () => {
    render(<Harness />)
    focus(button('Pick element'))
    fireEvent.keyDown(button('Pick element'), { key: 'Escape' })
    focus(button('Pick element'))
    expect(tip()).toBeNull()
    focus(screen.getByRole('textbox', { name: 'Address' }))
    focus(button('Pick element'))
    expect(tip()).toHaveTextContent('Pick element (⌘E)')
    // Its two lines are two parts of one line in the band.
    expect(tip()?.children).toHaveLength(2)
  })

  it('shows on hover after a delay; Esc routes and hides it in the same press, until the pointer leaves and re-enters', () => {
    render(<Harness />)
    const pick = button('Pick element')
    fireEvent.pointerOver(pick)
    expect(tip()).toBeNull()
    act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Pick element (⌘E)')
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Address' }), { key: 'Escape' })
    expect(routed).toHaveBeenCalledOnce()
    expect(tip()).toBeNull()
    fireEvent.pointerOver(pick)
    act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toBeNull()
    fireEvent.pointerOut(pick, { relatedTarget: document.body })
    fireEvent.pointerOver(pick)
    act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Pick element (⌘E)')
    fireEvent.pointerOut(pick, { relatedTarget: document.body })
    expect(tip()).toBeNull()
  })

  it('hides a hover tooltip when an Esc the page took lands (dismissHover), but never a focus one', () => {
    render(<Harness />)
    fireEvent.pointerOver(button('Pick element'))
    act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
    fireEvent.click(button('Page Esc landed'))
    expect(tip()).toBeNull()
    focus(button('Reload'))
    fireEvent.click(button('Page Esc landed'))
    expect(tip()).toHaveTextContent('Reload (⌘R)')
  })

  it('follows a focused control whose text changes, and drops a hover tooltip whose control was pressed', async () => {
    const { rerender } = render(<Harness />)
    focus(button('Pick element'))
    rerender(<Harness pickTip={'Stop picking\n⌘E starts picking, then picks what is under the mouse'} />)
    await act(async () => undefined)
    expect(tip()).toHaveTextContent('Stop picking')
    focus(screen.getByRole('textbox', { name: 'Address' }))
    fireEvent.pointerOver(button('Pick element'))
    act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Stop picking')
    rerender(<Harness pickTip="Pick element (⌘E)" />)
    await act(async () => undefined)
    expect(tip()).toBeNull()
  })

  it('ignores controls outside the toolbar rows, and shows nothing while disabled', () => {
    const { rerender } = render(<Harness />)
    focus(button('Outside'))
    expect(tip()).toBeNull()
    focus(button('Reload'))
    rerender(<Harness enabled={false} />)
    expect(tip()).toBeNull()
    focus(button('Pick element'))
    expect(tip()).toBeNull()
  })

  const box = (left: number, width: number): DOMRect =>
    ({ left, right: left + width, width, top: 0, bottom: 28, height: 28, x: left, y: 0, toJSON: () => ({}) }) as DOMRect

  it('takes no Esc for a focus tooltip that has no room to show: that Esc routes at once (OD-16)', () => {
    render(<Harness />)
    const pick = button('Pick element')
    ;(pick.parentElement as HTMLElement).getBoundingClientRect = () => box(0, 40)
    pick.getBoundingClientRect = () => box(0, 10)
    focus(pick)
    expect(tip()).toBeNull()
    fireEvent.keyDown(pick, { key: 'Escape' })
    expect(routed).toHaveBeenCalledOnce()
  })

  it('measures its place again when the band changes size while it shows', () => {
    const observers: Array<() => void> = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observers.push(callback)
        }
        observe(): void {}
        disconnect(): void {}
      }
    )
    try {
      render(<Harness />)
      const pick = button('Pick element')
      const band = pick.parentElement as HTMLElement
      band.getBoundingClientRect = () => box(0, 600)
      pick.getBoundingClientRect = () => box(0, 100)
      focus(pick)
      const before = tip()?.style.width
      expect(before).not.toBe('')
      band.getBoundingClientRect = () => box(0, 400)
      act(() => observers.at(-1)?.())
      expect(tip()?.style.width).not.toBe(before)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('lets focus win over a pending hover', () => {
    render(<Harness />)
    focus(button('Reload'))
    fireEvent.pointerOver(button('Pick element'))
    act(() => vi.advanceTimersByTime(TOOLTIP_HOVER_DELAY_MS))
    expect(tip()).toHaveTextContent('Reload (⌘R)')
  })
})

describe('placeTooltip', () => {
  function rect(left: number, width: number): DOMRect {
    return { left, right: left + width, width, top: 0, bottom: 28, height: 28, x: left, y: 0, toJSON: () => ({}) } as DOMRect
  }
  function Band({ stale = false }: { stale?: boolean }): JSX.Element {
    return (
      <div data-testid="band" style={{ paddingRight: '12px' }}>
        <button type="button" className="erf-brw-pickbtn" aria-label="Select mode" />
        {/* A leftover of the old status slot must not move the bubble any more (#508). */}
        {stale && <span className="erf-brw-notice">Sent</span>}
        <button type="button" aria-label="Width" />
      </div>
    )
  }

  it('starts after the Select mode toggle and ends before a focused pick-row control', () => {
    render(<Band />)
    const band = screen.getByTestId('band')
    band.getBoundingClientRect = () => rect(100, 600)
    button('Select mode').getBoundingClientRect = () => rect(112, 28)
    const width = button('Width')
    width.getBoundingClientRect = () => rect(600, 80)
    expect(placeTooltip(band, width)).toEqual({ left: 44, width: 452 })
  })

  it('#508 no longer looks for the send notice or the banner: only the toggle anchors the bubble', () => {
    render(<Band stale />)
    const band = screen.getByTestId('band')
    band.getBoundingClientRect = () => rect(0, 600)
    button('Select mode').getBoundingClientRect = () => rect(12, 28)
    ;(band.querySelector('.erf-brw-notice') as HTMLElement).getBoundingClientRect = () => rect(40, 300)
    const outside = document.createElement('button')
    expect(placeTooltip(band, outside)).toEqual({ left: 44, width: 544 })
  })

  it('runs to the band end, inside its padding, for a navigation-row control', () => {
    render(<Band />)
    const band = screen.getByTestId('band')
    band.getBoundingClientRect = () => rect(0, 600)
    button('Select mode').getBoundingClientRect = () => rect(12, 28)
    const outside = document.createElement('button')
    expect(placeTooltip(band, outside)).toEqual({ left: 44, width: 544 })
  })

  it('starts after the control itself when it sits before the start (the toggle)', () => {
    render(<Band />)
    const band = screen.getByTestId('band')
    band.getBoundingClientRect = () => rect(0, 600)
    const toggle = button('Select mode')
    toggle.getBoundingClientRect = () => rect(12, 100)
    expect(placeTooltip(band, toggle)).toEqual({ left: 116, width: 472 })
  })

  it('end-aligns before the trigger in the status bar: it grows from the trigger towards the start', () => {
    render(
      <div data-testid="bar" style={{ paddingRight: '12px' }}>
        <span>Select · Esc</span>
        <button type="button" aria-label="Pop-up blocked – go to the pop-up row" />
      </div>
    )
    const bar = screen.getByTestId('bar')
    bar.getBoundingClientRect = () => rect(0, 400)
    const popup = button('Pop-up blocked – go to the pop-up row')
    popup.getBoundingClientRect = () => rect(360, 24)
    expect(placeTooltip(bar, popup, 'end')).toEqual({ left: 4, width: 352, right: 44 })
  })

  it('does not show without room, and is unconstrained when the band is not laid out', () => {
    render(<Band />)
    const band = screen.getByTestId('band')
    expect(placeTooltip(band, button('Width'))).toEqual({ left: 0, width: null })
    band.getBoundingClientRect = () => rect(0, 300)
    button('Select mode').getBoundingClientRect = () => rect(0, 28)
    const width = button('Width')
    width.getBoundingClientRect = () => rect(32 + TOOLTIP_MIN_WIDTH_PX - 1, 40)
    expect(placeTooltip(band, width)).toBeNull()
  })
})

describe('ToolbarTooltipBubble and tooltipOnly', () => {
  it('draws an end-aligned bubble from its right edge, as wide as its words up to the room', () => {
    render(<ToolbarTooltipBubble view={{ lines: ['Pop-up blocked – go to the pop-up row'], placement: { left: 4, width: 352, right: 44 } }} />)
    const bubble = screen.getByRole('tooltip')
    expect(bubble.style.right).toBe('44px')
    expect(bubble.style.maxWidth).toBe('352px')
    expect(bubble.style.left).toBe('')
  })

  it('gives a control a tooltip that adds no description when the tooltip repeats its name', () => {
    expect(tooltipOnly('Pop-up blocked – go to the pop-up row')).toEqual({ 'data-tip': 'Pop-up blocked – go to the pop-up row' })
    render(<button type="button" aria-label="Pop-up blocked – go to the pop-up row" {...tooltipOnly('Pop-up blocked – go to the pop-up row')} />)
    expect(screen.getByRole('button')).not.toHaveAccessibleDescription()
  })
})
