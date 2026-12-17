// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, afterEach } from 'vitest'
import { isHiddenInClosedDetails } from './scrollMapVisibility'

function render(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

function byId(root: HTMLElement, id: string): Element {
  const el = root.querySelector(`#${id}`)
  if (!el) throw new Error(`no #${id}`)
  return el
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('isHiddenInClosedDetails', () => {
  it('is false for an element outside any details', () => {
    const root = render('<p id="a">text</p><ul><li id="b">item</li></ul>')
    expect(isHiddenInClosedDetails(byId(root, 'a'))).toBe(false)
    expect(isHiddenInClosedDetails(byId(root, 'b'))).toBe(false)
  })

  it('hides the content of a closed details, at any depth', () => {
    const root = render(
      '<details id="d"><summary id="s">More</summary><p id="p">hidden</p><ul><li id="li">deep</li></ul></details>'
    )
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(true)
    expect(isHiddenInClosedDetails(byId(root, 'li'))).toBe(true)
  })

  it('keeps a closed details itself, its summary and what is inside the summary visible', () => {
    const root = render('<details id="d"><summary id="s"><code id="c">x</code></summary><p>hidden</p></details>')
    expect(isHiddenInClosedDetails(byId(root, 'd'))).toBe(false)
    expect(isHiddenInClosedDetails(byId(root, 's'))).toBe(false)
    expect(isHiddenInClosedDetails(byId(root, 'c'))).toBe(false)
  })

  it('shows the content of an open details', () => {
    const root = render('<details open><summary>More</summary><p id="p">shown</p></details>')
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(false)
  })

  it('treats only the first summary child as shown; a second one is hidden content', () => {
    const root = render('<details><summary id="s1">One</summary><summary id="s2">Two</summary></details>')
    expect(isHiddenInClosedDetails(byId(root, 's1'))).toBe(false)
    expect(isHiddenInClosedDetails(byId(root, 's2'))).toBe(true)
  })

  it('hides every child of a closed details without a summary', () => {
    const root = render('<details><p id="p">hidden</p></details>')
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(true)
  })

  it('hides an open details, and its summary, nested in a closed one', () => {
    const root = render(
      '<details><summary>Outer</summary><details open id="inner"><summary id="is">Inner</summary><p id="p">x</p></details></details>'
    )
    expect(isHiddenInClosedDetails(byId(root, 'inner'))).toBe(true)
    expect(isHiddenInClosedDetails(byId(root, 'is'))).toBe(true)
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(true)
  })

  it('hides the content of a closed details nested in an open one, not its summary', () => {
    const root = render(
      '<details open><summary>Outer</summary><details id="inner"><summary id="is">Inner</summary><p id="p">x</p></details></details>'
    )
    expect(isHiddenInClosedDetails(byId(root, 'inner'))).toBe(false)
    expect(isHiddenInClosedDetails(byId(root, 'is'))).toBe(false)
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(true)
  })

  it('follows the open attribute as it toggles', () => {
    const root = render('<details id="d"><summary>More</summary><p id="p">x</p></details>')
    const details = byId(root, 'd') as HTMLDetailsElement
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(true)
    details.open = true
    expect(isHiddenInClosedDetails(byId(root, 'p'))).toBe(false)
  })

  it('is false for a detached element with no parent', () => {
    expect(isHiddenInClosedDetails(document.createElement('p'))).toBe(false)
  })
})
