// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * OverPage (engine plan A7): on the `<webview>` engine a panel surface is drawn in `#portal-root`, in a fixed
 * frame laid on its old containing block, so it paints above the body-level page host; on the native engine it
 * stays in place.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect, useRef } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { OverPage } from './OverPage'

let portalRoot: HTMLElement
let markerRect = { left: 40, top: 120, width: 300, height: 0 }
let laidOut = true
let frames: FrameRequestCallback[] = []

beforeEach(() => {
  portalRoot = document.createElement('div')
  portalRoot.id = 'portal-root'
  document.body.appendChild(portalRoot)
  frames = []
  markerRect = { left: 40, top: 120, width: 300, height: 0 }
  laidOut = true
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb)
    return frames.length
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined)
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (laidOut ? [{}] : []) as unknown as DOMRectList
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ ...markerRect, right: markerRect.left + markerRect.width, bottom: markerRect.top + markerRect.height, x: markerRect.left, y: markerRect.top, toJSON: () => markerRect }) as DOMRect)
})

afterEach(() => {
  cleanup()
  portalRoot.remove()
  vi.restoreAllMocks()
})

/** Runs the frames queued so far (the follow loop queues the next one). */
function nextFrame(): void {
  const due = frames
  frames = []
  act(() => due.forEach((cb) => cb(0)))
}

const frameOf = (): HTMLElement => screen.getByText('bar').parentElement as HTMLElement

describe('OverPage (engine plan A7)', () => {
  it('leaves the surface in place on the native-view engine: no portal, no marker', () => {
    const { container } = render(
      <div className="host">
        <OverPage tabId="t" pageInDom={() => false}>
          <span>bar</span>
        </OverPage>
      </div>
    )
    expect(screen.getByText('bar').parentElement).toBe(container.querySelector('.host'))
    expect(portalRoot.childElementCount).toBe(0)
    expect(container.querySelector('.erf-brw-over-page__marker')).toBeNull()
  })

  it('on the <webview> engine draws the surface in #portal-root, in a frame laid on its old containing block', () => {
    const { container } = render(
      <div className="host">
        <OverPage tabId="t" pageInDom={() => true} frameClassName="erf-brw-find--over">
          <span>bar</span>
        </OverPage>
      </div>
    )
    expect(container.querySelector('.host > .erf-brw-over-page__marker')).not.toBeNull()
    const frame = frameOf()
    expect(portalRoot.contains(frame)).toBe(true)
    expect(frame.className).toBe('erf-brw-over-page erf-brw-find--over')
    expect(frame.style.left).toBe('40px')
    expect(frame.style.top).toBe('120px')
    expect(frame.style.width).toBe('300px')
    expect(frame.style.visibility).toBe('')
  })

  it('follows the block when it moves (a sash drag), frame by frame', () => {
    render(
      <OverPage tabId="t" pageInDom={() => true}>
        <span>bar</span>
      </OverPage>
    )
    markerRect = { left: 90, top: 130, width: 260, height: 0 }
    nextFrame()
    expect(frameOf().style.left).toBe('90px')
    expect(frameOf().style.top).toBe('130px')
    expect(frameOf().style.width).toBe('260px')
  })

  it('hides the frame while the block has no layout box (a hidden tab), and shows it again', () => {
    laidOut = false
    render(
      <OverPage tabId="t" pageInDom={() => true}>
        <span>bar</span>
      </OverPage>
    )
    expect(frameOf().style.visibility).toBe('hidden')
    laidOut = true
    nextFrame()
    expect(frameOf().style.visibility).toBe('')
    expect(frameOf().style.left).toBe('40px')
  })

  it('lets a surface take focus as it mounts: the frame is not hidden before its first measure', () => {
    laidOut = false
    const Focused = (): JSX.Element => {
      const ref = useRef<HTMLInputElement>(null)
      useEffect(() => ref.current?.focus(), [])
      return <input ref={ref} aria-label="field" />
    }
    // jsdom does not refuse focus on a hidden element: record what the frame looked like at the focus call.
    let styleAtFocus: string | null = null
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) {
      styleAtFocus = (this.parentElement as HTMLElement).getAttribute('style')
    })
    render(
      <OverPage tabId="t" pageInDom={() => true}>
        <Focused />
      </OverPage>
    )
    expect(styleAtFocus ?? '').not.toContain('hidden')
  })

  it('stops following once unmounted', () => {
    const { unmount } = render(
      <OverPage tabId="t" pageInDom={() => true}>
        <span>bar</span>
      </OverPage>
    )
    unmount()
    expect(window.cancelAnimationFrame).toHaveBeenCalled()
    expect(portalRoot.childElementCount).toBe(0)
  })
})
