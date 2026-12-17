// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { placeAppTooltip, TOOLTIP_EDGE_MARGIN_PX, TOOLTIP_GAP_PX, type TooltipPlacementInput } from './tooltipPlacement'

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })
const viewport = { width: 1200, height: 800 }
const bubble = { width: 160, height: 24 }

function input(overrides: Partial<TooltipPlacementInput>): TooltipPlacementInput {
  return { trigger: box(300, 200, 28, 28), bubble, viewport, avoid: [], ...overrides }
}

describe('placeAppTooltip (design § Tooltips and button text)', () => {
  it('opens above the trigger, start edges aligned', () => {
    expect(placeAppTooltip(input({}))).toEqual({ side: 'above', left: 300, top: 200 - TOOLTIP_GAP_PX - 24 })
  })

  it('opens below when the trigger sits at the top edge of the window', () => {
    expect(placeAppTooltip(input({ trigger: box(300, 10, 28, 28) }))).toEqual({
      side: 'below',
      left: 300,
      top: 10 + 28 + TOOLTIP_GAP_PX
    })
  })

  it('opens above exactly when it just fits under the window top', () => {
    const top = TOOLTIP_GAP_PX + 24
    expect(placeAppTooltip(input({ trigger: box(300, top, 28, 28) }))?.side).toBe('above')
    expect(placeAppTooltip(input({ trigger: box(300, top - 1, 28, 28) }))?.side).toBe('below')
  })

  it('never sits over a live native view: above blocked by a page → below', () => {
    // A terminal toolbar right under a live browser page.
    const page = box(0, 40, 1200, 158)
    expect(placeAppTooltip(input({ avoid: [page] }))?.side).toBe('below')
  })

  it('opens above over Erfana’s own chrome when below is the live page (browser row 2)', () => {
    const page = box(0, 230, 1200, 570)
    expect(placeAppTooltip(input({ avoid: [page] }))?.side).toBe('above')
  })

  it('is not shown when both sides would sit over a native view', () => {
    const above = box(0, 0, 1200, 199)
    const below = box(0, 229, 1200, 571)
    expect(placeAppTooltip(input({ avoid: [above, below] }))).toBeNull()
  })

  it('is not shown when above leaves the window and below is the page', () => {
    const page = box(0, 40, 1200, 760)
    expect(placeAppTooltip(input({ trigger: box(300, 8, 28, 28), avoid: [page] }))).toBeNull()
  })

  it('slides inward at the right edge and stays off the left edge', () => {
    expect(placeAppTooltip(input({ trigger: box(1180, 200, 16, 16) }))?.left).toBe(1200 - 160 - TOOLTIP_EDGE_MARGIN_PX)
    expect(placeAppTooltip(input({ trigger: box(0, 200, 16, 16) }))?.left).toBe(TOOLTIP_EDGE_MARGIN_PX)
  })

  it('checks the slid-in box, not the trigger column, against native views', () => {
    // The trigger is clear of the page, but the slid-in bubble would reach into it.
    const page = box(1000, 0, 200, 800)
    expect(placeAppTooltip(input({ trigger: box(1180, 200, 16, 16), avoid: [page] }))).toBeNull()
  })

  it('may sit flush against a page edge', () => {
    const page = box(0, 0, 1200, 200 - TOOLTIP_GAP_PX - 24)
    expect(placeAppTooltip(input({ avoid: [page] }))?.side).toBe('above')
  })
})
