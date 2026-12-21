// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { watchErfanaDrags } from './pageHostDrags'

describe('watchErfanaDrags (engine plan A10)', () => {
  let doc: Document
  let seen: boolean[]
  let source: HTMLElement
  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('drags')
    seen = []
    source = doc.createElement('div')
    doc.body.appendChild(source)
    watchErfanaDrags(doc, (through) => seen.push(through))
  })
  afterEach(() => {
    source.remove()
  })
  const fire = (type: string, target: EventTarget = source): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }

  it('lets the pointer through from a press in the window until its release', () => {
    fire('pointerdown')
    expect(seen).toEqual([true])
    fire('pointermove')
    expect(seen).toEqual([true])
    fire('pointerup')
    expect(seen).toEqual([true, false])
  })

  it('keeps letting it through for an HTML drag that took over the press, until dragend or drop', () => {
    fire('pointerdown')
    fire('dragstart')
    fire('pointercancel')
    expect(seen).toEqual([true])
    fire('dragend')
    expect(seen).toEqual([true, false])
    fire('dragstart')
    fire('drop')
    expect(seen).toEqual([true, false, true, false])
  })

  it('ends at once on a cancelled dragstart – dockview cancels every tab drag, and no dragend follows', () => {
    source.addEventListener('dragstart', (event) => event.preventDefault())
    fire('pointerdown')
    const start = fire('dragstart')
    expect(start.defaultPrevented).toBe(true)
    // Still pressed: through until the release.
    expect(seen).toEqual([true])
    fire('pointerup')
    expect(seen).toEqual([true, false])
  })

  it('ends a drag a pointer event outlives – none reaches the window while a real drag runs', () => {
    source.addEventListener('dragstart', (event) => event.stopPropagation())
    fire('dragstart')
    expect(seen).toEqual([true])
    fire('pointermove')
    expect(seen).toEqual([true, false])
  })

  it('ends a press at a move with no button held – its release never reached the window', () => {
    fire('pointerdown')
    source.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 1 }))
    expect(seen).toEqual([true])
    source.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 0 }))
    expect(seen).toEqual([true, false])
  })

  it('ends when the window loses focus', () => {
    const inWindow: boolean[] = []
    watchErfanaDrags(document, (through) => inWindow.push(through))
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    window.dispatchEvent(new Event('blur'))
    expect(inWindow).toEqual([true, false])
  })
})
