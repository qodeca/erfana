// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Select-mode label's fit on a surface Erfana draws (#530 "The violet
 * label", QG F14): the room is the container less the label's gutter and
 * padding, and the first form that fits it is drawn.
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SELECT_LABEL_GUTTER_PROPERTY, selectLabelRoom, useSelectLabelFit } from './useSelectLabelFit'

const FORMS = ['Select mode · Paragraph, line 3 · Esc to leave', 'Select · Paragraph, line 3 · Esc to leave']
/** The fallback measure without a canvas: one font size (10px here) per character. */
const CHAR_PX = 10

let container: HTMLDivElement
let label: HTMLDivElement
let containerWidth = 0
let resize: (() => void) | null = null

beforeEach(() => {
  container = document.createElement('div')
  label = document.createElement('div')
  label.style.fontSize = `${CHAR_PX}px`
  label.style.paddingLeft = '8px'
  label.style.paddingRight = '8px'
  label.style.setProperty(SELECT_LABEL_GUTTER_PROPERTY, '16px')
  container.append(label)
  document.body.append(container)
  containerWidth = 0
  vi.spyOn(container, 'clientWidth', 'get').mockImplementation(() => containerWidth)
  // jsdom has no canvas: the hook falls back to the per-character measure.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe(): void {}
      disconnect(): void {
        resize = null
      }
    }
  )
})

afterEach(() => {
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('selectLabelRoom', () => {
  it('is the container width less the gutter, the padding and a pixel kept free', () => {
    containerWidth = 500
    expect(selectLabelRoom(label)).toBe(500 - 16 - 16 - 1)
  })

  it('is null before layout (no width) and with no container', () => {
    expect(selectLabelRoom(label)).toBeNull()
    expect(selectLabelRoom(document.createElement('div'))).toBeNull()
  })
})

describe('useSelectLabelFit', () => {
  const longest = FORMS[0].length * CHAR_PX
  const shortest = FORMS[1].length * CHAR_PX
  const roomFor = (text: number): number => text + 16 + 16 + 1

  it('draws the longest form while the label has no element or no width yet', () => {
    expect(renderHook(() => useSelectLabelFit(FORMS, null)).result.current).toBe(FORMS[0])
    expect(renderHook(() => useSelectLabelFit(FORMS, label)).result.current).toBe(FORMS[0])
  })

  it('draws the first form that fits the room, and the shortest when none does', () => {
    containerWidth = roomFor(longest)
    expect(renderHook(() => useSelectLabelFit(FORMS, label)).result.current).toBe(FORMS[0])
    containerWidth = roomFor(longest) - 1
    expect(renderHook(() => useSelectLabelFit(FORMS, label)).result.current).toBe(FORMS[1])
    containerWidth = roomFor(shortest) - 1
    expect(renderHook(() => useSelectLabelFit(FORMS, label)).result.current).toBe(FORMS[1])
  })

  it('measures again when the container is resized', () => {
    containerWidth = roomFor(longest)
    const { result } = renderHook(() => useSelectLabelFit(FORMS, label))
    expect(result.current).toBe(FORMS[0])
    containerWidth = roomFor(shortest)
    act(() => resize?.())
    expect(result.current).toBe(FORMS[1])
  })

  it('no forms (a dialog): no label', () => {
    containerWidth = 1_000
    expect(renderHook(() => useSelectLabelFit([], label)).result.current).toBeNull()
  })

  it('a new list with the same words measures nothing new', () => {
    containerWidth = 1_000
    const { result, rerender } = renderHook(({ forms }) => useSelectLabelFit(forms, label), { initialProps: { forms: [...FORMS] } })
    const first = result.current
    rerender({ forms: [...FORMS] })
    expect(result.current).toBe(first)
  })
})
