// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it } from 'vitest'
import { repeatPressOnPage, takesFocus } from './useClosingPress'

/** `html` in a fresh body; returns the element with `id`. */
function mount(html: string, id: string): HTMLElement {
  document.body.innerHTML = html
  const found = document.getElementById(id)
  if (found === null) throw new Error(`no #${id}`)
  return found
}

describe('takesFocus (#530)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('a press on an enabled control, a link or an editable takes focus', () => {
    for (const html of ['<input id="t">', '<textarea id="t"></textarea>', '<select id="t"></select>', '<button id="t"></button>', '<a href="#" id="t">a</a>', '<div contenteditable id="t"></div>', '<div contenteditable="plaintext-only" id="t"></div>']) {
      expect(takesFocus(mount(html, 't'), null), html).toBe(true)
    }
  })

  it('a press inside a control counts as on it', () => {
    expect(takesFocus(mount('<button><span id="t">Go</span></button>', 't'), null)).toBe(true)
  })

  it('a disabled control, a contenteditable="false" or plain text takes no focus', () => {
    for (const html of ['<button disabled id="t"></button>', '<input disabled id="t">', '<div contenteditable="false" id="t"></div>', '<p id="t">text</p>', '<a id="t">no href</a>']) {
      expect(takesFocus(mount(html, 't'), null), html).toBe(false)
    }
  })

  it('a focusable wrapper that holds the page area does not count; one beside it does', () => {
    document.body.innerHTML = '<div tabindex="-1" id="panel"><div id="area"><div id="still"></div></div></div><div tabindex="-1" id="other"><p id="blank"></p></div>'
    const area = document.getElementById('area')
    expect(takesFocus(document.getElementById('still'), area)).toBe(false)
    expect(takesFocus(document.getElementById('blank'), area)).toBe(true)
  })

  it('no target takes no focus', () => {
    expect(takesFocus(null, null)).toBe(false)
  })
})

describe('repeatPressOnPage (025-FR-049: the second press of the double-click that opened the menu)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('a press counted 2 or more on the page area is the rest of a double-click; a single press there is not', () => {
    document.body.innerHTML = '<div id="area"><div id="still"></div></div>'
    const area = document.getElementById('area')
    const still = document.getElementById('still')
    expect(repeatPressOnPage(still, 2, area)).toBe(true)
    expect(repeatPressOnPage(still, 3, area)).toBe(true)
    expect(repeatPressOnPage(still, 1, area)).toBe(false)
    expect(repeatPressOnPage(still, 0, area)).toBe(false)
  })

  it('a double-click off the page area, no press, or no page area never counts', () => {
    document.body.innerHTML = '<div id="area"></div><button id="other"></button>'
    const area = document.getElementById('area')
    expect(repeatPressOnPage(document.getElementById('other'), 2, area)).toBe(false)
    expect(repeatPressOnPage(null, 2, area)).toBe(false)
    expect(repeatPressOnPage(area, 2, null)).toBe(false)
  })
})

