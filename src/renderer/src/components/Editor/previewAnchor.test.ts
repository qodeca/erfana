// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANCHOR_WAIT_MS, anchorIdOf, jumpToAnchor, jumpWhenReady } from './previewAnchor'

const scrolled: Element[] = []
const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')

beforeEach(() => {
  scrolled.length = 0
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this)
  })
})

afterEach(() => {
  if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original)
  else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  document.body.innerHTML = ''
})

const addPreview = (id: string): HTMLElement => {
  const preview = document.createElement('div')
  const heading = document.createElement('h2')
  heading.id = id
  preview.append(heading)
  document.body.append(preview)
  return preview
}

describe('anchorIdOf', () => {
  it.each([
    ['#the-end', 'the-end'],
    ['#%C3%A9t%C3%A9', 'été'],
    ['#100%', '100%'],
    ['#', '']
  ])('reads %s as "%s"', (href, id) => {
    expect(anchorIdOf(href)).toBe(id)
  })
})

describe('jumpToAnchor', () => {
  it('moves the heading of this preview when another open file has the same heading', () => {
    const first = addPreview('links')
    const second = addPreview('links')

    expect(jumpToAnchor(first, 'links')).toBe(true)
    expect(jumpToAnchor(second, 'links')).toBe(true)

    // toBe: toEqual calls two headings with the same text equal
    expect(scrolled[0]).toBe(first.firstElementChild)
    expect(scrolled[1]).toBe(second.firstElementChild)
  })

  it('does not jump to an element of the app outside the preview', () => {
    const preview = addPreview('intro')
    const root = document.createElement('div')
    root.id = 'root'
    document.body.append(root)

    expect(jumpToAnchor(preview, 'root')).toBe(false)
    expect(scrolled).toEqual([])
  })

  it.each(['1st-step', 'a.b', '100%'])('finds the id "%s", which is no plain CSS name', (id) => {
    expect(jumpToAnchor(addPreview(id), id)).toBe(true)
  })

  it('does nothing without a preview or an id', () => {
    expect(jumpToAnchor(null, 'links')).toBe(false)
    expect(jumpToAnchor(addPreview('links'), '')).toBe(false)
    expect(scrolled).toEqual([])
  })
})

describe('jumpWhenReady', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const drawHeading = async (preview: HTMLElement, id: string): Promise<void> => {
    const heading = document.createElement('h2')
    heading.id = id
    preview.append(heading)
    await vi.advanceTimersByTimeAsync(0)
  }

  it('jumps at once to a heading that is there', () => {
    const onSettled = vi.fn()
    jumpWhenReady(addPreview('part'), 'part', onSettled)

    expect(scrolled).toHaveLength(1)
    expect(onSettled.mock.calls).toEqual([[true]])
  })

  it('jumps one time when the heading comes later', async () => {
    const preview = addPreview('intro')
    const onSettled = vi.fn()
    jumpWhenReady(preview, 'part', onSettled)
    expect(onSettled).not.toHaveBeenCalled()

    await drawHeading(preview, 'part')
    await drawHeading(preview, 'more')
    await vi.advanceTimersByTimeAsync(ANCHOR_WAIT_MS * 2)

    expect(scrolled).toEqual([preview.querySelector('#part')])
    expect(onSettled.mock.calls).toEqual([[true]])
  })

  it('gives up after the wait and does not jump any more', async () => {
    const preview = addPreview('intro')
    const onSettled = vi.fn()
    jumpWhenReady(preview, 'part', onSettled)

    await vi.advanceTimersByTimeAsync(ANCHOR_WAIT_MS)
    await drawHeading(preview, 'part')

    expect(onSettled.mock.calls).toEqual([[false]])
    expect(scrolled).toEqual([])
  })

  it('stops the wait without an answer', async () => {
    const preview = addPreview('intro')
    const onSettled = vi.fn()
    jumpWhenReady(preview, 'part', onSettled)()

    await drawHeading(preview, 'part')
    await vi.advanceTimersByTimeAsync(ANCHOR_WAIT_MS)

    expect(onSettled).not.toHaveBeenCalled()
    expect(scrolled).toEqual([])
  })
})
