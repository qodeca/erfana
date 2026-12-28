// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { StrictMode, useRef } from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HEADING_JUMP_TTL_MS, answerHeadingJumps, requestHeadingJump, useHeadingJumps } from './headingJumps'
import { ANCHOR_WAIT_MS } from './previewAnchor'
import { logger } from '../../utils/logger'
import { stablePathDigest } from '../../utils/fileUtils'

const stops: Array<() => void> = []
const answer = (filePath: string): ReturnType<typeof vi.fn> => {
  const jump = vi.fn()
  stops.push(answerHeadingJumps(filePath, jump))
  return jump
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
})

describe('heading jumps between files', () => {
  it('reaches the preview of the file that is asked for, and no other one', () => {
    const source = answer('/p/guide.md')
    const target = answer('/p/second.md')

    requestHeadingJump('/p/second.md', 'part')

    expect(target.mock.calls).toEqual([['part']])
    expect(source).not.toHaveBeenCalled()
  })

  it('waits for a file that is still opening, and is used one time', () => {
    requestHeadingJump('/p/second.md', 'part')

    expect(answer('/p/second.md').mock.calls).toEqual([['part']])
    stops.pop()?.()
    expect(answer('/p/second.md')).not.toHaveBeenCalled()
  })

  it('drops a request that nobody took in time', () => {
    requestHeadingJump('/p/second.md', 'part')
    vi.advanceTimersByTime(HEADING_JUMP_TTL_MS + 1)

    expect(answer('/p/second.md')).not.toHaveBeenCalled()
  })

  it('keeps only the last request', () => {
    requestHeadingJump('/p/second.md', 'part')
    answer('/p/third.md')
    requestHeadingJump('/p/third.md', 'other')

    expect(answer('/p/second.md')).not.toHaveBeenCalled()
  })

  it('leaves a newer preview of the same file connected when the old one stops', () => {
    const stopOld = answerHeadingJumps('/p/second.md', vi.fn())
    const current = answer('/p/second.md')
    stopOld()

    requestHeadingJump('/p/second.md', 'part')

    expect(current).toHaveBeenCalledOnce()
  })
})

describe('useHeadingJumps', () => {
  const scroll = vi.fn()
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  beforeEach(() => {
    scroll.mockClear()
    Element.prototype.scrollIntoView = scroll
  })
  afterEach(() => {
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original)
    else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })

  function Preview({ heading, onJumped }: { heading?: string; onJumped?: () => void }): JSX.Element {
    const ref = useRef<HTMLDivElement>(null)
    useHeadingJumps('/p/second.md', ref, onJumped)
    return <div ref={ref}>{heading && <h2 id={heading}>Part</h2>}</div>
  }

  it('jumps when the file draws its heading after it opened, also in StrictMode', async () => {
    requestHeadingJump('/p/second.md', 'part')
    const { rerender } = render(<StrictMode><Preview /></StrictMode>)
    expect(scroll).not.toHaveBeenCalled()

    rerender(<StrictMode><Preview heading="part" /></StrictMode>)
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(scroll).toHaveBeenCalledOnce()
  })

  it('says that it jumped only once the heading is found, never for one that does not exist', async () => {
    const onJumped = vi.fn()
    const { rerender } = render(<Preview onJumped={onJumped} />)
    requestHeadingJump('/p/second.md', 'missing')
    await act(() => vi.advanceTimersByTimeAsync(ANCHOR_WAIT_MS))
    expect(onJumped).not.toHaveBeenCalled()

    requestHeadingJump('/p/second.md', 'part')
    expect(onJumped).not.toHaveBeenCalled()
    rerender(<Preview heading="part" onJumped={onJumped} />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(onJumped).toHaveBeenCalledOnce()
  })

  it('logs a heading it cannot find as a digest: the words are from the document', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    render(<Preview />)
    requestHeadingJump('/p/second.md', 'salary-of-a-person')
    await act(() => vi.advanceTimersByTimeAsync(ANCHOR_WAIT_MS))
    expect(warn).toHaveBeenCalledExactlyOnceWith('Anchor not found after timeout', { anchorDigest: stablePathDigest('salary-of-a-person') })
    warn.mockRestore()
  })

  it('does nothing after the preview is closed', async () => {
    const { unmount } = render(<Preview heading="part" />)
    unmount()

    requestHeadingJump('/p/second.md', 'part')
    await act(() => vi.advanceTimersByTimeAsync(ANCHOR_WAIT_MS))

    expect(scroll).not.toHaveBeenCalled()
  })
})
