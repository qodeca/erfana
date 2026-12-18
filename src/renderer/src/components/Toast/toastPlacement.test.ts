// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { TOAST_MIN_GAP_PX, toastRoute } from './toastPlacement'

const STACK = { left: 16, top: 660, width: 300, height: 100 }

describe('toastRoute (#530 slice 12, QG M2)', () => {
  it('draws in the DOM when the stack crosses no page', () => {
    expect(toastRoute(STACK, [], true)).toBe('dom')
    expect(toastRoute(STACK, [{ left: 400, top: 0, width: 400, height: 800 }], true)).toBe('dom')
  })

  it('draws in the layer when the stack crosses a page and the layer is ready', () => {
    expect(toastRoute(STACK, [{ left: 0, top: 600, width: 520, height: 200 }], true)).toBe('layer')
  })

  it('occludes (never moves) when the stack crosses a page and there is no layer', () => {
    expect(toastRoute(STACK, [{ left: 0, top: 600, width: 520, height: 200 }], false)).toBe('occluded')
  })

  it('counts a near miss within the gap as crossing, and a view with no area as none', () => {
    const near = { left: STACK.left + STACK.width + TOAST_MIN_GAP_PX - 1, top: 0, width: 100, height: 800 }
    expect(toastRoute(STACK, [near], false)).toBe('occluded')
    expect(toastRoute(STACK, [{ left: 0, top: 0, width: 0, height: 800 }], false)).toBe('dom')
  })

  it('treats an empty stack as covering nothing', () => {
    expect(toastRoute({ ...STACK, width: 0, height: 0 }, [{ left: 0, top: 0, width: 2000, height: 2000 }], false)).toBe('dom')
  })
})
