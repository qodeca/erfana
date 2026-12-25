// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The "…" bubble's place and the menu it opens (#530 M33): `bubble(avoid)` is
 * pure – the render that draws it writes nothing – and a menu opened by key
 * goes under the bubble as the layer last drew it, off the comment icons it
 * told after its commit (`avoidIcons`).
 */
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACTION_BUBBLE_GAP_PX as GAP, ACTION_BUBBLE_SIZE_PX as SIZE } from '../../../../../shared/comments/overlayCore/actionBubble'
import { useSelectChoice, type SelectChoiceSource } from './useSelectChoice'

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

/** The icon at the bubble's first corner (top-right of a 100,100 200×50 element). */
const ICON = { left: 302, top: 74, width: 24, height: 24 }

afterEach(() => {
  document.body.innerHTML = ''
})

function setup() {
  const scroller = document.createElement('div')
  scroller.getBoundingClientRect = () => rect(0, 0, 800, 600)
  const target = document.createElement('p')
  target.getBoundingClientRect = () => rect(100, 100, 200, 50)
  document.body.append(scroller, target)
  const onMenu = vi.fn<SelectChoiceSource['onMenu']>()
  const source = { current: { scroller, selectionRect: () => null, selectionTarget: () => null, onSelectionAt: () => false, onMenu } }
  const pick = { current: target as HTMLElement | null }
  const { result } = renderHook(() => useSelectChoice(source, () => undefined, pick))
  act(() => void result.current.chooseElement(target))
  return { result, onMenu }
}

describe('useSelectChoice – the bubble and its menu (#530 M33)', () => {
  it('bubble(avoid) places off the icons it is given and remembers nothing: a later call without them takes the first corner', () => {
    const { result } = setup()
    expect(result.current.bubble([ICON])).toEqual({ left: 300 + GAP, top: 150 + GAP, width: SIZE, height: SIZE })
    expect(result.current.bubble()).toEqual({ left: 300 + GAP, top: 100 - GAP - SIZE, width: SIZE, height: SIZE })
  })

  it('a menu opened by key goes under the bubble as drawn: off the icons the layer told after its commit', () => {
    const { result, onMenu } = setup()
    // Only computed during the render: not taken for the menu's place.
    result.current.bubble([ICON])
    act(() => void result.current.key('menu', null, false))
    expect(onMenu).toHaveBeenLastCalledWith(expect.anything(), { x: Math.round(300 + GAP), y: Math.round(100 - GAP) }, false, undefined)
    act(() => result.current.avoidIcons([ICON]))
    act(() => void result.current.key('menu', null, false))
    expect(onMenu).toHaveBeenLastCalledWith(expect.anything(), { x: Math.round(300 + GAP), y: Math.round(150 + GAP + SIZE) }, false, undefined)
  })
})
